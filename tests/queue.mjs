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
  "sine=duration=18:sample_rate=16000",
  "-f",
  "wav",
  "pipe:1",
]);
wav.writeUInt32LE(wav.length - 8, 4);
const dataOffset = wav.indexOf("data") + 4;
wav.writeUInt32LE(wav.length - dataOffset - 4, dataOffset);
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
    duration: 18,
    artist: "Local",
  };
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  let warmups = 0;
  let searches = 0;
  const requests = new Map();
  let releaseAutomatic, started;
  const automatic = new Promise((resolve) => {
    releaseAutomatic = resolve;
  });
  const preloading = new Promise((resolve) => {
    started = resolve;
  });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await p.route("**/api/**", async (route) => {
    const [, , name, id] = new URL(route.request().url()).pathname.split("/");
    const json = (value) => route.fulfill({ json: value });
    if (name === "library" || name === "played")
      return json({ tracks: [saved], lists: [], version: 1 });
    if (name === "warm-player") {
      assert.deepEqual(route.request().postDataJSON(), {});
      warmups++;
      return json({ ready: true });
    }
    if (name === "search-youtube") {
      searches++;
      return json(hits);
    }
    if (name === "listen-youtube") {
      requests.set(id, (requests.get(id) || 0) + 1);
      if (id === hits[1].id) {
        started();
        await automatic;
      }
    }
    if (name === "listen-youtube" && id === hits[0].id) await gate;
    if (name === "listen-youtube")
      return json({
        ...hits.find((h) => h.id === id),
        id: id.padStart(48, "b"),
        youtube: id,
        format: "mp3",
        duration: 18,
        temporary: true,
        state: "done",
      });
    if (name === "media" || name === "listening") {
      const range = route.request().headers().range;
      const start = Number(range?.match(/^bytes=(\d+)/)?.[1] || 0);
      return route.fulfill({
        status: range ? 206 : 200,
        headers: {
          "accept-ranges": "bytes",
          ...(range
            ? {
                "content-range":
                  "bytes " + start + "-" + (wav.length - 1) + "/" + wav.length,
              }
            : {}),
        },
        contentType: "audio/wav",
        body: wav.subarray(start),
      });
    }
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
  await p.getByLabel("Search YouTube").pressSequentially("test", { delay: 50 });
  assert.equal(warmups, 1);
  assert.equal(searches, 0);
  assert.equal(requests.size, 0);
  await click("Search");
  await click("Play First");
  const modal = p.getByRole("dialog", { name: "Loading audio" });
  await modal.waitFor();
  assert.match(await modal.getByRole("status").innerText(), /First/);
  assert(await modal.locator("svg").isVisible());
  assert(
    await modal.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return (
        box.width === window.innerWidth &&
        box.height === window.innerHeight &&
        getComputedStyle(el, "::backdrop").backgroundColor ===
          "rgba(0, 0, 0, 0.1)"
      );
    }),
  );
  await p.screenshot({ path: ".data/loading-test.png" });
  release();
  await modal.waitFor({ state: "hidden" });
  await playing("First");
  await preloading;
  await click("Play Automatic");
  await modal.waitFor();
  await click("Cancel");
  await modal.waitFor({ state: "hidden" });
  await click("Play Automatic");
  await modal.waitFor();
  releaseAutomatic();
  await playing("Automatic");
  await click("Songs");
  await click("YouTube");
  await p.getByLabel("Search YouTube").fill(" TEST ");
  await click("Search");
  await click("Play First");
  await playing("First");
  assert.equal(searches, 1);
  assert.equal(requests.get(hits[0].id), 1);
  assert.equal(requests.get(hits[1].id), 1);
  await click("Song options: Last");
  await click("Add to Queue");
  await click("Song options: Next");
  await p.getByRole("dialog").getByText("Play Next").click();
  await p.locator(".mini .identity").click();
  await click("Queue");
  assert.deepEqual(await p.locator(".queue .identity b").allTextContents(), [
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
  await p.locator(".mini .identity").click();
  await click("Queue");
  const audio = p.locator("audio");
  const before = await audio.evaluate((el) => {
    el.addEventListener("pause", () => (el.dataset.paused = "true"));
    return el.currentTime;
  });
  await click("Remove Last from queue");
  assert.equal(await p.locator(".queue .identity b").count(), 4);
  await p.screenshot({ path: ".data/queue-test.png" });
  await click("Clear Queue");
  assert.deepEqual(await p.locator(".queue .identity b").allTextContents(), [
    "Saved",
  ]);
  assert(await button("Clear Queue").isDisabled());
  assert(
    await audio.evaluate(
      (el, prior) =>
        !el.paused && !el.dataset.paused && el.currentTime >= prior,
      before,
    ),
  );
  await audio.evaluate((el) => {
    el.currentTime = el.duration - 0.35;
  });
  await p.waitForFunction(() => document.querySelector("audio").ended);
  assert.deepEqual(errors, []);
  console.log(
    "Verified priority, queue order, automatic continuation, navigation and mixed library playback.",
  );
} finally {
  await b.close();
}
