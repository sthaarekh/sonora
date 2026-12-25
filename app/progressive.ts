import type { Hit } from "../lib/search";
import type { Track } from "../lib/types";

// The blob URL owns only the active player. Replays use the completed file.
const live = new Map<string, string>();
export const previewUrl = (id?: string) => (id ? live.get(id) : undefined);

// Cached files can use native playback and seeking, including on Safari.
const preloaded = new Map<string, string>();
export function attachPreload(id: string, audio: Blob) {
  if (live.has(id) || preloaded.has(id)) return;
  const url = URL.createObjectURL(audio);
  preloaded.set(id, url);
}
export function releasePreload(id: string, url: string) {
  if (preloaded.get(id) !== url) return;
  preloaded.delete(id);
  URL.revokeObjectURL(url);
}
export const cachedUrl = (id: string) => preloaded.get(id);

export async function progressiveTrack(
  hit: Hit,
  id: string,
  body: ReadableStream<Uint8Array>,
): Promise<Track | undefined> {
  const reader = body.getReader();
  const first = await reader.read();
  if (first.done) return;
  const duration = hit.length
    .split(":")
    .reduce((n, x) => n * 60 + Number(x), 0);
  const source = new MediaSource();
  const url = URL.createObjectURL(source);
  live.set(id, url);
  const release = () => {
    live.delete(id);
    URL.revokeObjectURL(url);
    void reader.cancel().catch(() => {});
  };
  const unused = setTimeout(release, 30000);
  source.addEventListener("sourceclose", release, { once: true });
  source.addEventListener(
    "sourceopen",
    async () => {
      clearTimeout(unused);
      try {
        const buffer = source.addSourceBuffer("audio/mpeg");
        source.duration = duration;
        let block: ReadableStreamReadResult<Uint8Array> = first;
        while (!block.done && source.readyState === "open") {
          await new Promise<void>((resolve, reject) => {
            buffer.onupdateend = () => resolve();
            buffer.onerror = () => reject(Error("Invalid audio"));
            buffer.onabort = () => reject(Error("Stream closed"));
            buffer.appendBuffer(new Uint8Array(block.value!));
          });
          block = await reader.read();
        }
        if (source.readyState === "open") source.endOfStream();
      } catch {
        if (source.readyState === "open" && !source.sourceBuffers[0]?.updating)
          source.endOfStream("network");
        release();
      }
    },
    { once: true },
  );
  return {
    id: "yt:" + hit.id,
    streamId: id,
    youtube: hit.id,
    temporary: true,
    progressive: true,
    validUntil: Date.now() + 3300000,
    title: hit.title,
    artist: hit.artist,
    audio: true,
    format: "mp3",
    duration,
    height: 0,
    size: 0,
    added: 0,
    album: "",
    date: "",
    genre: "",
    track: "",
    hash: "",
    cover: true,
  };
}
