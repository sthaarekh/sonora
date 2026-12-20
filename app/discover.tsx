import { useEffect, useRef, useState } from "react";
import { Headphones, Play, Search } from "lucide-react";
import { api } from "./common";
import type { Hit } from "../lib/search";
import type { Job, Track } from "../lib/types";

export default function Discover({
  onPlay,
}: {
  onPlay: (track: Track) => void;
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
    setBusy(label);
    setMessage(label === "search" ? "Searching YouTube…" : "Preparing audio…");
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
  function play(hit: Hit) {
    void run(hit.id, async (signal) => {
      let j = await api<Job>("listen-youtube/" + hit.id, {}, signal);
      const cancel = () => void api("cancel/" + j.id, {}).catch(() => {});
      signal.addEventListener("abort", cancel, { once: true });
      try {
        while (["inspect", "convert", "working"].includes(j.state)) {
          await new Promise((r) => setTimeout(r, 1400));
          j = await api<Job>("status/" + j.id, undefined, signal);
          if (j.progress > 0)
            setMessage("Preparing audio · " + j.progress + "%");
        }
        if (j.state !== "done") throw Error(j.error || "Audio is unavailable.");
        if (!signal.aborted) onPlay(j);
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    });
  }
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
      {busy && (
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
      {error && <p role="alert">{error}</p>}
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
            onClick={() => play(hit)}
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
            <Play className="danger mr-2" fill="currentColor" />
          </button>
        </div>
      ))}
    </section>
  );
}
