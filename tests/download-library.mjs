import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ channel: "chromium" });
try {
  const p = await b.newPage({ serviceWorkers: "block" });
  const youtube = "00000000000";
  const id = "a".repeat(48);
  const calls = [];
  await p.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    if (path === "/api/library")
      return route.fulfill({
        json: {
          tracks: [{ id, youtube, format: "mp3", title: "Saved track" }],
          lists: [],
          version: 1,
        },
      });
    if (path === "/api/media/" + id + "/out")
      return route.fulfill({
        body: "fixture",
        headers: { "Content-Disposition": "attachment; filename=test.mp3" },
      });
    if (path === "/api/youtube-download/" + youtube)
      return route.fulfill({
        json: {
          state: "failed",
          error: "YouTube requires sign-in for this request.",
        },
      });
    return route.abort();
  });
  await p.goto((process.argv[2] || "http://localhost:3124") + "/", {
    waitUntil: "networkidle",
  });
  await p.getByLabel("Media URL").fill("https://youtu.be/" + youtube);
  await p.getByRole("button", { name: "Download", exact: true }).click();
  const link = p.getByRole("link", { name: "Download MP3" });
  assert.equal(
    await link.getAttribute("href"),
    "/api/media/" + id + "/out?download=1",
  );
  assert.equal(
    await link.evaluate(async (el) => (await fetch(el.href)).text()),
    "fixture",
  );
  assert.deepEqual(calls, ["/api/library", "/api/media/" + id + "/out"]);
  await p.getByRole("button", { name: "Download MP4" }).click();
  await p.getByText(/YouTube blocked this download/).waitFor({ timeout: 5000 });
  console.log("Verified saved format link and unsaved format sign-in error.");
} finally {
  await b.close();
}
