import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import ffmpeg from "ffmpeg-static";
import ffprobe from "@ffprobe-installer/ffprobe";
import { setTimeout as wait } from "node:timers/promises";
const origin = "http://localhost:3000";
const password = fs.readFileSync(0, "utf8").trimEnd();
assert(password);
let cookie = "";
async function request(path, body, status = 200, headers = {}) {
  const r = await fetch(origin + path, {
    method: body ? "POST" : "GET",
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
    headers: { origin, cookie, ...headers },
  });
  assert.equal(r.status, status, path.split("/")[2]);
  if (r.headers.has("set-cookie"))
    cookie = r.headers.get("set-cookie").split(";")[0];
  return r.headers.get("content-type")?.includes("json")
    ? r.json()
    : Buffer.from(await r.arrayBuffer());
}
const poll = async (j) => {
  for (let i = 0; i < 50; i++) {
    await wait(800);
    j = await request("/api/status/" + j.id);
    if (["ready", "done"].includes(j.state)) return j;
    if (j.error) throw Error(j.error);
  }
  throw Error("timeout");
};
await request("/api/library", undefined, 401);
await request("/api/login", { password: password + "-wrong" }, 401);
await request("/api/login", { password, remember: true });
const initial = await request("/api/library");
assert.equal(
  initial.tracks.length + initial.lists.length,
  0,
  "Use an empty test library",
);
await request("/api/direct", { url: "https://127.0.0.1/x" }, 400);
const file = ".data/fixture.mp4";
execFileSync(ffmpeg, [
  "-y",
  "-v",
  "error",
  "-f",
  "lavfi",
  "-i",
  "testsrc2=size=640x360:duration=4",
  "-f",
  "lavfi",
  "-i",
  "sine=duration=4",
  "-metadata",
  "artist=Sonora",
  "-c:v",
  "libx264",
  file,
]);
let j = await poll(
  await request("/api/upload?name=Test.mp4", fs.readFileSync(file)),
);
assert(j.cover && j.audio && j.height === 360);
j = await request("/api/cover/" + j.id, fs.readFileSync("public/icon.png"));
for (const format of ["mp4", "webm", "aac", "mp3", "m4a", "flac"]) {
  j = await poll(
    await request("/api/convert/" + j.id, { ...j, format, album: "Album" }),
  );
  await request(j.download + "x", undefined, 403);
  const output = ".data/check." + format;
  fs.writeFileSync(output, await request(j.download));
  const { streams, format: meta } = JSON.parse(
    execFileSync(ffprobe.path, [
      "-v",
      "error",
      "-show_streams",
      "-show_format",
      "-of",
      "json",
      output,
    ]),
  );
  if (!["webm", "aac"].includes(format)) {
    assert(streams.some((s) => s.disposition.attached_pic));
    assert.equal(meta.tags.title, "Test");
    assert.equal(meta.tags.album, "Album");
    assert.equal(meta.tags.artist, "Sonora");
  }
  console.log(format, "verified");
}
const {
  tracks: [{ id }],
} = await request("/api/save/" + j.id, {});
const path = "/api/media/" + id + "/out";
try {
  await request("/api/save/" + j.id, {}, 400);
  assert.equal(
    (await request(path, undefined, 206, { range: "bytes=2-15" })).length,
    14,
  );
  await request(path, undefined, 416, { range: "bytes=999999999-" });
  await request("/api/lists", [{ name: "Test", ids: [id] }]);
  assert.deepEqual((await request("/api/library")).lists[0].ids, [id]);
  const session = cookie;
  await request("/api/logout", {});
  cookie = session;
  await request(path, undefined, 401);
  await request("/api/status/" + id, undefined, 404);
  console.log("Session revocation, isolation, ranges and playlists passed");
} finally {
  await request("/api/login", { password });
  await request("/api/delete/" + id, {});
  await request("/api/lists", []);
  await request("/api/logout", {});
}
