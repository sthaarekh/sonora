import { useState, useEffect, useRef } from "react";
import type { Track } from "../lib/types";
import type { Hit } from "../lib/search";
import { api } from "./common";
import { previewUrl } from "./progressive";
import {
  completedAudio,
  searchId,
  insertTrack,
  loadAudio,
} from "./audio-queue";

export function useQueue(tracks: Track[]) {
  const [ids, store] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.queue || "[]").filter((id: string) =>
        tracks.some((t) => t.id === id),
      );
    } catch {
      return [];
    }
  });
  const [current, start] = useState(() => localStorage.current || "");
  const [auto, play] = useState(false);
  const [results, remember] = useState<Record<string, Hit>>({});
  const [prepared, cache] = useState<Record<string, Track>>({});
  const [suggestions, suggest] = useState<string[]>([]);
  const [loading, wait] = useState("");
  const [error, warn] = useState("");
  const pending = useRef(
    new Map<string, { controller: AbortController; task: Promise<Track> }>(),
  );
  const searches = useRef(new Map<string, { hits: Hit[]; expires: number }>());
  async function search(query: string, signal: AbortSignal) {
    const key = query.toLowerCase();
    const cache = searches.current;
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.hits;
    const hits = await api<Hit[]>("search-youtube", { query }, signal);
    signal.throwIfAborted();
    cache.delete(key);
    if (cache.size >= 25) cache.delete(cache.keys().next().value!);
    cache.set(key, { hits, expires: Date.now() + 300000 });
    return hits;
  }
  const intent = useRef(0);
  useEffect(() => {
    const tasks = pending.current;
    return () => {
      for (const job of tasks.values()) job.controller.abort();
    };
  }, []);
  const saved = (hit: Hit) =>
    tracks.find((t) => t.format === "mp3" && t.youtube === hit.id);
  const key = (hit: Hit) => saved(hit)?.id || searchId(hit);
  const find = (id: string) => tracks.find((t) => t.id === id) || prepared[id];
  const song = find(current);
  const queue = ids.filter((id) => find(id) || results[id]);
  function set(next: string[]) {
    store(next);
    localStorage.setItem(
      "queue",
      JSON.stringify(next.filter((id) => !id.startsWith("yt:"))),
    );
  }
  function cancelLoading() {
    ++intent.current;
    wait("");
    for (const [id, task] of pending.current) {
      task.controller.abort();
      pending.current.delete(id);
    }
  }
  function remove(id?: string) {
    if (id === current) return;
    const keep = queue.filter(
      (x) => x === current || (id !== undefined && x !== id),
    );
    if (!id) cancelLoading();
    else pending.current.get(id)?.controller.abort();
    suggest((old) => old.filter((x) => keep.includes(x)));
    set(keep);
    warn("");
  }
  function activate(id: string) {
    start(id);
    play(true);
    wait("");
    warn("");
    if (!id.startsWith("yt:")) localStorage.setItem("current", id);
    else localStorage.removeItem("current");
  }
  function resolve(
    id: string,
    hit = results[id],
    progress?: (percent: number) => void,
    stream = true,
  ) {
    const track = find(id);
    const valid =
      track && (!track.temporary || (track.validUntil || 0) > Date.now());
    const replay =
      valid &&
      track.progressive &&
      !previewUrl(track.streamId) &&
      track.streamId;
    if (valid && !replay) return Promise.resolve(track);
    if (!hit) return Promise.reject(Error("Song unavailable"));
    const local = saved(hit);
    if (local) return Promise.resolve({ ...local, id, streamId: local.id });
    const running = pending.current.get(id);
    if (running && !running.controller.signal.aborted) return running.task;
    const controller = new AbortController();
    const task = (
      replay
        ? completedAudio(replay, controller.signal)
        : loadAudio(hit, controller.signal, progress, stream)
    )
      .then((track) => {
        if (!controller.signal.aborted)
          cache((old) => ({ ...old, [id]: track }));
        return track;
      })
      .finally(() => {
        if (pending.current.get(id)?.controller === controller)
          pending.current.delete(id);
      });
    pending.current.set(id, { task, controller });
    return task;
  }
  // A search can join a queue preload. Cancelling the search must leave
  // the queue's own work running.
  const getAudio: typeof loadAudio = async (
    hit,
    signal,
    progress,
    stream = false,
  ) => {
    signal.throwIfAborted();
    const id = searchId(hit);
    const previous = pending.current.get(id);
    const task = resolve(id, hit, progress, stream);
    const owner = pending.current.get(id);
    return new Promise<Track>((accept, reject) => {
      const abort = () => {
        if (owner && previous !== owner) owner.controller.abort();
        reject(signal.reason);
      };
      signal.addEventListener("abort", abort, { once: true });
      task
        .then(async (track) => {
          if (
            track.temporary &&
            track.streamId &&
            track.progressive &&
            (!stream || !previewUrl(track.streamId))
          )
            return completedAudio(track.streamId, signal);
          return track;
        })
        .then(accept, reject)
        .finally(() => signal.removeEventListener("abort", abort));
    });
  };
  function preload(id?: string) {
    if (id?.startsWith("yt:"))
      void resolve(id, results[id], undefined, false).catch(() => {});
  }
  async function choose(id: string, ended = false, hit?: Hit) {
    const ticket = ++intent.current;
    let i = queue.indexOf(id);
    for (;;) {
      if (results[id] || hit) wait((hit || results[id]).title);
      try {
        const item = await resolve(id, hit);
        if (ticket !== intent.current) return;
        if (item.streamId && !item.temporary) {
          set(queue.map((x) => (x === id ? item.streamId! : x)));
          activate(item.streamId);
        } else activate(item.id);
        return;
      } catch (e) {
        if (ticket !== intent.current) return;
        if (!ended || i < 0 || i + 1 >= queue.length) {
          wait("");
          warn((e as Error).message);
          return;
        }
        id = queue[++i];
        hit = undefined;
      }
    }
  }
  function begin(id: string, order: string[]) {
    ++intent.current;
    suggest([]);
    set(order);
    activate(id);
  }
  function fromSearch(track: Track, hit: Hit, following: Hit[]) {
    const id = track.temporary ? searchId(hit) : track.id;
    if (track.temporary)
      cache((old) => ({
        ...old,
        [id]: {
          ...track,
          id,
          streamId: track.streamId || track.id,
          validUntil: track.validUntil || Date.now() + 3300000,
        },
      }));
    const extra: Record<string, Hit> = {};
    for (const item of [hit, ...following]) extra[key(item)] = item;
    remember((old) => ({ ...old, ...extra }));
    const tail = following.map(key).filter((x) => x !== id);
    begin(id, [id, ...tail]);
    suggest(tail);
  }
  function enqueue(id: string, next: boolean, hit?: Hit) {
    if (song && (id === current || (hit && song.youtube === hit.id)))
      return "Already playing";
    if (hit) remember((old) => ({ ...old, [id]: hit }));
    const rest = queue.filter(
      (x) => x !== id && (!hit || results[x]?.id !== hit.id),
    );
    const cursor = rest.indexOf(current);
    const manual = rest.filter(
      (x, index) => index <= cursor || !suggestions.includes(x),
    );
    const tail = rest.filter((x) => !manual.includes(x));
    suggest(tail);
    set([...insertTrack(manual, current, id, next), ...tail]);
    if (!song) {
      void choose(id, false, hit);
      return "Added to queue";
    }
    return next ? "Playing next" : "Added to queue";
  }
  function reorder(order: string[]) {
    suggest([]);
    set(order);
  }
  return {
    song,
    current,
    auto,
    queue,
    choose,
    begin,
    enqueue,
    reorder,
    preload,
    loading,
    remove,
    cancelLoading,
    error,
    title: (id: string) =>
      find(id)?.title || results[id]?.title || "Unavailable",
    fromSearch,
    getAudio,
    search,
    queueSearch: (hit: Hit, next: boolean) => enqueue(key(hit), next, hit),
  };
}
