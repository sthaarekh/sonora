import { chromium } from "playwright";
import assert from "node:assert/strict";
import ffmpeg from "ffmpeg-static";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
execFileSync(ffmpeg, [
  "-y",
  "-v",
  "error",
  "-f",
  "lavfi",
  "-i",
  "sine=duration=8",
  "-metadata",
  "artist=Sonora",
  ".data/test.wav",
]);
const b = await chromium.launch({ channel: "chromium" });
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
p.on("pageerror", (e) => console.log(e.message));
p.setDefaultTimeout(12000);
const click = (text) => p.getByText(text, { exact: true }).first().click();
await p.goto("http://localhost:3000/library");
await p.getByPlaceholder("Password").fill(fs.readFileSync(0, "utf8").trimEnd());
await click("Unlock");
await p.getByText("Your library is empty").waitFor();
await click("Import");
await p.locator("input[type=file]").first().setInputFiles(".data/test.wav");
const original = p.waitForEvent("download");
await click("Download original");
assert.deepEqual(
  fs.readFileSync(await (await original).path()),
  fs.readFileSync(".data/test.wav"),
);
const converted = p.waitForEvent("download");
await click("Download MP3");
assert.match((await converted).suggestedFilename(), /\.mp3$/);
await click("Save to library");
await p.getByText("Saved", { exact: true }).waitFor();
await click("Library");
await p.getByText("All media").waitFor();
await p.screenshot({ path: ".data/lib.png" });
await click("test");
await p.getByLabel("Pause", { exact: true }).waitFor();
await click("Downloader");
await p.waitForTimeout(500);
assert(
  await p.locator("audio").evaluate((a) => a.currentTime > 0 && !a.paused),
);
await p.locator(".mini .identity").click();
await p.waitForTimeout(600);
await p.screenshot({ path: ".data/player.png" });
await p.getByLabel("Minimize").click();
await click("Library");
p.on("dialog", (d) => d.accept());
await p.getByLabel("Track options").click();
await click("Delete media");
await p.getByText("Your library is empty").waitFor();
await b.close();
