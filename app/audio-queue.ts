import type { Hit } from "../lib/search";
import type { Job, Track } from "../lib/types";
import { api } from "./common";

export const searchId = (hit: Hit) => "yt:" + hit.id;

export function insertTrack(
  queue: string[],
  current: string,
  id: string,
  next: boolean,
) {
  if (id === current) return queue;
  const rest = queue.filter((x) => x !== id);
  rest.splice(next ? rest.indexOf(current) + 1 : rest.length, 0, id);
  return rest;
}

export async function loadAudio(
  hit: Hit,
  signal: AbortSignal,
  progress?: (percent: number) => void,
): Promise<Track> {
  const response = await fetch("/api/listen-youtube/" + hit.id, {
    method: "POST",
    headers: { Prefer: "wait=20" },
    body: "{}",
    signal,
  });
  let id = response.headers.get("X-Sonora-Job");
  const cancel = () => {
    if (id) void api("cancel/" + id, {}).catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    let job: Job & { availableUntil?: number };
    try {
      job = await response.json();
    } catch (error) {
      if (!id || signal.aborted) throw error;
      // Recover an interrupted response without starting another conversion.
      job = await api<Job>("status/" + id, undefined, signal);
    }
    if (!response.ok) throw Error(job.error || "Audio unavailable.");
    id = job.id;
    while (["inspect", "working", "convert"].includes(job.state)) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      job = await api<Job>("status/" + job.id, undefined, signal);
      if (job.progress > 0) progress?.(job.progress);
    }
    if (job.state !== "done") throw Error(job.error || "Audio unavailable.");
    return {
      ...job,
      id: searchId(hit),
      streamId: job.id,
      validUntil: (job.availableUntil || Date.now() + 3600000) - 60000,
    };
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
