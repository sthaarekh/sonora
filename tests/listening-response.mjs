// node --import tsx tests/listening-response.mjs
import assert from "node:assert/strict";
import { loadAudio } from "../app/audio-queue.ts";
const hit = { id: "00000000000" };
const id = "b".repeat(48);
const job = { id, state: "done", temporary: true };
const headers = { "X-Sonora-Job": id };
let calls = [];
const play = (signal = new AbortController().signal) => loadAudio(hit, signal);
const original = globalThis.fetch;
try {
  let start = () => Response.json(job, { headers });
  globalThis.fetch = async (url, options) => {
    calls.push(url);
    if (url.endsWith(hit.id)) {
      assert.equal(options.headers.Prefer, "wait=20");
      return start();
    }
    return Response.json(job);
  };
  assert.equal((await play()).streamId, id);
  assert.equal(calls.length, 1);
  start = () => new Response(" ", { headers });
  assert.equal((await play()).streamId, id);
  assert.equal(calls.at(-1), "/api/status/" + id);
  const ctrl = new AbortController();
  start = () =>
    new Response(
      new ReadableStream({
        start(controller) {
          setTimeout(() => {
            ctrl.abort();
            controller.error(ctrl.signal.reason);
          }, 10);
        },
      }),
      { headers },
    );
  await assert.rejects(play(ctrl.signal), { name: "AbortError" });
  assert.equal(calls.at(-1), "/api/cancel/" + id);
  console.log("Verified immediate completion, recovery and cancellation.");
} finally {
  globalThis.fetch = original;
}
