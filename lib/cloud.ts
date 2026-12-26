import { audioPreview } from "./preview";
import { processingError } from "./processing-error";
import {
  warmPlayer,
  claimPlayer,
  mediaSandbox,
  command,
} from "./media-sandbox";
import type { Sandbox } from "@vercel/sandbox";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { waitUntil } from "@vercel/functions";
import { db, put, read, write, get, remove, drop } from "./store";
import type { Job, Track } from "./types";

const launch =
  'export PATH="$PWD/node_modules/@ffmpeg-installer/linux-x64:$PATH"; node --import tsx run.mjs';
async function workerFiles() {
  const files = [
    "lib/media.ts",
    "lib/youtube.ts",
    "scripts/download_video.py",
    "scripts/sandbox-preview.py",
    "scripts/sandbox-run.mjs",
    "scripts/sandbox-store.ts",
  ];
  return Promise.all(
    files.map(async (file) => ({
      path:
        file === "scripts/sandbox-store.ts"
          ? "lib/store.ts"
          : file === "scripts/sandbox-run.mjs"
            ? "run.mjs"
            : file,
      content: await readFile(process.cwd() + "/" + file),
    })),
  );
}

export function preparePlayer() {
  return warmPlayer(async (vm) => {
    await vm.writeFiles(await workerFiles());
    const worker = await vm.runCommand({
      cmd: "bash",
      args: ["-ec", launch + " --standby"],
      detached: true,
    });
    return worker.cmdId;
  });
}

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

export async function enqueue(j: Job, stream = false, sourceVideo?: Track) {
  const key = "job:" + j.id;
  if (!process.env.VERCEL || !["inspect", "convert"].includes(j.state))
    return put(key, j, 3600);
  await put(key, { ...j, state: "working", lease: Date.now() + 290000 }, 3600);
  const { promise, resolve } = Promise.withResolvers<Job>();
  const preview = stream && j.temporary ? audioPreview() : undefined;
  const task = run(j, key, resolve, preview, sourceVideo);
  // Report success as soon as the result is durable, before sandbox shutdown.
  // On failure the normal status endpoint provides the stored error.
  waitUntil(task.finally(() => resolve(j)));
  return { finished: promise, preview: preview?.body };
}
async function run(
  j: Job,
  key: string,
  ready: (result: Job) => void,
  preview?: ReturnType<typeof audioPreview>,
  sourceVideo?: Track,
) {
  const dir = await mkdtemp(tmpdir() + "/job-");
  let vm: Sandbox | undefined;
  const ctrl = new AbortController();
  const timer = setInterval(async () => {
    try {
      if ((await get<Job>(key))?.state !== "working") ctrl.abort();
    } catch {}
  }, 4000);
  try {
    const warm = j.temporary
      ? await claimPlayer(ctrl.signal).catch(() => undefined)
      : undefined;
    vm =
      warm?.vm ??
      (await mediaSandbox(ctrl.signal, !!j.youtube && !sourceVideo));
    const jobFiles = [
      ...(preview ? [{ path: "preview-enabled", content: "1" }] : []),
      ...(sourceVideo ? [{ path: "local-video", content: "1" }] : []),
      { path: "job.json", content: JSON.stringify(j) },
    ];
    await vm.writeFiles(
      warm ? jobFiles : [...(await workerFiles()), ...jobFiles],
      { signal: ctrl.signal },
    );
    if (!j.youtube || sourceVideo) {
      for (const suffix of j.cover ? ["src", "jpg"] : ["src"]) {
        const path = j.id + suffix,
          localPath = dir + "/" + suffix;
        const input = sourceVideo ? sourceVideo.id + "out" : path;
        await pipeline(await read(input), createWriteStream(localPath), {
          signal: ctrl.signal,
        });
        await vm.writeFiles([{ path, localPath }], { signal: ctrl.signal });
      }
    }
    const processing = warm
      ? warm.wait(ctrl.signal)
      : command(vm, launch, ctrl.signal);
    const relay = preview
      ?.relay(vm, processing, ctrl.signal)
      .catch((error) => preview.end(error));
    await processing;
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
    await relay;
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
    preview?.end();
    clearInterval(timer);
    await vm?.stop().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
}
