import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import { existsSync, createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { Job } from "./types";
import { write } from "./store";
import { square } from "./media";

export function audioProcess(
  dir: string,
  signal: AbortSignal,
  id = "-",
  format = "mp3",
) {
  const local = ".data/youtube-env/bin/python";
  const python =
    process.env.YOUTUBE_PYTHON || (existsSync(local) ? local : "python3");
  return promisify(execFile)(
    python,
    [
      "scripts/download_video.py",
      "--folder",
      dir,
      "--format",
      format,
      "--",
      id,
    ],
    {
      signal,
      timeout: 900000,
      env: {
        NODE_ENV: process.env.NODE_ENV,
        PATH: process.env.PATH,
        HOME: dir,
        TMPDIR: dir,
        PYTHONUTF8: "1",
      },
    },
  );
}

export async function fetchVideo(
  j: Job,
  dir: string,
  signal: AbortSignal,
  standby?: ReturnType<typeof audioProcess>,
) {
  const id = j.youtube;
  if (!id || !/^[-\w]{11}$/.test(id)) throw Error("Invalid video");
  if (standby) standby.child.stdin?.end(id + "\n");
  await Promise.all([
    fetchCover(j, id, signal),
    standby ?? audioProcess(dir, signal, id, j.format),
  ]);
  const meta = JSON.parse(await readFile(dir + "/metadata.json", "utf8"));
  for (const key of ["title", "artist", "album", "date"] as const)
    if (meta[key]) j[key] = String(meta[key]).slice(0, 180);
  await write(j.id + "src", createReadStream(dir + "/" + id + "." + meta.ext));
}

async function fetchCover(j: Job, id: string, signal: AbortSignal) {
  for (const resolution of ["maxresdefault", "hqdefault"]) {
    try {
      const image = await fetch(
        "https://i.ytimg.com/vi/" + id + "/" + resolution + ".jpg",
        {
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        },
      );
      if (!image.ok) continue;
      await write(
        j.id + "jpg",
        Readable.from(await square(Buffer.from(await image.arrayBuffer()))),
      );
      j.cover = true;
      break;
    } catch {
      signal.throwIfAborted();
    }
  }
}
