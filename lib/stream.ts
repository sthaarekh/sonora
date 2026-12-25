import { read, size } from "./store";
import { Track } from "./types";
import { Readable } from "node:stream";
import { fail } from "./auth";
const mime: Record<string, string> = {
  jpg: "image/jpeg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  mp4: "video/mp4",
  webm: "video/webm",
};
export async function stream(
  r: Request,
  t: Track,
  part: string,
  download = false,
  allowOriginal = false,
) {
  if (!(
    (part === "src" && allowOriginal && download) ||
    part === "out" ||
    (part === "jpg" && t.cover) ||
    (part === "listen" && t.listen)
  ))
    fail("Unavailable", 404);
  const key = t.id + part,
    n =
      part === "out" && t.temporary && Number.isSafeInteger(t.size) && t.size > 0
        ? t.size
        : await size(key),
    range = r.headers.get("range");
  let a = 0,
    b = n - 1;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      a = m[1] ? +m[1] : Math.max(0, n - Number(m[2]));
      if (m[1] && m[2]) b = Math.min(b, +m[2]);
    }
    if (!m || a > b)
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": "bytes */" + n },
      });
  }
  const headers = new Headers({
    "Content-Type":
      part === "src"
        ? "application/octet-stream"
        : mime[part === "jpg" ? "jpg" : part === "listen" ? "m4a" : t.format],
    "Content-Length": String(b - a + 1),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private,no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (range) headers.set("Content-Range", "bytes " + a + "-" + b + "/" + n);
  if (download) {
    const file =
      [t.artist, t.title]
        .filter(Boolean)
        .join(" - ")
        .replace(/[^\p{L}\p{N} ._-]/gu, "_")
        .slice(0, 150) +
      "." +
      t.format;
    headers.set(
      "Content-Disposition",
      "attachment; filename*=UTF-8''" + encodeURIComponent(file),
    );
  }
  return new Response(
    r.method === "HEAD"
      ? null
      : (Readable.toWeb(await read(key, a, b)) as ReadableStream),
    { headers, status: range ? 206 : 200 },
  );
}
