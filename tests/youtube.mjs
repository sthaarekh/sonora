import { chromium } from "playwright";
import assert from "node:assert/strict";
import ffprobe from "@ffprobe-installer/ffprobe";
import { execFileSync } from "node:child_process";
const id = process.argv[2];
assert(/^[-\w]{11}$/.test(id));
const browser = await chromium.launch({ channel: "chromium" });
try {
  for (const format of ["MP3", "MP4"]) {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto("http://localhost:3000/", { waitUntil: "networkidle" });
    await p
      .getByLabel("Media URL")
      .fill(
        format === "MP3"
          ? "https://music.youtube.com/watch?v=" + id
          : "https://youtu.be/" + id,
      );
    await p.getByRole("button", { name: "Download", exact: true }).click();
    const button = p.getByRole("button", {
      name: "Download " + format,
      exact: true,
    });
    await button.waitFor({ timeout: 18000 });
    await p.screenshot({ path: ".data/preview.png" });
    const download = p.waitForEvent("download", { timeout: 180000 });
    await button.click();
    const file = await Promise.race([
      download,
      p
        .locator("main [role=alert]")
        .waitFor({ timeout: 180000 })
        .then(async () => {
          throw Error(await p.locator("main [role=alert]").innerText());
        }),
    ]);
    const meta = JSON.parse(
      execFileSync(ffprobe.path, [
        "-v",
        "error",
        "-of",
        "json",
        "-show_streams",
        "-show_format",
        await file.path(),
      ]),
    );
    console.log(
      format,
      file.suggestedFilename(),
      meta.format.duration,
      meta.streams.map((s) => s.codec_name),
    );
    assert(meta.streams.some((s) => s.codec_type === "audio"));
    assert.equal(
      meta.streams.some(
        (s) => s.codec_type === "video" && !s.disposition.attached_pic,
      ),
      format === "MP4",
    );
    await file.delete();
    await p.close();
  }
} finally {
  await browser.close();
}
