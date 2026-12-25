import { processingError } from "./processing-error";
import { mediaSandbox, command } from "./media-sandbox";
import type { Sandbox } from "@vercel/sandbox";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { waitUntil } from "@vercel/functions";
import { db, put, read, write, get, remove, drop } from "./store";
import type { Job } from "./types";

export async function cleanup() {
  const expired = await db.entry.findMany({
    where: { expires: { lt: new Date() } },
    take: 1000,
  });
  for (const { key } of expired.filter((x) => x.key.startsWith("job:"))) {
    await Promise.all(
      ["src", "out", "jpg", "listen"].map((s) => remove(key.slice(4) + s)),
    );
    await drop(key);
  }
  await db.entry.deleteMany({
    where: {
      expires: { lt: new Date() },
      NOT: { key: { startsWith: "job:" } },
    },
  });
}

export async function enqueue(j: Job) {
  const key = "job:" + j.id;
  if (!process.env.VERCEL || !["inspect", "convert"].includes(j.state))
    return put(key, j, 3600);
  await put(key, { ...j, state: "working", lease: Date.now() + 290000 }, 3600);
  const { promise, resolve } = Promise.withResolvers<Job>();
  const task = run(j, key, resolve);
  // Report success as soon as the result is durable, before sandbox shutdown.
  // On failure the normal status endpoint provides the stored error.
  waitUntil(task.finally(() => resolve(j)));
  return { finished: promise };
}
async function run(j: Job, key: string, ready: (result: Job) => void) {
  const dir = await mkdtemp(tmpdir() + "/job-");
  let vm: Sandbox | undefined;
  const ctrl = new AbortController();
  const timer = setInterval(async () => {
    try {
      if ((await get<Job>(key))?.state !== "working") ctrl.abort();
    } catch {}
  }, 4000);
  try {
    vm = await mediaSandbox(ctrl.signal, !!j.youtube);
    const files = [
      "lib/media.ts",
      "lib/youtube.ts",
      "scripts/download_video.py",
      "scripts/sandbox-run.mjs",
      "scripts/sandbox-store.ts",
    ];
    await vm.writeFiles(
      [
        { path: "job.json", content: JSON.stringify(j) },
        ...(await Promise.all(
          files.map(async (file) => ({
            path:
              file === "scripts/sandbox-store.ts"
                ? "lib/store.ts"
                : file === "scripts/sandbox-run.mjs"
                  ? "run.mjs"
                  : file,
            content: await readFile(process.cwd() + "/" + file),
          })),
        )),
      ],
      { signal: ctrl.signal },
    );
    if (!j.youtube) {
      for (const suffix of j.cover ? ["src", "jpg"] : ["src"]) {
        const path = j.id + suffix,
          localPath = dir + "/" + suffix;
        await pipeline(await read(path), createWriteStream(localPath), {
          signal: ctrl.signal,
        });
        await vm.writeFiles([{ path, localPath }], { signal: ctrl.signal });
      }
    }
    await command(
      vm,
      'export PATH="$PWD/node_modules/@ffmpeg-installer/linux-x64:$PATH"; node --import tsx run.mjs',
      ctrl.signal,
    );
    const raw = await vm.readFileToBuffer({ path: "result.json" });
    if (!raw) throw Error("No output");
    const result = JSON.parse(raw.toString()) as Job;
    if (result.id !== j.id || !["done", "ready"].includes(result.state))
      throw Error("Invalid output");
    const outputs = [
      ...(result.state === "done" ? ["out"] : []),
      ...(result.cover ? ["jpg"] : []),
      ...(result.listen ? ["listen"] : []),
    ];
    const sandbox = vm;
    async function transfer(suffix: string) {
      const path = j.id + suffix;
      const file = await sandbox.readFile({ path });
      if (!file) throw Error("Missing " + suffix);
      await write(path, Readable.from(file));
    }
    if (j.temporary) await Promise.all(outputs.map(transfer));
    else for (const suffix of outputs) await transfer(suffix);
    if ((await get<Job>(key))?.state === "working") {
      await put(key, result, 3600);
      ready(result);
    }
  } catch (e) {
    console.error("Media processing failed", String(e).slice(-650));
    if ((await get<Job>(key))?.state === "working")
      await put(
        key,
        {
          ...j,
          state: "failed",
          error: processingError(e, j.youtube),
        },
        3600,
      );
  } finally {
    clearInterval(timer);
    await vm?.stop().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
}
