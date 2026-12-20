import assert from "node:assert/strict";
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import ffmpeg from "ffmpeg-static";
const wav = execFileSync(ffmpeg, [
  "-v",
  "error",
  "-f",
  "lavfi",
  "-i",
  "sine=duration=5",
  "-f",
  "wav",
  "pipe:1",
]);
const b = await chromium.launch({ channel: "chromium" });
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const hits = ["First", "Automatic", "Last", "Next"].map((title, i) => ({
    title,
    id: String(i).padStart(11, "0"),
    artist: "Queue test",
    length: "0:05",
  }));
  const saved = {
    id: "a".repeat(48),
    title: "Saved",
    format: "mp3",
    duration: 5,
    artist: "Local",
  };
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/api/**", (route) => {
    const [, , name, id] = new URL(route.request().url()).pathname.split("/");
    const json = (value) => route.fulfill({ json: value });
    if (name === "library" || name === "played")
      return json({ tracks: [saved], lists: [], version: 1 });
    if (name === "search-youtube") return json(hits);
    if (name === "listen-youtube")
      return json({
        ...hits.find((h) => h.id === id),
        id: id.padStart(48, "b"),
        youtube: id,
        format: "mp3",
        duration: 5,
        temporary: true,
        state: "done",
      });
    if (name === "media" || name === "listening")
      return route.fulfill({ contentType: "audio/wav", body: wav });
    return route.abort();
  });
  await p.goto((process.argv[2] || "http://localhost:3000") + "/library", {
    waitUntil: "networkidle",
  });
  const button = (name) => p.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const playing = async (name) =>
    p.waitForFunction(
      (name) =>
        document.querySelector(".caption b")?.textContent === name &&
        document.querySelector("audio").currentTime > 0 &&
        Number.isFinite(document.querySelector("audio").duration) &&
        !document.querySelector("audio").paused,
      name,
      { timeout: 13000 },
    );
  const end = async (name) => {
    await p.locator("audio").evaluate((el) => {
      el.currentTime = el.duration - 0.65;
    });
    await playing(name);
  };
  await click("YouTube");
  await p.getByLabel("Search YouTube").fill("test");
  await click("Search");
  await click("Play First");
  await playing("First");
  await click("Song options: Last");
  await click("Add to Queue");
  await click("Song options: Next");
  await p.getByRole("dialog").getByText("Play Next").click();
  await p.locator(".mini .identity").click();
  await click("Queue");
  assert.deepEqual(await p.locator(".queue .identity").allTextContents(), [
    "First",
    "Next",
    "Last",
    "Automatic",
  ]);
  await click("Close queue");
  await click("Minimize");
  await click("Songs");
  await end("Next");
  await end("Last");
  await end("Automatic");
  await click("Track options");
  await click("Play next");
  await end("Saved");
  assert.deepEqual(errors, []);
  console.log(
    "Verified priority, queue order, automatic continuation, navigation and mixed library playback.",
  );
} finally {
  await b.close();
}
