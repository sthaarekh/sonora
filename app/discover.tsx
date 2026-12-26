import LoadingWindow from "./loading-window";
import { api, media } from "./common";
import { attachPreload } from "./progressive";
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
import { savedAudio, type loadAudio } from "./audio-queue";
import type { Hit } from "../lib/search";
import type { Track, Library } from "../lib/types";

export default function Discover({
  playingId,
  onPlay,
  onQueue,
  data,
  change,
  getAudio,
  search,
}: {
  playingId?: string;
  data: Library;
  change: (path: string, body?: unknown) => Promise<void>;
  getAudio: typeof loadAudio;
  search: (query: string, signal: AbortSignal) => Promise<Hit[]>;
  onPlay: (track: Track, hit: Hit, following: Hit[]) => void;
  onQueue: (hit: Hit, next: boolean) => string;
}) {
  const [hits, setHits] = useState<Hit[]>(),
    [busy, setBusy] = useState(""),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");

  const lastWarmup = useRef(0);
  function warmOnInput() {
    const now = Date.now();
    if (
      now - lastWarmup.current < 20000 ||
      (navigator as Navigator & { connection?: { saveData?: boolean } })
        .connection?.saveData
    )
      return;
    lastWarmup.current = now;
    void api("warm-player", {}).catch(() => {});
  }
  const controller = useRef<AbortController | null>(null);
  const buffered = useRef<{ id: string; audio: Blob } | null>(null);
  const dwell = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stopDwell = () => clearTimeout(dwell.current);
  const warming = useRef<AbortController | null>(null);
  const [warm, setWarm] = useState<{
    id: string;
    state: "Loading" | "Ready" | "Sign-in required";
  }>();
  useEffect(
    () => () => {
      clearTimeout(dwell.current);
      controller.current?.abort();
      warming.current?.abort();
    },
    [],
  );

  function focusResult(hit: Hit) {
    stopDwell();
    if (busy || warm?.id === hit.id || playingId === hit.id) return;
    dwell.current = setTimeout(() => prime(hit), 300);
  }

  // Only one speculative request at a time. The queue shares
  // its pending task with Play and Save, so clicking early never restarts it.
  function prime(hit?: Hit) {
    if (!hit || playingId === hit.id) return;
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    if (connection?.saveData) return;
    warming.current?.abort();
    buffered.current = null;
    const c = new AbortController();
    warming.current = c;
    setWarm({ id: hit.id, state: "Loading" });
    const local = savedAudio(data.tracks, hit);
    const task = local
      ? Promise.resolve(local)
      : getAudio(hit, c.signal, undefined, true);
    void task
      .then(async (track) => {
        // A cached job returns metadata only. Buffer one small file in this
        // view so a click does not need another storage round trip.
        if (
          !track.progressive &&
          track.format === "mp3" &&
          track.size > 0 &&
          track.size <= 12 * 1024 * 1024
        ) {
          const response = await fetch(media(track), { signal: c.signal });
          if (!response.ok) throw Error("Preload unavailable");
          const audio = await response.blob();
          if (c.signal.aborted || audio.size !== track.size) return;
          buffered.current = { id: track.streamId || track.id, audio };
        }
        if (!c.signal.aborted) setWarm({ id: hit.id, state: "Ready" });
      })
      .catch((error) => {
        if (!c.signal.aborted)
          setWarm(
            /sign.in/i.test(error.message)
              ? { id: hit.id, state: "Sign-in required" }
              : undefined,
          );
      });
  }
  async function run(
    label: string,
    work: (signal: AbortSignal) => Promise<void>,
  ) {
    stopDwell();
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
  const saved = (hit: Hit) => savedAudio(data.tracks, hit);
  function perform(
    hit: Hit,
    action: "play" | "save",
    playlist?: { index?: number; name: string },
    retrying = false,
  ) {
    select(undefined);
    retry.current = () => perform(hit, action, playlist, true);
    if (
      !retrying &&
      warm?.id === hit.id &&
      warm.state === "Sign-in required" &&
      !saved(hit)
    ) {
      setError(
        "YouTube requires sign-in for this recording. Open it on YouTube to sign in, or choose another result.",
      );
      setFailed(hit);
      return;
    }
    if (retrying) setWarm(undefined);
    void run(hit.id, async (signal) => {
      try {
        const existing = saved(hit);
        const track =
          existing ??
          (await getAudio(
            hit,
            signal,
            (percent) => setMessage("Loading audio · " + percent + "%"),
            action === "play",
          ));
        signal.throwIfAborted();
        if (action === "play") {
          if (warm?.id === hit.id && warm.state === "Loading") {
            // Native playback will issue its own range request if clicked
            // before a cached file finishes buffering.
            warming.current?.abort();
            setWarm(undefined);
          }
          const buffer = buffered.current;
          if (
            playingId !== hit.id &&
            buffer &&
            buffer.id === (track.streamId || track.id)
          ) {
            attachPreload(buffer.id, buffer.audio);
            buffered.current = null;
          }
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
          warming.current?.abort();
          buffered.current = null;
          setWarm(undefined);
          setHits(undefined);
          void run("search", async (signal) => {
            const results = await search(query, signal);
            if (signal.aborted) return;
            setHits(results);
            prime(results[0]);
          });
        }}
      >
        <Search />
        <input
          name="q"
          onInput={warmOnInput}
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
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") focusResult(hit);
            }}
            onPointerLeave={stopDwell}
            onFocus={(e) => {
              if (e.currentTarget.matches(":focus-visible")) focusResult(hit);
            }}
            onBlur={stopDwell}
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
                {warm?.id === hit.id && !saved(hit) && (
                  <span role="status"> · {warm.state}</span>
                )}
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
