import { Sandbox } from "@vercel/sandbox";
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
  waitUntil(run(j, key));
}
async function run(j: Job, key: string) {
  const dir = await mkdtemp(tmpdir() + "/job-");
  let vm: Sandbox | undefined;
  const ctrl = new AbortController();
  const timer = setInterval(async () => {
    try {
      if ((await get<Job>(key))?.state !== "working") ctrl.abort();
    } catch {}
  }, 4000);
  try {
    vm = await Sandbox.create({
      persistent: false,
      timeout: 260000,
      signal: ctrl.signal,
    });
    const check = async (cmd: string, args: string[]) => {
      const result = await vm!.runCommand({ cmd, args, signal: ctrl.signal });
      if (result.exitCode !== 0)
        throw Error((await result.stderr()).slice(-650));
    };
    const files = [
      "lib/media.ts",
      "lib/youtube.ts",
      "scripts/download_video.py",
      "scripts/sandbox-run.mjs",
      "scripts/sandbox-store.ts",
    ];
    await vm.writeFiles(
      await Promise.all(
        files.map(async (file) => ({
          path:
            file === "scripts/sandbox-store.ts"
              ? "lib/store.ts"
              : file === "scripts/sandbox-run.mjs"
                ? "run.mjs"
                : file,
          content: await readFile(process.cwd() + "/" + file),
        })),
      ),
    );
    await vm.writeFiles([{ path: "job.json", content: JSON.stringify(j) }]);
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
    await check("bash", [
      "-ec",
      `npm install --no-audit --no-fund --ignore-scripts sharp@0.35.6 tsx@4.23.16 @ffprobe-installer/linux-x64@5.2.0 @ffmpeg-installer/linux-x64@4.1.0
   chmod +x node_modules/@ffprobe-installer/linux-x64/ffprobe node_modules/@ffmpeg-installer/linux-x64/ffmpeg
   export PATH="$PWD/node_modules/@ffmpeg-installer/linux-x64:$PATH"
   if [ -n "${j.youtube ? "yes" : ""}" ]; then
     uv venv .data/youtube-env
     uv pip install --python .data/youtube-env/bin/python yt-dlp==2026.12.12
   fi
   node --import tsx run.mjs`,
    ]);
    const raw = await vm.readFileToBuffer({ path: "result.json" });
    if (!raw) throw Error("No output");
    const result = JSON.parse(raw.toString()) as Job;
    if (result.id !== j.id || !["done", "ready"].includes(result.state))
      throw Error("Invalid output");
    for (const suffix of [
      ...(result.cover ? ["jpg"] : []),
      ...(result.listen ? ["listen"] : []),
      ...(result.state === "done" ? ["out"] : []),
    ]) {
      const path = j.id + suffix;
      const file = await vm.readFile({ path });
      if (!file) throw Error("Missing " + suffix);
      await write(path, Readable.from(file));
    }
    if ((await get<Job>(key))?.state === "working")
      await put(key, result, 3600);
  } catch (e) {
    console.error("Media processing failed", String(e).slice(-650));
    if ((await get<Job>(key))?.state === "working")
      await put(
        key,
        {
          ...j,
          state: "failed",
          error: j.youtube
            ? "YouTube did not return a usable file. Retry or upload an authorized original."
            : "Processing failed. Try a smaller file or another format.",
        },
        3600,
      );
  } finally {
    clearInterval(timer);
    await vm?.stop().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
}
