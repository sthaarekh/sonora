// Run with npx tsx scripts/branding.tsx after changing the waveform or logo.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { writeFileSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

function Wave() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 150">
      <defs>
        <linearGradient id="coral">
          <stop stopColor="#ff6c97" stopOpacity="0" />
          <stop offset=".25" stopColor="#ff3e84" />
          <stop offset=".5" stopColor="#fa1646" />
          <stop offset=".76" stopColor="#ff6334" />
          <stop offset="1" stopColor="#ff8342" stopOpacity="0" />
        </linearGradient>
      </defs>
      {Array.from({ length: 40 }, (_, i) => {
        const t = i / 39;
        return (
          <path
            key={i}
            d={Array.from({ length: 281 }, (_, k) => {
              const x = (k - 140) / 140,
                y =
                  Math.exp(-5 * x * x) *
                  (48 * Math.sin(10 * x + 3 * t - 1.4) +
                    21 * Math.sin(16 * x - 2 * t + 1.3) +
                    15 * (2 * t - 1));
              return (k ? "L" : "M") + k * 2 + " " + (75 - y).toFixed(2);
            }).join("")}
            fill="none"
            stroke="url(#coral)"
            strokeWidth="1.2"
            opacity=".65"
          />
        );
      })}
    </svg>
  );
}

async function generate() {
  const wave = renderToStaticMarkup(<Wave />);
  writeFileSync("public/wave.svg", wave);
  const logo = readFileSync("public/icon.png").toString("base64");
  const font = readFileSync(
    "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  ).toString("base64");
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await page.setContent(`
      <style>
        @font-face {font-family:Inter;src:url(data:font/woff2;base64,${font});font-weight:100 900}
        body {margin:0;background:#f5f5f7;color:#1d1d1f;font:700 52px Inter;letter-spacing:-.05em;text-align:center}
        header {display:flex;align-items:center;gap:18px;justify-content:center;padding-top:78px}
        svg {width:920px;display:block;margin:30px auto 24px}
        h1 {font-size:86px;letter-spacing:-.055em;margin:0}
      </style>
      <header><img width="78" src="data:image/png;base64,${logo}">Sonora</header>
      ${wave}
      <h1>YouTube to MP3 &amp; MP4</h1>
    `);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "public/share.png" });
  } finally {
    await browser.close();
  }
}
void generate();
