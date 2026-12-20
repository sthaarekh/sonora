import { z } from "zod";
export type Hit = { id: string; title: string; artist: string; length: string };
const label = z
  .object({
    simpleText: z.string().optional(),
    runs: z.array(z.object({ text: z.string() })).optional(),
  })
  .transform((t) => t.simpleText || t.runs?.map((r) => r.text).join("") || "");
const item = z.object({
  videoId: z.string().regex(/^[\w-]{11}$/),
  title: label,
  ownerText: label.optional(),
  shortBylineText: label.optional(),
  lengthText: label,
});

export function parseResults(html: string) {
  const raw = html.match(
    /var ytInitialData\s*=\s*(\{.*?\});\s*<\/script>/s,
  )?.[1];
  if (!raw) throw Error("Search unavailable");
  const hits = new Map<string, Hit>();
  function walk(value: unknown) {
    if (!value || typeof value !== "object" || hits.size >= 12) return;
    if ("videoRenderer" in value) {
      const result = item.safeParse(value.videoRenderer);
      if (!result.success) return;
      const v = result.data;
      const seconds = v.lengthText
        .split(":")
        .reduce((n, x) => n * 60 + Number(x), 0);
      if (seconds > 0 && seconds <= 14400)
        hits.set(v.videoId, {
          id: v.videoId,
          title: v.title,
          artist: v.ownerText || v.shortBylineText || "YouTube",
          length: v.lengthText,
        });
      return;
    }
    for (const child of Object.values(value)) walk(child);
  }
  walk(JSON.parse(raw).contents);
  return [...hits.values()];
}
export async function searchYoutube(query: string) {
  const url = new URL("https://www.youtube.com/results");
  url.searchParams.set("search_query", query);
  url.searchParams.set("hl", "en");
  const response = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error("Search unavailable");
  return parseResults(await response.text());
}
