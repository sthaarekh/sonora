// Run from the Sonora checkout. Only the local browser can contact this process.
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import ffmpeg from "ffmpeg-static";

const run = promisify(execFile);
const address = "127.0.0.1";
const port = 48931;
const origin = process.argv.includes("--dev")
  ? "http://127.0.0.1:3137"
  : "https://sonora.sthaarekh.com.np";
let active = false;
const server = createServer(async (req, res) => {
  const fail = (status, message) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { "Content-Type": "text/plain" }).end(message);
  };
  if (
    req.headers.host !== address + ":" + port ||
    req.headers.origin !== origin ||
    req.url !== "/download"
  )
    return fail(403, "Not allowed");
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") {
    res
      .writeHead(204, {
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Private-Network": "true",
      })
      .end();
    return;
  }
  if (
    req.method !== "POST" ||
    req.headers["content-type"] !== "application/json" ||
    !(Number(req.headers["content-length"]) <= 128)
  )
    return fail(400, "Invalid request");
  if (active) return fail(409, "The Mac helper is busy. Try again shortly.");
  active = true;
  const cancel = new AbortController();
  res.on("close", () => cancel.abort());
  const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(900000)]);
  let dir;
  try {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const { ticket } = JSON.parse(raw);
    if (typeof ticket !== "string" || !/^[a-f0-9]{48}$/.test(ticket))
      return fail(400, "Invalid ticket");
    const claim = await fetch(origin + "/api/mac-claim", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ ticket }),
      signal,
      redirect: "error",
    });
    if (!claim.ok)
      console.error(
        "Ticket redemption",
        claim.status,
        (
          await claim
            .clone()
            .json()
            .catch(() => ({}))
        ).error,
      );
    if (!claim.ok)
      return fail(403, "Authorization expired. Unlock your library and retry.");
    const { id, format } = await claim.json();
    if (
      typeof id !== "string" ||
      !/^[\w-]{11}$/.test(id) ||
      !["mp3", "mp4"].includes(format)
    )
      return fail(400, "Invalid job");
    dir = await mkdtemp(join(tmpdir(), "sonora-export-"));
    const opts = {
      signal,
      env: { HOME: dir, TMPDIR: dir, PATH: process.env.PATH, PYTHONUTF8: "1" },
    };
    await run(
      ".data/youtube-env/bin/python",
      [
        "scripts/download_video.py",
        "--folder",
        dir,
        "--format",
        format,
        "--",
        id,
      ],
      opts,
    );
    const { ext } = JSON.parse(
      await readFile(join(dir, "metadata.json"), "utf8"),
    );
    if (!["mp3", "m4a", "mp4", "webm", "ogg", "opus"].includes(ext))
      throw Error("Unexpected media");
    const input = join(dir, id + "." + ext);
    let output = input;
    if (format === "mp3") {
      output = join(dir, "audio.mp3");
      await run(
        ffmpeg,
        [
          "-nostdin",
          "-v",
          "error",
          "-protocol_whitelist",
          "file",
          "-i",
          input,
          "-map",
          "0:a:0",
          "-vn",
          "-c:a",
          "libmp3lame",
          "-b:a",
          "192k",
          output,
        ],
        opts,
      );
    } else if (ext !== "mp4") throw Error("Unexpected container");
    const { size } = await stat(output);
    if (!size || size > 536870912) return fail(413, "Export exceeds 512 MB.");
    res.writeHead(200, {
      "Content-Type": format === "mp3" ? "audio/mpeg" : "video/mp4",
      "Content-Length": size,
    });
    await pipeline(createReadStream(output), res, { signal });
  } catch (error) {
    if (/sign in|private video|restricted video/i.test(String(error)))
      fail(403, "YouTube requires sign-in. Only public videos are supported.");
    else
      fail(
        502,
        "The Mac helper could not export this video. Check the installation and network.",
      );
  } finally {
    active = false;
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});
server.listen(port, address, () =>
  console.log("Sonora Mac helper ready for " + origin),
);
