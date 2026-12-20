import { chromium } from "playwright";
import fs from "node:fs";
import assert from "node:assert/strict";
const origin = process.argv[2] || "http://localhost:3000";
const b = await chromium.launch({ channel: "chromium" });
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  p.on("pageerror", (e) => console.log(e.message));
  p.setDefaultTimeout(100000);
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await p.goto(origin + "/library", { waitUntil: "networkidle" });
  await p
    .getByPlaceholder("Password")
    .fill(fs.readFileSync(0, "utf8").trimEnd());
  await click("Unlock");
  await click("YouTube");
  await p.getByLabel("Search YouTube").fill("seti khola preezol");
  await click("Search");
  const results = p.getByRole("button", { name: /^Play Seti Khola/i });
  await results.first().waitFor({ timeout: 23000 });
  await p.waitForLoadState("networkidle");
  await p.screenshot({ path: ".data/search.png" });
  console.log("Results", await results.count());
  await results.first().click();
  await p.waitForFunction(
    () =>
      document.querySelector("audio")?.currentTime > 0 ||
      document.querySelector("main [role=alert]"),
  );
  const error = await p.locator("main [role=alert]").allTextContents();
  if (error.length) throw Error(error[0]);
  assert.equal(await p.locator("video").count(), 0);
  const path = await p.locator("audio").getAttribute("src");
  assert(path.startsWith("/api/listening/"));
  assert.equal((await fetch(origin + path)).status, 401);
  console.log("Audio started, no video, anonymous access denied");
} finally {
  await b.close();
}
