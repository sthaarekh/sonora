import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ channel: "chromium" });
const context = await b.newContext();
const p = await context.newPage();
let failures = 0;
try {
  for (const route of ["/", "/library"]) {
    await p.goto("http://localhost:3000" + route);
    await p.waitForLoadState("networkidle");
    await p.keyboard.press("Tab");
    assert(
      await p.locator("a.brand").evaluate((x) => x === document.activeElement),
    );
    for (const width of [1280, 375, 390, 430, 768]) {
      await p.setViewportSize({ width, height: 820 });
      if (width === 390) await p.getByLabel("Toggle theme").click();
      assert.equal(width, await p.evaluate(() => document.body.scrollWidth));
      if ([375, 430].includes(width)) {
        const { violations } = await new AxeBuilder({ page: p })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        for (const v of violations)
          console.log(
            route,
            width,
            v.id,
            v.nodes.map((n) => n.target),
          );
        failures += violations.length;
      }
      await p.screenshot({
        path: ".data/" + (route === "/" ? "main" : "login") + width + ".png",
      });
    }
  }
  assert.equal(failures, 0);
  console.log(
    "Layout, keyboard focus and automated accessibility checks passed",
  );
} finally {
  await b.close();
}
