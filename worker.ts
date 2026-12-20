import { fetchVideo } from "./lib/youtube";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { db, get, put, remove, drop } from "./lib/store";
import { Job } from "./lib/types";
import { processMedia } from "./lib/media";
import { setTimeout as wait } from "node:timers/promises";
async function tick() {
  // A worker refreshes its lease while processing. Interruptions become retryable failures.
  await db.$executeRaw`UPDATE "Entry" SET "value"="value" || '{"state":"failed","error":"Worker interrupted. Retry this export."}'::jsonb WHERE "key" LIKE 'job:%' AND "value"->>'state'='working' AND ("value"->>'lease')::bigint < ${Date.now()}`;

  const expired = await db.entry.findMany({
    where: { expires: { lt: new Date() } },
    take: 30,
  });
  for (const { key } of expired) {
    if (key.startsWith("job:"))
      await Promise.all(
        ["src", "out", "jpg", "listen"].map((x) => remove(key.slice(4) + x)),
      );
    await drop(key);
  }
  const row = await db.entry.findFirst({
    where: {
      key: { startsWith: "job:" },
      OR: ["inspect", "convert"].map((equals) => ({
        value: { path: ["state"], equals },
      })),
    },
    orderBy: { expires: "asc" },
  });
  if (!row) return wait(900);
  const key = row.key,
    j = row.value as unknown as Job;
  const claim = await db.entry.updateMany({
    where: { key, value: { equals: row.value! } },
    data: { value: { ...j, lease: Date.now() + 120000, state: "working" } },
  });
  if (!claim.count) return;
  const dir = await mkdtemp(tmpdir() + "/sonora-"),
    ctrl = new AbortController();
  let progress = 0;
  const timer = setInterval(async () => {
    try {
      const current = await get<Job>(key);
      if (current?.state !== "working") ctrl.abort();
      else
        await db.entry.updateMany({
          where: { key, value: { path: ["state"], equals: "working" } },
          data: { value: { ...current, lease: Date.now() + 120000, progress } },
        });
    } catch {
      ctrl.abort();
    }
  }, 700);
  try {
    if (j.youtube && j.state === "inspect") {
      await fetchVideo(j, dir, ctrl.signal);
      await processMedia(j, dir, ctrl.signal, () => {});
      if (!j.audio || (j.format === "mp4" && !j.height))
        throw Error("Missing streams");
      j.state = "convert";
      await rm(dir + "/source", { force: true });
    }
    await processMedia(
      j,
      dir,
      ctrl.signal,
      (s) => (progress = Math.min(99, Math.floor((100 * s) / j.duration))),
    );
  } catch (e) {
    console.error(e);
    j.error = j.youtube
      ? "Could not download this video. Choose a public, non-live video under 4 hours and 512 MB, or upload an authorized file."
      : j.state === "inspect"
        ? "Unsupported file. Choose a playable original under four hours."
        : "Export failed. Try a smaller size or another format.";
    j.state = "failed";
  } finally {
    clearInterval(timer);
    await rm(dir, { recursive: true, force: true });
  }
  if ((await get<Job>(key))?.state === "working") await put(key, j, 3600);
}
async function main() {
  for (;;) {
    try {
      await tick();
    } catch (e) {
      console.error(e);
      await wait(3000);
    }
  }
}
void main();
