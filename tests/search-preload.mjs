import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import ffmpeg from "ffmpeg-static";

const audio = execFileSync(ffmpeg, [
  "-v",
  "error",
  "-f",
  "lavfi",
  "-i",
  "sine=duration=12",
  "-f",
  "mp3",
  "pipe:1",
]);
const browser = await chromium.launch({ channel: "chromium" });
try {
  const p = await browser.newPage({ serviceWorkers: "block" });
  p.setDefaultTimeout(9000);
  const hits = ["Blocked", "Cached", "Saved"].map((title, i) => ({
    id: String(i).repeat(11),
    title,
    artist: "Fixture",
    length: "0:12",
  }));
  const saved = {
    ...hits[2],
    youtube: hits[2].id,
    id: "a".repeat(48),
    listen: true,
    audio: true,
    format: "mp4",
    duration: 12,
  };
  const cached = {
    ...hits[1],
    youtube: hits[1].id,
    id: "b".repeat(48),
    format: "mp3",
    size: audio.length,
    state: "done",
    temporary: true,
    duration: 12,
  };
  let lookups = 0,
    reads = 0;
  await p.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    const json = (value) => r.fulfill({ json: value });
    if (path === "/api/library" || path.startsWith("/api/played/"))
      return json({ tracks: [saved], lists: [], version: 1 });
    if (path === "/api/search-youtube")
      return json(
        r.request().postDataJSON().query === "Blocked"
          ? hits.slice(0, 2)
          : hits.filter((h) => h.title === r.request().postDataJSON().query),
      );
    if (path.startsWith("/api/listen-youtube/")) {
      lookups++;
      if (path.endsWith(hits[0].id))
        return json({
          state: "failed",
          id: "c".repeat(48),
          error: "YouTube requires sign-in for this request.",
        });
      if (path.endsWith(hits[1].id)) return json(cached);
    }
    if (path.endsWith("/listen") || path.endsWith("/out")) {
      reads++;
      return r.fulfill({ contentType: "audio/mpeg", body: audio });
    }
    return r.abort();
  });
  await p.goto((process.argv[2] || "http://localhost:3124") + "/library", {
    waitUntil: "networkidle",
  });
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const search = async (value) => {
    await p.getByLabel("Search YouTube").fill(value);
    await click("Search");
    await p
      .getByRole("button", { name: "Play " + value, exact: true })
      .waitFor();
  };
  await click("YouTube");
  await search("Blocked");
  await p.getByText(/Sign-in required/).waitFor();
  await click("Play Blocked");
  await p.getByRole("link", { name: /Open on YouTube/ }).waitFor();
  assert.equal(lookups, 1);
  await p.getByRole("button", { name: "Play Cached", exact: true }).hover();
  await p.getByText(/Ready/).waitFor();
  assert.equal(reads, 1);
  await click("Play Cached");
  await p.waitForFunction(
    () => document.querySelector("audio")?.currentTime > 0.1,
  );
  assert.equal(reads, 1);
  await search("Saved");
  assert.equal(await p.locator("audio").evaluate((el) => el.paused), false);
  await click("Play Saved");
  await p.waitForFunction(
    () =>
      document.querySelector("audio")?.src.endsWith("/listen") &&
      !document.querySelector("audio").paused,
  );
  assert.equal(lookups, 2);
  assert.equal(await p.locator("video, iframe").count(), 0);
  console.log(
    "Verified sign-in notice, cached preloading, uninterrupted search and saved video audio fallback.",
  );
} finally {
  await browser.close();
}
