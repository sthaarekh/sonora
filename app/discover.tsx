import LoadingWindow from "./loading-window";
import { useEffect, useRef, useState } from "react";
import {
  Headphones,
  Play,
  Search,
  Plus,
  Check,
  ListPlus,
  MoreHorizontal,
  ListEnd,
  ListStart,
  X,
} from "lucide-react";
import { loadAudio } from "./audio-queue";
import { api } from "./common";
import type { Hit } from "../lib/search";
import type { Job, Track, Library } from "../lib/types";

export default function Discover({
  onPlay,
  onQueue,
  data,
  change,
  current,
}: {
  data: Library;
  change: (path: string, body?: unknown) => Promise<void>;
  current?: Track;
  onPlay: (track: Track, hit: Hit, following: Hit[]) => void;
  onQueue: (hit: Hit, next: boolean) => string;
}) {
  const [hits, setHits] = useState<Hit[]>(),
    [busy, setBusy] = useState(""),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function run(
    label: string,
    work: (signal: AbortSignal) => Promise<void>,
  ) {
    controller.current?.abort();
    const c = (controller.current = new AbortController());
    setError("");
    notify("");
    setFailed(undefined);
    setBusy(label);
    setMessage(label === "search" ? "Searching YouTube…" : "Loading audio");
    try {
      await work(c.signal);
    } catch (e) {
      if (!c.signal.aborted) setError((e as Error).message);
    } finally {
      if (controller.current === c) {
        setBusy("");
        setMessage("");
      }
    }
  }
  const [selected, select] = useState<Hit>(),
    [notice, notify] = useState(""),
    [failed, setFailed] = useState<Hit>();
  const [options, menu] = useState<Hit>();
  const retry = useRef<() => void>(() => {});
  const saved = (hit: Hit) =>
    data.tracks.find((x) => x.youtube === hit.id && x.format === "mp3");
  function perform(
    hit: Hit,
    action: "play" | "save",
    playlist?: { index?: number; name: string },
  ) {
    select(undefined);
    retry.current = () => perform(hit, action, playlist);
    void run(hit.id, async (signal) => {
      try {
        const existing = saved(hit);
        let track = existing;
        if (!track && current?.youtube === hit.id) {
          const loaded = await api<Job>(
            "status/" + (current.streamId || current.id),
            undefined,
            signal,
          ).catch(() => null);
          if (loaded?.state === "done") track = loaded;
        }
        track ??= await loadAudio(hit, signal, (percent) =>
          setMessage("Loading audio · " + percent + "%"),
        );
        signal.throwIfAborted();
        if (action === "play") {
          onPlay(
            track,
            hit,
            hits?.slice(hits.findIndex((x) => x.id === hit.id) + 1) || [],
          );
          return;
        }
        setMessage("Saving to library…");
        await change(
          (existing ? "playlist-track/" : "save/") +
            (track.streamId || track.id),
          {
            playlist,
          },
        );
        notify(playlist ? "Added to " + playlist.name : "Saved to library");
      } catch (e) {
        if (!signal.aborted) {
          setFailed(hit);
        }
        throw e;
      }
    });
  }
  const selectedTrack = selected && saved(selected);
  return (
    <section>
      <form
        className="tools"
        onSubmit={(e) => {
          e.preventDefault();
          const query = String(new FormData(e.currentTarget).get("q")).trim();
          if (!query) return;
          setHits(undefined);
          void run("search", async (signal) => {
            const results = await api<Hit[]>(
              "search-youtube",
              { query },
              signal,
            );
            if (!signal.aborted) setHits(results);
          });
        }}
      >
        <Search />
        <input
          name="q"
          type="search"
          required
          maxLength={160}
          placeholder="Song, artist or album"
          aria-label="Search YouTube"
        />
        <button className="danger px-3" disabled={!!busy}>
          Search
        </button>
      </form>
      {busy && busy !== "search" && (
        <LoadingWindow
          title={hits?.find((hit) => hit.id === busy)?.title || "YouTube"}
          label={message}
          onCancel={
            message === "Saving to library…"
              ? undefined
              : () => controller.current?.abort()
          }
        />
      )}
      {busy === "search" && (
        <div className="row" role="status">
          {message}
          <button
            className="danger"
            onClick={() => controller.current?.abort()}
          >
            Cancel
          </button>
        </div>
      )}
      {notice && (
        <div className="row" role="status">
          <Check />
          {notice}
        </div>
      )}
      {error && (
        <>
          <p role="alert">{error}</p>
          {failed && (
            <div className="row">
              <button onClick={() => retry.current()}>Retry</button>
              <a
                className="studio px-3"
                target="_blank"
                rel="noreferrer"
                href={"https://www.youtube.com/watch?v=" + failed.id}
              >
                Open on YouTube ↗
              </a>
            </div>
          )}
        </>
      )}
      {!busy && !error && !hits?.length && (
        <div className="empty">
          <Headphones />
          <h2>{hits ? "No songs found" : "Listen to YouTube"}</h2>
          <p>
            {hits
              ? "Try another title or artist."
              : "Search for a song to play audio only."}
          </p>
        </div>
      )}
      {hits?.map((hit) => (
        <div className="track" key={hit.id}>
          <button
            disabled={!!busy}
            className="identity"
            aria-label={"Play " + hit.title}
            onClick={() => perform(hit, "play")}
          >
            <img
              className="art"
              alt=""
              loading="lazy"
              src={"https://i.ytimg.com/vi/" + hit.id + "/mqdefault.jpg"}
            />
            <span className="flex-1">
              <b>{hit.title}</b>
              <small>
                {hit.artist} · {hit.length}
              </small>
            </span>
            <Play className="danger" fill="currentColor" />
          </button>
          <button
            disabled={!!busy || !!saved(hit)}
            title={saved(hit) ? "Saved to library" : "Save to library"}
            aria-label={
              (saved(hit) ? "Saved to library: " : "Save to library: ") +
              hit.title
            }
            onClick={() => perform(hit, "save")}
          >
            {saved(hit) ? <Check className="danger" /> : <Plus />}
          </button>
          <button
            title="Song options"
            aria-label={"Song options: " + hit.title}
            onClick={() => menu(hit)}
          >
            <MoreHorizontal />
          </button>
        </div>
      ))}
      {options && (
        <dialog
          className="panel editor"
          aria-label="Song options"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => menu(undefined)}
        >
          <button
            className="float-right"
            aria-label="Close"
            onClick={() => menu(undefined)}
          >
            <X />
          </button>
          <h2>Song options</h2>
          <p>{options.title}</p>
          <button
            className="w-full justify-start"
            onClick={() => {
              notify(onQueue(options, true));
              menu(undefined);
            }}
          >
            <ListStart />
            Play Next
          </button>
          <button
            className="w-full justify-start"
            onClick={() => {
              notify(onQueue(options, false));
              menu(undefined);
            }}
          >
            <ListEnd />
            Add to Queue
          </button>
          <button
            disabled={!!busy}
            className="w-full justify-start"
            onClick={() => {
              select(options);
              menu(undefined);
            }}
          >
            <ListPlus />
            Add to playlist
          </button>
        </dialog>
      )}
      {selected && (
        <dialog
          className="panel editor"
          aria-label="Add to playlist"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => select(undefined)}
        >
          <button
            className="float-right"
            aria-label="Close"
            onClick={() => select(undefined)}
          >
            <X />
          </button>
          <h2>Add to playlist</h2>
          <p>{selected.title}</p>
          {!selectedTrack && (
            <small>This also saves the song to your library.</small>
          )}
          {data.lists.map((list, index) => {
            const added =
              !!selectedTrack && list.ids.includes(selectedTrack.id);
            return (
              <button
                disabled={added}
                key={index}
                className="w-full justify-start mt-1"
                onClick={() =>
                  perform(selected, "save", { index, name: list.name })
                }
              >
                {added ? <Check /> : <ListPlus />}
                {list.name}
              </button>
            );
          })}
          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(
                new FormData(e.currentTarget).get("name"),
              ).trim();
              if (name) perform(selected, "save", { name });
            }}
          >
            <input
              aria-label="New playlist name"
              name="name"
              maxLength={180}
              placeholder="New playlist name"
              required
            />
            <button className="primary w-full">
              <Plus />
              Create and add
            </button>
          </form>
        </dialog>
      )}
    </section>
  );
}
