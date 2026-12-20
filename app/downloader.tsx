import { useState, useRef } from "react";
import { motion } from "motion/react";
import {
  Clipboard,
  Link2,
  UploadCloud,
  X,
  Download,
  Library,
  ImagePlus,
  Play,
  Music2,
  ShieldCheck,
} from "lucide-react";
import { api, Upload } from "./common";
import { Job, formats, heights, clock } from "../lib/types";
type Video = {
  id: string;
  url: string;
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
};
function Wave() {
  return (
    <svg className="wave" viewBox="0 0 560 150" aria-hidden>
      <defs>
        <linearGradient id="coral">
          <stop stopColor="#ff6c97" stopOpacity="0" />
          <stop offset=".25" stopColor="#ff3e84" />
          <stop offset=".5" stopColor="#fa1646" />
          <stop offset=".76" stopColor="#ff6334" />
          <stop offset="1" stopColor="#ff8342" stopOpacity="0" />
        </linearGradient>
      </defs>
      {Array.from({ length: 40 }, (_, i) => {
        const t = i / 39;
        return (
          <path
            key={i}
            d={Array.from({ length: 281 }, (_, k) => {
              const x = (k - 140) / 140,
                y =
                  Math.exp(-5 * x * x) *
                  (48 * Math.sin(10 * x + 3 * t - 1.4) +
                    21 * Math.sin(16 * x - 2 * t + 1.3) +
                    15 * (2 * t - 1));
              return (k ? "L" : "M") + k * 2 + " " + (75 - y).toFixed(2);
            }).join("")}
            fill="none"
            stroke="url(#coral)"
            strokeWidth="1.2"
            opacity=".65"
          />
        );
      })}
    </svg>
  );
}
export default function Downloader({
  save,
  locked,
  unlock,
}: {
  save: (id: string) => Promise<void>;
  locked: boolean;
  unlock: () => void;
}) {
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
          video({ ...(await api<Video>("youtube/" + id, {}, s)), id });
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
            <Wave />
            <h1>Download audio and video.</h1>
            <p>Paste a YouTube link or upload your original.</p>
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
            {!busy && (
              <>
                <div className="or">or</div>
                <Upload onFile={source}>
                  <UploadCloud />
                  Upload a file
                </Upload>
              </>
            )}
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
                <div className="row">
                  {(["mp3", "mp4"] as const).map((format) => (
                    <button
                      key={format}
                      disabled={!!busy}
                      className="primary grow"
                      onClick={() =>
                        run(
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
                  ))}
                </div>
                <small>
                  Public videos up to 4 hours and 512 MB. Only download media
                  you have permission to save.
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
                {!busy && (
                  <Upload onFile={source}>
                    <UploadCloud />
                    Upload authorized file
                  </Upload>
                )}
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
            {error} <button onClick={() => retry.current()}>Retry</button>
          </div>
        )}
      </section>
      <footer>
        <ShieldCheck />
        Only save media you own or have permission to use.
      </footer>
    </main>
  );
}
