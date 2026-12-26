import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import ffprobe from "@ffprobe-installer/ffprobe";
import { execFileSync } from "node:child_process";
const id = process.argv[2];
assert(/^[-\w]{11}$/.test(id));
const origin = process.argv[3] || "http://localhost:3000";
const browser = await chromium.launch({ channel: "chromium" });
const mac = process.argv.includes("--mac");
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
});
if (mac) {
  assert(
    ["http://127.0.0.1:3137", "https://sonora.sthaarekh.com.np"].includes(
      origin,
    ),
  );
  await context.grantPermissions(["local-network-access"], { origin });
  const login = await context.request.post(origin + "/api/login", {
    headers: { Origin: origin },
    data: { password: readFileSync(0, "utf8").trimEnd() },
    maxRedirects: 0,
  });
  assert.equal(login.status(), 200);
}
try {
  for (const format of ["MP3", "MP4"]) {
    const p = await context.newPage();
    try {
      p.on("pageerror", (e) => console.error(e.message));
      await p.goto(origin, { waitUntil: "networkidle" });
      await p
        .getByLabel("Media URL")
        .fill(
          format === "MP3"
            ? "https://music.youtube.com/watch?v=" + id
            : "https://youtu.be/" + id,
        );
      await p.getByRole("button", { name: "Download", exact: true }).click();
      if (mac) await p.getByLabel("Use Mac helper").check({ timeout: 10000 });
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
      if (mac) assert(file.url().startsWith("blob:"));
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
      assert(Number(meta.format.duration) > 0);
      assert(meta.format.format_name.split(",").includes(format.toLowerCase()));
      assert(meta.streams.some((s) => s.codec_type === "audio"));
      assert.equal(
        meta.streams.some(
          (s) => s.codec_type === "video" && !s.disposition.attached_pic,
        ),
        format === "MP4",
      );
      await file.delete();
    } catch (error) {
      console.error(format, error.message);
      process.exitCode = 1;
    } finally {
      await p.close();
    }
  }
} finally {
  if (mac)
    await context.request.post(origin + "/api/logout", {
      headers: { Origin: origin },
      data: {},
    });
  await browser.close();
}
