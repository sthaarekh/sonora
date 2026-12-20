import { readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { fetchVideo } from "./lib/youtube.ts";
import { processMedia } from "./lib/media.ts";
const j = JSON.parse(await readFile("job.json", "utf8"));
const dir = process.cwd() + "/scratch";
await mkdir(dir, { recursive: true });
const signal = AbortSignal.timeout(220000);
if (j.youtube) {
  await fetchVideo(j, dir, signal);
  await processMedia(j, dir, signal, () => {});
  if (!j.audio || (j.format === "mp4" && !j.height))
    throw Error("Missing streams");
  await rm(dir + "/source", { force: true });
  await rm(dir + "/cover.jpg", { force: true });
  j.state = "convert";
}
await processMedia(j, dir, signal, () => {});
await writeFile("result.json", JSON.stringify(j));
