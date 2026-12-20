import sharp from "sharp";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { read, write } from "./store";
import { Job } from "./types";
export async function square(input: Buffer) {
  const photo = sharp(input, { limitInputPixels: 40000000 }).rotate();
  const { width, height } = await photo.metadata();
  const n = Math.min(1800, Math.max(width!, height!));
  const fg = await photo
    .clone()
    .resize(n, n, { fit: "inside" })
    .png()
    .toBuffer();
  return photo
    .resize(n, n)
    .blur(24)
    .composite([{ input: fg, gravity: "centre" }])
    .jpeg({ quality: 94 })
    .toBuffer();
}
function run(
  args: string[],
  signal: AbortSignal,
  progress?: (seconds: number) => void,
  probe = false,
): Promise<string> {
  const local = probe
    ? "node_modules/@ffprobe-installer/" +
      process.platform +
      "-" +
      process.arch +
      "/ffprobe"
    : "node_modules/ffmpeg-static/ffmpeg";
  const proc = spawn(
    existsSync(local) ? local : probe ? "ffprobe" : "ffmpeg",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-format_whitelist",
      "mov,matroska,webm,mp3,wav,flac,ogg,aac,aiff,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm",
      ...args,
    ],
    { signal, timeout: 3600000, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "",
    err = "";
  proc.stderr.on("data", (b) => (err = (err + b).slice(-500)));
  proc.stdout.on("data", (b) => {
    if (output.length < 2000000) output += b;
    const m = /out_time_us=(\d+)/.exec(String(b));
    if (m) progress?.(+m[1] / 1e6);
  });
  return new Promise((ok, fail) => {
    proc.on("error", fail);
    proc.on("close", (code) => (code ? fail(Error(err)) : ok(output)));
  });
}
type Stream = {
  codec_type: string;
  height: number;
  disposition: { attached_pic: number };
  tags?: Record<string, string>;
};
export async function processMedia(
  j: Job,
  dir: string,
  signal: AbortSignal,
  progress: (s: number) => void,
) {
  const src = dir + "/source",
    img = dir + "/cover.jpg",
    out = dir + "/export." + j.format;
  await pipeline(await read(j.id + "src"), createWriteStream(src), { signal });
  const probe = async (path: string) =>
    JSON.parse(
      await run(
        ["-show_streams", "-show_format", "-of", "json", path],
        signal,
        undefined,
        true,
      ),
    ) as {
      streams: Stream[];
      format: { duration: string; size: string; tags?: Record<string, string> };
    };
  if (j.state === "inspect") {
    const { streams, format } = await probe(src);
    const v = streams.find(
      (s) => s.codec_type === "video" && !s.disposition.attached_pic,
    );
    j.height = v?.height || 0;
    j.audio = streams.some((s) => s.codec_type === "audio");
    j.duration = +format.duration;
    j.size = +format.size;
    if (!(j.duration > 0 && j.duration <= 14400) || (!j.audio && !v))
      throw Error("Invalid duration or streams");
    const tags = {
      ...streams.find((s) => s.codec_type === "audio")?.tags,
      ...format.tags,
    };
    for (const [k, val] of Object.entries(tags))
      if (
        ["title", "artist", "album", "genre", "date", "track"].includes(
          k.toLowerCase(),
        )
      )
        Object.assign(j, { [k.toLowerCase()]: val.slice(0, 180) });
    const art = streams.findIndex((s) => s.disposition.attached_pic);
    if (!j.cover && (v || art >= 0)) {
      await run(
        [
          "-i",
          src,
          "-map",
          art >= 0 ? "0:" + art : "0:V:0",
          "-frames:v",
          "1",
          img,
        ],
        signal,
      );
      const buffer = await square(
        await (await import("node:fs/promises")).readFile(img),
      );
      await write(
        j.id + "jpg",
        (await import("node:stream")).Readable.from(buffer),
      );
      j.cover = true;
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(src)) hash.update(chunk);
    j.hash = hash.digest("hex");
    j.state = "ready";
    return;
  }
  const f = j.format,
    video = ["mp4", "webm"].includes(f),
    art = j.cover && !["webm", "aac"].includes(f);
  if (art) await pipeline(await read(j.id + "jpg"), createWriteStream(img));
  const args = ["-i", src, ...(art ? ["-i", img] : []), "-map_metadata", "-1"];
  if (video && j.youtube && f === "mp4")
    args.push("-map", "0:V:0", "-c:v:0", "copy");
  else if (video)
    args.push(
      "-map",
      "0:V:0",
      "-filter:v:0",
      "scale=-2:" + j.height + ",format=yuv420p",
      "-c:v:0",
      f === "webm" ? "libvpx-vp9" : "libx264",
      "-threads",
      "2",
      ...(f === "mp4" ? ["-preset", "veryfast"] : ["-deadline", "realtime"]),
    );
  if (j.audio)
    args.push(
      "-map",
      "0:a:0",
      "-c:a",
      f === "mp3"
        ? "libmp3lame"
        : f === "flac"
          ? "flac"
          : f === "webm"
            ? "libopus"
            : "aac",
      ...(f === "flac" ? [] : ["-b:a", j.rate + "k"]),
    );
  if (art) {
    const index = video ? "1" : "0";
    args.push(
      "-map",
      "1:v",
      "-c:v:" + index,
      "copy",
      "-disposition:v:" + index,
      "attached_pic",
      "-metadata:s:v:" + index,
      "comment=Cover (front)",
    );
  }
  for (const key of [
    "title",
    "artist",
    "album",
    "date",
    "track",
    "genre",
  ] as const)
    args.push("-metadata", key + "=" + j[key]);
  if (f === "mp3") args.push("-id3v2_version", "3");
  if (["mp4", "m4a"].includes(f)) args.push("-movflags", "+faststart");
  await run(
    [...args, "-progress", "pipe:1", "-fs", "536870912", out],
    signal,
    progress,
  );
  const check = await probe(out);
  if (
    +check.format.size >= 536000000 ||
    Math.abs(+check.format.duration - j.duration) > 3 ||
    (art && !check.streams.some((s) => s.disposition.attached_pic))
  )
    throw Error("Export verification failed");
  if (
    art &&
    (check.format.tags?.title !== j.title ||
      (j.artist && check.format.tags?.artist !== j.artist))
  )
    throw Error("Export tags missing");
  j.size = +check.format.size;
  await write(j.id + "out", createReadStream(out));
  if (video && j.audio) {
    await run(
      ["-i", src, "-vn", "-c:a", "aac", "-b:a", "192k", dir + "/listen.m4a"],
      signal,
    );
    await write(j.id + "listen", createReadStream(dir + "/listen.m4a"));
    j.listen = true;
  }
  j.state = "done";
  j.progress = 100;
}
