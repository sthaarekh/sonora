// Serve a synthetic tone in two blocks. The second is withheld until playback.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import ffmpeg from "ffmpeg-static";
import assert from "node:assert/strict";
const tone = execFileSync(ffmpeg, [
  "-loglevel",
  "error",
  "-f",
  "lavfi",
  "-i",
  "sine=duration=8",
  "-f",
  "mp3",
  "-b:a",
  "192k",
  "pipe:1",
]);
const browser = await chromium.launch({ channel: "chromium" });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const hit = {
    id: "00000000000",
    title: "Fixture",
    artist: "Generated",
    length: "0:08",
  };
  let saves = 0;
  let release;
  const complete = new Promise((resolve) => {
    release = resolve;
  });
  const id = "a".repeat(48);
  await page.route("**/api/**", async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/api/library")
      return r.fulfill({ json: { tracks: [], lists: [], version: 1 } });
    if (path === "/api/search-youtube") return r.fulfill({ json: [hit] });
    if (path === "/api/status/" + id) {
      await complete;
      return r.fulfill({
        json: {
          ...hit,
          id,
          youtube: hit.id,
          temporary: true,
          state: "done",
          format: "mp3",
        },
      });
    }
    if (path === "/api/save/" + id) {
      saves++;
      return r.fulfill({ json: { tracks: [], lists: [], version: 2 } });
    }
    return r.abort();
  });
  await page.addInitScript((data) => {
    const fetch = window.fetch;
    window.fetch = async (url, options) => {
      if (!String(url).includes("/api/listen-youtube/"))
        return fetch(url, options);
      if (new Headers(options.headers).get("accept") !== "audio/mpeg")
        throw Error("Streaming disabled");
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      return new Response(
        new ReadableStream({
          start(out) {
            out.enqueue(bytes.slice(0, 16384));
            window.finishAudio = () => {
              out.enqueue(bytes.slice(16384));
              out.close();
            };
          },
        }),
        {
          headers: {
            "Content-Type": "audio/mpeg",
            "X-Sonora-Job": "a".repeat(48),
          },
        },
      );
    };
  }, tone.toString("base64"));
  await page.goto((process.argv[2] || "http://localhost:3123") + "/library", {
    waitUntil: "networkidle",
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("YouTube");
  await page.getByLabel("Search YouTube").fill("tone");
  await click("Search");
  await page.getByText(/Ready/).waitFor({ timeout: 5000 });
  assert.equal(await page.locator("audio").count(), 0);
  const start = Date.now();
  await click("Play Fixture");
  await page.waitForFunction(
    () => document.querySelector("audio")?.currentTime > 0.05,
    null,
    { timeout: 6000 },
  );
  console.log("Click to audio advancing, ms", Date.now() - start);
  assert.ok(Date.now() - start < 2000);
  assert.equal(await page.locator("video,iframe").count(), 0);
  await click("Save to library: Fixture");
  await page.getByRole("dialog").waitFor();
  assert.equal(saves, 0);
  await page.evaluate(() => window.finishAudio());
  release();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(saves, 1);
  await page.waitForFunction(
    () => document.querySelector("audio").currentTime > 2,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Playback started before the second audio block and continued across the boundary.",
  );
} finally {
  await browser.close();
}
