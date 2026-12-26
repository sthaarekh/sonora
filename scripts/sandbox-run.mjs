import { readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { audioProcess, fetchVideo } from "./lib/youtube.ts";
import { processMedia } from "./lib/media.ts";
const dir = process.cwd() + "/scratch";
await mkdir(dir, { recursive: true });
const waiting = process.argv.includes("--standby");
const signal = AbortSignal.timeout(waiting ? 245000 : 220000);
const standby = waiting ? audioProcess(dir, signal) : undefined;
standby?.catch(() => {});
async function nextJob() {
  const timeout = Date.now() + 25000;
  for (;;) {
    try {
      return JSON.parse(await readFile("job.json", "utf8"));
    } catch (error) {
      if (
        !waiting ||
        Date.now() > timeout ||
        (error.code !== "ENOENT" && !(error instanceof SyntaxError))
      )
        throw error;
      await delay(30);
    }
  }
}
const j = await nextJob();
if (j.youtube) {
  if (!existsSync("local-video")) await fetchVideo(j, dir, signal, standby);
  await processMedia(j, dir, signal, () => {});
  if (!j.audio || (j.format === "mp4" && !j.height))
    throw Error("Missing streams");
  await rm(dir + "/source", { force: true });
  await rm(dir + "/cover.jpg", { force: true });
  j.state = "convert";
}
await processMedia(j, dir, signal, () => {});
await writeFile("result.json", JSON.stringify(j));
