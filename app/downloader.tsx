import { useState, useRef } from "react";
import { motion } from "motion/react";
import {
  Clipboard,
  Link2,
  X,
  Download,
  Library,
  ImagePlus,
  Play,
  Music2,
} from "lucide-react";
import { macDownload } from "./mac-download";
import { api, media, Upload } from "./common";
import { Job, type Track, formats, heights, clock } from "../lib/types";
type Video = {
  id: string;
  url: string;
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
};
export default function Downloader({
  save,
  locked,
  tracks,
  unlock,
}: {
  save: (id: string) => Promise<void>;
  locked: boolean;
  tracks?: Track[];
  unlock: () => void;
}) {
  const [mac, setMac] = useState(false);
  const [completed, setCompleted] = useState("");
  const [maxHeight, max] = useState(0);
  const [url, setUrl] = useState(""),
    [job, set] = useState<Job>(),
    [yt, video] = useState<Video>(),
    [busy, status] = useState(""),
    [error, warn] = useState(""),
    [saved, done] = useState(false),
    [rev, bump] = useState(0);
  const abort = useRef<AbortController | null>(null),
    retry = useRef<() => void>(() => warn(""));
  async function run(label: string, fn: (s: AbortSignal) => Promise<void>) {
    retry.current = () => void run(label, fn);
    const c = (abort.current = new AbortController());
    warn("");
    setCompleted("");
    status(label);
    try {
      await fn(c.signal);
    } catch (e) {
      if (!c.signal.aborted) warn((e as Error).message);
    } finally {
      if (!c.signal.aborted) status("");
    }
  }
  async function poll(j: Job, s: AbortSignal) {
    const cancel = () => void api("cancel/" + j.id, {}).catch(() => {});
    if (s.aborted) return cancel();
    s.addEventListener("abort", cancel, { once: true });
    while (["inspect", "working", "convert"].includes(j.state)) {
      status(
        j.progress
          ? "Processing · " + j.progress + "%"
          : j.hash
            ? "Converting…"
            : j.youtube
              ? "Downloading " + j.format.toUpperCase() + "…"
              : "Reading media…",
      );
      await new Promise((r) => setTimeout(r, 850));
      j = await api("status/" + j.id, undefined, s);
    }
    s.removeEventListener("abort", cancel);
    if (j.state === "failed") throw Error(j.error);
    if (j.state === "ready") max(j.height);
    if (j.state === "done" && j.download) {
      const link = document.createElement("a");
      link.href = j.download;
      link.download = "";
      document.body.append(link);
      link.click();
      link.remove();
    }
    set(j.height && j.state === "ready" ? { ...j, format: "mp4" } : j);
  }
  function source(file?: File) {
    run(file ? "Uploading…" : "Checking link…", async (s) => {
      let name = file?.name;
      if (!file) {
        let u: URL;
        try {
          u = new URL(url.trim());
        } catch {
          throw Error("Paste a complete YouTube or direct media URL.");
        }
        const host = u.hostname.replace(/^(www|music|m)\./, "");
        if (["youtube.com", "youtu.be"].includes(host)) {
          const id =
            host === "youtu.be"
              ? u.pathname.slice(1)
              : u.searchParams.get("v") || u.pathname.split("/")[2];
          if (!/^[\w-]{11}$/.test(id || ""))
            throw Error("Choose a link to one YouTube video.");
          const savedTrack = tracks?.find(
            (t) => t.youtube === id && ["mp3", "mp4"].includes(t.format),
          );
          if (savedTrack) {
            video({
              id,
              title: savedTrack.title,
              author_name: savedTrack.artist,
              url: "https://www.youtube.com/watch?v=" + id,
              thumbnail_url: savedTrack.cover
                ? media(savedTrack, "jpg")
                : undefined,
            });
          } else video({ ...(await api<Video>("youtube/" + id, {}, s)), id });
          return;
        }
        name = u.pathname.split("/").pop();
      }
      if (file && file.size > 4_000_000) {
        if (file.size > 536870912) throw Error("Choose a file under 512 MiB.");
        const ticket = await api<{ key: string; credential: string } | null>(
          "upload-ticket",
          {},
          s,
        );
        if (ticket) {
          const { put } = await import("@vercel/blob/client");
          await put(ticket.key + "src", file, {
            access: "private",
            token: ticket.credential,
            multipart: true,
            abortSignal: s,
            onUploadProgress: (e) =>
              status("Uploading · " + Math.floor(e.percentage) + "%"),
          });
          await poll(
            await api(
              "uploaded/" +
                ticket.key +
                "?name=" +
                encodeURIComponent(file.name),
              {},
              s,
            ),
            s,
          );
          return;
        }
      }
      await poll(
        await api(
          (file ? "upload" : "direct") +
            "?name=" +
            encodeURIComponent(name || "Original"),
          file || { url },
          s,
        ),
        s,
      );
    });
  }
  const isVideo = job && ["mp4", "webm"].includes(job.format);
  function reset() {
    set(undefined);
    video(undefined);
    warn("");
    done(false);
    setUrl("");
  }
  return (
    <main
      className="landing"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy && !job && e.dataTransfer.files[0])
          source(e.dataTransfer.files[0]);
      }}
    >
      <section className="center">
        {!job && !yt && (
          <>
            <div className="wave" aria-hidden />
            <h1>Download audio and video.</h1>
            <p>Paste a YouTube link and choose MP3 or MP4.</p>
            <form
              className="bar"
              onSubmit={(e) => {
                e.preventDefault();
                source();
              }}
            >
              <Link2 />
              <input
                aria-label="Media URL"
                placeholder="Paste a YouTube or media link"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
              />
              {url ? (
                <button
                  type="button"
                  aria-label="Clear link"
                  onClick={() => setUrl("")}
                >
                  <X />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Paste from clipboard"
                  className="paste"
                  onClick={() =>
                    (navigator.clipboard?.readText() ?? Promise.reject())
                      .then(setUrl)
                      .catch(() => {
                        retry.current = () =>
                          document
                            .querySelector<HTMLInputElement>(".bar input")
                            ?.focus();
                        warn("Paste directly into the link field.");
                      })
                  }
                >
                  <Clipboard />
                  <span>Paste</span>
                </button>
              )}
              <button className="primary go" disabled={!!busy}>
                <Download /> Download
              </button>
            </form>
          </>
        )}
        {(job || yt) && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="panel"
          >
            <div className="flex justify-between items-center">
              <b>{job ? "Your export" : "YouTube preview"}</b>
              <button aria-label="Start over" disabled={!!busy} onClick={reset}>
                <X />
              </button>
            </div>
            {!job && yt && (
              <>
                {yt.thumbnail_url && (
                  <img className="thumb" src={yt.thumbnail_url} alt="" />
                )}
                <h2>{yt.title}</h2>
                <p>{yt.author_name}</p>
                {!locked && (
                  <label className="row my-3">
                    <input
                      type="checkbox"
                      disabled={!!busy}
                      checked={mac}
                      onChange={(e) => {
                        setMac(e.target.checked);
                        warn("");
                        setCompleted("");
                      }}
                    />
                    Use Mac helper
                  </label>
                )}
                {!locked && mac && (
                  <small className="block mb-3">
                    Runs yt-dlp on this Mac. Keep the helper running and allow
                    local network access if prompted.
                  </small>
                )}
                <div className="row">
                  {(["mp3", "mp4"] as const).map((format) => {
                    const file = tracks?.find(
                      (t) => t.youtube === yt.id && t.format === format,
                    );
                    if (file)
                      return (
                        <a
                          key={format}
                          className="primary grow"
                          download
                          href={media(file) + "?download=1"}
                          title="Download from your library"
                        >
                          <Download />
                          Download {format.toUpperCase()}
                        </a>
                      );
                    return (
                      <button
                        key={format}
                        disabled={!!busy}
                        className="primary grow"
                        onClick={() =>
                          !locked && mac
                            ? run("Downloading on this Mac…", async (s) => {
                                await macDownload(
                                  yt.id,
                                  format,
                                  yt.title || yt.id,
                                  s,
                                );
                                setCompleted(
                                  format.toUpperCase() + " download started.",
                                );
                              })
                            : run(
                                "Preparing " + format.toUpperCase() + "…",
                                async (s) =>
                                  poll(
                                    await api<Job>(
                                      "youtube-download/" + yt.id,
                                      { format },
                                      s,
                                    ),
                                    s,
                                  ),
                              )
                        }
                      >
                        <Download />
                        Download {format.toUpperCase()}
                      </button>
                    );
                  })}
                </div>
                {completed && <p role="status">{completed}</p>}
                <small>
                  {tracks?.some(
                    (t) =>
                      t.youtube === yt.id && ["mp3", "mp4"].includes(t.format),
                  )
                    ? "Matching formats download from your library."
                    : "Public videos up to 4 hours and 512 MB."}
                </small>
                <a
                  className="studio mt-4"
                  href={yt.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Play />
                  Watch on YouTube
                </a>
              </>
            )}
            {job && (
              <>
                <div className="details">
                  <div>
                    {job.cover ? (
                      <img
                        alt="Cover"
                        className="art"
                        src={"/api/preview/" + job.id + "?" + rev}
                      />
                    ) : (
                      <span className="art">
                        <Music2 />
                      </span>
                    )}
                    {job.state !== "done" && !busy && (
                      <Upload
                        art
                        onFile={(f) =>
                          run("Preparing artwork…", async (s) => {
                            set(await api("cover/" + job.id, f, s));
                            bump(rev + 1);
                          })
                        }
                      >
                        <ImagePlus />
                        Cover
                      </Upload>
                    )}
                  </div>
                  <div className="grid gap-2">
                    {(["title", "artist", "album"] as const).map((k) => (
                      <input
                        key={k}
                        aria-label={k}
                        placeholder={k[0].toUpperCase() + k.slice(1)}
                        disabled={!!busy || job.state === "done"}
                        value={job[k]}
                        onChange={(e) => set({ ...job, [k]: e.target.value })}
                      />
                    ))}
                    <small>
                      {clock(job.duration)} · {(job.size / 1048576).toFixed(2)}{" "}
                      MB {job.state === "done" ? "export" : "original"}
                    </small>
                  </div>
                </div>
                {job.state === "ready" && job.original && !busy && (
                  <a className="studio mb-4" href={job.original} download>
                    <Download /> Download original
                  </a>
                )}
                {job.state === "done" ? (
                  <div className="row">
                    <a className="primary" href={job.download}>
                      <Download />
                      Download {job.format.toUpperCase()} again
                    </a>
                    <button
                      disabled={saved || !!busy}
                      onClick={() =>
                        locked
                          ? unlock()
                          : run("Saving…", async () => {
                              await save(job.id);
                              done(true);
                            })
                      }
                    >
                      <Library />
                      {saved
                        ? "Saved"
                        : locked
                          ? "Unlock to save"
                          : "Save to library"}
                    </button>
                  </div>
                ) : (
                  <fieldset disabled={!!busy}>
                    {job.height > 0 && job.audio && (
                      <div className="segments">
                        {["Video", "Audio"].map((x, i) => (
                          <button
                            key={x}
                            aria-pressed={i ? !isVideo : isVideo}
                            onClick={() =>
                              set({ ...job, format: i ? "mp3" : "mp4" })
                            }
                          >
                            {x}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="row">
                      <select
                        aria-label="Format"
                        value={job.format}
                        onChange={(e) =>
                          set({ ...job, format: e.target.value })
                        }
                      >
                        {formats
                          .filter(
                            (f) => ["mp4", "webm"].includes(f) === isVideo,
                          )
                          .map((f) => (
                            <option value={f} key={f}>
                              {f.toUpperCase()}
                            </option>
                          ))}
                      </select>
                      {isVideo ? (
                        <select
                          aria-label="Resolution"
                          value={job.height}
                          onChange={(e) =>
                            set({ ...job, height: +e.target.value })
                          }
                        >
                          {[
                            ...new Set([
                              ...heights.filter((h) => h <= maxHeight),
                              maxHeight,
                            ]),
                          ].map((h) => (
                            <option value={h} key={h}>
                              {h}p
                            </option>
                          ))}
                        </select>
                      ) : (
                        job.format !== "flac" && (
                          <select
                            aria-label="Bitrate"
                            value={job.rate}
                            onChange={(e) =>
                              set({ ...job, rate: +e.target.value })
                            }
                          >
                            {[128, 192, 256, 320].map((n) => (
                              <option value={n} key={n}>
                                {n} kbps
                              </option>
                            ))}
                          </select>
                        )
                      )}
                    </div>
                    <small>
                      {["aac", "webm"].includes(job.format)
                        ? "This container omits embedded artwork. "
                        : ""}
                      Conversion cannot improve the original quality.
                    </small>
                    <button
                      className="primary w-full mt-4"
                      disabled={!job.title.trim()}
                      onClick={() =>
                        run("Converting…", async (s) =>
                          poll(await api("convert/" + job.id, job, s), s),
                        )
                      }
                    >
                      <Download /> Download {job.format.toUpperCase()}
                    </button>
                  </fieldset>
                )}
              </>
            )}
          </motion.div>
        )}
        {busy && (
          <div role="status" className="row">
            {busy}
            <button
              onClick={() => {
                abort.current?.abort();
                status("");
                reset();
              }}
            >
              Cancel
            </button>
          </div>
        )}
        {error && (
          <div role="alert">
            {yt && !mac && /YouTube requires sign-in/i.test(error)
              ? "YouTube blocked this download on the server. Unlock your library to use the Mac helper for public videos."
              : error}{" "}
            <button onClick={() => retry.current()}>Retry</button>
          </div>
        )}
      </section>
    </main>
  );
}
