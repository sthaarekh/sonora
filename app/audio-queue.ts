import { progressiveTrack } from "./progressive";
import type { Hit } from "../lib/search";
import type { Job, Track } from "../lib/types";
import { api } from "./common";

export const searchId = (hit: Hit) => "yt:" + hit.id;

// Match the exact video only. A saved film can also supply its audio rendition.
export function savedAudio(tracks: Track[], hit: Hit) {
  return (
    tracks.find((t) => t.youtube === hit.id && t.format === "mp3") ??
    tracks.find(
      (t) =>
        t.youtube === hit.id &&
        (t.listen || ["aac", "m4a", "flac"].includes(t.format)),
    )
  );
}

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
  stream = false,
): Promise<Track> {
  const response = await fetch("/api/listen-youtube/" + hit.id, {
    method: "POST",
    headers: {
      Prefer: "wait=20",
      Accept:
        stream &&
        typeof MediaSource !== "undefined" &&
        MediaSource.isTypeSupported("audio/mpeg")
          ? "audio/mpeg"
          : "application/json",
    },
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
      if (
        response.ok &&
        id &&
        response.body &&
        response.headers.get("content-type")?.startsWith("audio/mpeg")
      ) {
        const track = await progressiveTrack(hit, id, response.body);
        if (track) return track;
        // The server closed the stream without audio. Read its final error once.
        job = await api<Job>("status/" + id, undefined, signal);
      } else job = await response.json();
    } catch (error) {
      if (!id || signal.aborted) throw error;
      // Recover an interrupted response without starting another conversion.
      job = await api<Job>("status/" + id, undefined, signal);
    }
    if (!response.ok) throw Error(job.error || "Audio unavailable.");
    id = job.id;
    return await completedAudio(
      job.id,
      signal,
      { ...job, youtube: hit.id },
      progress,
    );
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export async function completedAudio(
  id: string,
  signal: AbortSignal,
  initial?: Job & { availableUntil?: number },
  progress?: (percent: number) => void,
): Promise<Track> {
  let job = initial ?? (await api<Job>("status/" + id, undefined, signal));
  while (["inspect", "working", "convert"].includes(job.state)) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    job = await api<Job>("status/" + id, undefined, signal);
    if (job.progress > 0) progress?.(job.progress);
  }
  if (job.state !== "done") throw Error(job.error || "Audio unavailable.");
  return {
    ...job,
    id: "yt:" + (job.youtube || initial?.youtube),
    streamId: job.id,
    validUntil: (initial?.availableUntil || Date.now() + 3600000) - 60000,
  };
}
