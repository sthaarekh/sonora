import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
const origin = process.argv[2] || "http://localhost:3000";
const b = await chromium.launch({ channel: "chromium" });
try {
  const p = await b.newPage({ viewport: { width: 375, height: 812 } });
  const button = (name) => p.getByRole("button", { name, exact: true });
  const post = async (path, data) => {
    const res = await p.request.post(origin + "/api/" + path, {
      headers: { origin },
      data,
    });
    assert.equal(res.status(), 200);
    return res.json();
  };
  const library = async () =>
    (await p.request.get(origin + "/api/library")).json();
  await p.goto(origin + "/library", { waitUntil: "networkidle" });
  await p.getByPlaceholder("Password").fill(readFileSync(0, "utf8").trimEnd());
  await button("Unlock").click();
  await button("YouTube").click();
  const initial = await library();
  const name = "Sonora test " + Date.now();
  await p.getByLabel("Search YouTube").fill("Seti Khola Preezol");
  await button("Search").click();
  const row = p
    .locator(".track")
    .filter({ has: p.locator('img[src*="N0soCotJJII"]') })
    .first();
  await row.waitFor();
  await p.waitForLoadState("networkidle");
  await p.screenshot({ path: ".data/song-actions.png" });
  assert(
    !initial.tracks.some((t) => t.youtube === "N0soCotJJII"),
    "Test requires an unsaved song",
  );
  let created;
  try {
    await row.getByRole("button", { name: /^Save to library:/ }).click();
    await p
      .locator('main [role=alert],main button[title="Saved to library"]')
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: 130000 });
    const error = await p.locator("main [role=alert]").allTextContents();
    if (error.length) throw Error(error[0]);
    const saved = (await library()).tracks.find(
      (t) => t.youtube === "N0soCotJJII",
    );
    assert(
      saved &&
        !saved.temporary &&
        !initial.tracks.some((t) => t.id === saved.id),
    );
    created = saved.id;
    await row.getByRole("button", { name: /^Song options:/ }).click();
    await button("Add to playlist").click();
    await p.getByLabel("New playlist name").fill(name);
    await button("Create and add").click();
    await p.getByText("Added to " + name, { exact: true }).waitFor();
    assert.deepEqual((await library()).lists.find((x) => x.name === name).ids, [
      created,
    ]);
    await row.getByRole("button", { name: /^Play / }).click();
    await p.waitForFunction(
      () => document.querySelector("audio")?.currentTime > 0,
    );
    assert(
      (await p.locator("audio").getAttribute("src")).includes(
        "/api/media/" + created + "/",
      ),
    );
    console.log(
      "Saved, created playlist, confirmed persistence and played from private storage",
    );
  } finally {
    if (created) {
      await post("delete/" + created, {});
      const data = await library();
      if (data.lists.some((x) => x.name === name && x.ids.length === 0))
        await post(
          "lists",
          data.lists.filter((x) => x.name !== name || x.ids.length),
        );
    }
  }
} finally {
  await b.close();
}
