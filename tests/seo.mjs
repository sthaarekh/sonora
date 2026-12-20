import assert from "node:assert/strict";
import sharp from "sharp";

const origin = process.argv[2] || "http://localhost:3000";
const site = "https://sonora.sthaarekh.com.np/";
async function get(path) {
  const response = await fetch(new URL(path, origin));
  assert.equal(response.status, 200, path);
  return response;
}
const home = await (await get("/")).text();
for (const fragment of [
  "<title>YouTube to MP3 &amp; MP4 Downloader | Sonora</title>",
  'name="description" content="Paste a YouTube link',
  `rel="canonical" href="${new URL(site).origin}"`,
  `property="og:image" content="${site}share.png"`,
  'name="twitter:card" content="summary_large_image"',
  "<h1>Download audio and video.</h1>",
]) assert.ok(home.includes(fragment), fragment);
assert.doesNotMatch(home, /name="robots" content="[^"]*noindex/);
const data = JSON.parse(home.match(/<script type="application\/ld\+json">([^<]+)</)[1]);
assert.deepEqual(data["@graph"].map(item => item["@type"]), ["WebSite", "WebApplication"]);
const robots = await (await get("/robots.txt")).text();
assert.ok(robots.includes("Sitemap: " + site + "sitemap.xml"));
assert.ok(robots.includes("Disallow: /api/"));
const sitemap = await (await get("/sitemap.xml")).text();
assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), [site]);
const library = await get("/library");
assert.match(await library.text(), /name="robots" content="noindex, nofollow"/);
for (const res of [library, await get("/offline.html"), await fetch(new URL("/api/library", origin))]) {
  assert.match(res.headers.get("x-robots-tag") || "", /noindex/, res.url);
}
const card = await sharp(await (await get("/share.png")).arrayBuffer()).metadata();
assert.deepEqual([card.width, card.height], [1200, 630]);
await get("/wave.svg");
console.log("SEO checks passed on", origin);
