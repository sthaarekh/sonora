import { request } from "playwright";
import assert from "node:assert/strict";
import pg from "pg";
import { readFileSync } from "node:fs";

const origin = "http://127.0.0.1:3137";
assert.equal(
  process.env.DATABASE_URL,
  "postgres://postgres@127.0.0.1:55437/postgres",
);
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const browser = () =>
  request.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin } });
const a = await browser(),
  b = await browser();
const password = readFileSync(0, "utf8").trimEnd();
async function download(client, format = "mp4") {
  const res = await client.post("/api/youtube-download/00000000000", {
    data: { format },
  });
  assert.equal(res.status(), 200);
  return res.json();
}
async function complete(client) {
  const job = await download(client);
  assert.equal(job.state, "inspect");
  await db.query('UPDATE "Entry" SET value=$1 WHERE key=$2', [
    JSON.stringify({ ...job, state: "done" }),
    "job:" + job.id,
  ]);
  return job.id;
}
try {
  const first = await complete(a);
  assert.equal((await download(a)).id, first);
  assert.notEqual((await download(b)).id, first);
  assert.notEqual((await download(a, "mp3")).id, first);
  for (const client of [a, b])
    assert.equal(
      (await client.post("/api/login", { data: { password } })).status(),
      200,
    );
  const shared = await complete(a);
  assert.notEqual(shared, first);
  const hit = await download(b);
  assert.equal(hit.id, shared);
  assert.ok(hit.download.startsWith("/api/download/" + shared));
  await db.query('DELETE FROM "Entry" WHERE key=$1', ["job:" + shared]);
  assert.notEqual((await download(a)).id, shared);
  console.log(
    "Verified guest isolation, formats, owner reuse across sessions and expired jobs.",
  );
} finally {
  await Promise.all([db.end(), a.dispose(), b.dispose()]);
}
