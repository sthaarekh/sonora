import { previewUrl, cachedUrl, releasePreload } from "./progressive";
import { useEffect, useState, useRef, useCallback } from "react";
import { motion } from "motion/react";
import {
  Airplay,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Heart,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  PictureInPicture,
  X,
} from "lucide-react";
import { Art, media } from "./common";
import { Track, clock } from "../lib/types";
export default function Player({
  song: t,
  title,
  preload,
  remove,
  error: queueError,
  queue,
  set,
  choose,
  auto,
  update,
}: {
  song: Track;
  title: (id: string) => string;
  preload: (id?: string) => void;
  remove: (id?: string) => void;
  error: string;
  queue: string[];
  set: (ids: string[]) => void;
  choose: (id: string, ended?: boolean) => void;
  auto: boolean;
  update: (path: string) => Promise<boolean>;
}) {
  const audio = useRef<HTMLAudioElement>(null),
    film = useRef<HTMLVideoElement>(null);
  const [playing, mark] = useState(false),
    [full, expand] = useState(false),
    [panel, show] = useState(false),
    [shuffle, mix] = useState(false),
    [repeat, loop] = useState(0),
    [time, tick] = useState(0),
    [speed, rate] = useState(1),
    [volume, level] = useState(1),
    [videoId, watch] = useState(""),
    [sleep, timer] = useState(0),
    [error, warn] = useState("");
  const isFilm = ["mp4", "webm"].includes(t.format),
    video = isFilm && (!t.listen || videoId === t.id);
  const active = useCallback(
    () => (video ? film.current : audio.current),
    [video],
  );
  const audioId = t.streamId || t.id;
  const src =
    (!video && cachedUrl(audioId)) ||
    previewUrl(t.streamId) ||
    media(t, isFilm && !video ? "listen" : "out");
  useEffect(() => () => releasePreload(audioId, src), [audioId, src]);
  const resume = "position:" + t.id;
  const last = useRef("");
  const play = useCallback(() => {
    active()
      ?.play()
      .catch((e) => {
        if (e.name !== "AbortError")
          warn(
            "Playback unavailable. Try pressing play or check your session.",
          );
      });
  }, [active]);
  const toggle = () => (active()?.paused ? play() : active()?.pause());
  const seek = useCallback(
    (value: number) => {
      const el = active();
      if (el) el.currentTime = Math.max(0, Math.min(value, t.duration));
    },
    [active, t.duration],
  );
  const step = useCallback(
    (dir: number, ended = false) => {
      const ids = queue,
        i = ids.indexOf(t.id);
      if (!ids.length) return;
      if (ended && repeat === 2) {
        seek(0);
        play();
        return;
      }
      if (ended && !shuffle && !repeat && i === ids.length - 1) return;
      const next =
        ids[
          (i +
            (shuffle && ids.length > 1
              ? 1 + Math.floor(Math.random() * (ids.length - 1))
              : dir) +
            ids.length) %
            ids.length
        ];
      if (next === t.id) {
        seek(0);
        play();
      } else choose(next, ended);
    },
    [queue, t.id, repeat, shuffle, choose, play, seek],
  );
  useEffect(() => {
    const el = active();
    if (!el) return;
    warn("");
    mark(false);
    tick(0);
    if (video) expand(true);
    if (auto) play();
  }, [src, auto, active, play, video]);
  useEffect(() => {
    const el = active();
    if (el) {
      el.volume = volume;
      el.playbackRate = speed;
    }
  }, [active, volume, speed, src]);
  useEffect(() => {
    if (!sleep) return;
    const timeout = setTimeout(
      () => {
        active()?.pause();
        timer(0);
      },
      Math.max(0, sleep - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [sleep, active]);
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata = new MediaMetadata({
      title: t.title,
      album: t.album,
      artist: t.artist,
      artwork: t.cover
        ? [{ src: media(t, "jpg"), type: "image/jpeg" }]
        : [{ src: "/icon.png", sizes: "512x512" }],
    });
    const actions: Partial<
      Record<MediaSessionAction, MediaSessionActionHandler>
    > = {
      play,
      pause: () => active()?.pause(),
      nexttrack: () => step(1),
      previoustrack: () => step(-1),
      seekto: (e) => seek(e.seekTime || 0),
      seekforward: (e) =>
        seek((active()?.currentTime || 0) + (e.seekOffset || 10)),
      seekbackward: (e) =>
        seek((active()?.currentTime || 0) - (e.seekOffset || 10)),
    };
    for (const [key, handler] of Object.entries(actions))
      try {
        session.setActionHandler(key as MediaSessionAction, handler);
      } catch {}
    return () => {
      session.metadata = null;
      for (const key of Object.keys(actions))
        try {
          session.setActionHandler(key as MediaSessionAction, null);
        } catch {}
    };
  }, [t, active, step, seek, play]);
  function minimize() {
    if (video) {
      active()?.pause();
      if (t.listen) watch("");
    }
    expand(false);
    show(false);
  }
  const warmed = useRef("");
  const props = {
    src,
    onError: () =>
      warn(
        t.temporary
          ? "Audio unavailable. Select the result again to reload it."
          : "Playback unavailable.",
      ),
    onLoadedMetadata: () => {
      const pos = Number(localStorage.getItem(resume));
      if (pos < t.duration - 1) seek(pos);
    },
    onPlaying: () => {
      mark(true);
      warn("");
      if (!t.temporary && last.current !== t.id) {
        last.current = t.id;
        void update("played/" + t.id);
      }
    },
    onPause: () => mark(false),
    onEnded: () => {
      localStorage.removeItem(resume);
      step(1, true);
    },
    onTimeUpdate: () => {
      const el = active();
      if (!el) return;
      const n = el.currentTime;
      tick(n);
      const nextId = queue[queue.indexOf(t.id) + 1];
      if (
        playing &&
        !shuffle &&
        repeat !== 2 &&
        nextId &&
        t.duration - n < 45 &&
        warmed.current !== t.id + nextId
      ) {
        warmed.current = t.id + nextId;
        preload(nextId);
      }
      localStorage.setItem(resume, String(n));
      if (n <= t.duration && t.duration > 0)
        navigator.mediaSession?.setPositionState?.({
          duration: t.duration,
          position: n,
          playbackRate: el.playbackRate,
        });
    },
  };
  return (
    <motion.section
      layout
      className={"player " + (full ? "full" : "mini")}
      transition={{ type: "spring", stiffness: 320, damping: 34 }}
      aria-label="Now playing"
      onKeyDown={(e) => {
        if (e.key === "Escape") minimize();
      }}
    >
      {full && (
        <>
          <div
            className="ambient"
            style={{
              backgroundImage: t.cover
                ? "url(" + media(t, "jpg") + ")"
                : "none",
            }}
          />
          <button aria-label="Minimize" className="down" onClick={minimize}>
            <ChevronDown />
          </button>
        </>
      )}
      <div className="deck">
        {video ? (
          <video ref={film} {...props} controls playsInline />
        ) : (
          <audio ref={audio} {...props} />
        )}
        {full && !video && (
          <motion.div
            className="sleeve"
            animate={{ scale: playing ? 1 : 0.92 }}
            drag
            dragConstraints={{ top: 0, left: 0, right: 0, bottom: 0 }}
            dragElastic={0.25}
            onDragEnd={(_, info) => {
              if (info.offset.y > 85) minimize();
              else if (Math.abs(info.offset.x) > 70)
                step(info.offset.x < 0 ? 1 : -1);
            }}
          >
            <Art t={t} />
          </motion.div>
        )}
        <div className="caption">
          <button
            className="identity"
            onClick={() => (full ? minimize() : expand(true))}
          >
            {!full && <Art t={t} />}
            <span>
              <b>{t.title}</b>
              <small>{queueError || t.artist || "Unknown artist"}</small>
            </span>
          </button>
          {full && !t.temporary && (
            <button
              aria-label="Favorite"
              onClick={() => update("favorite/" + t.id)}
            >
              <Heart fill={t.favorite ? "var(--red)" : "none"} />
            </button>
          )}
        </div>
        {error && <small role="alert">{error}</small>}
        {full && (
          <>
            <input
              className="seek"
              aria-label="Seek"
              type="range"
              min={0}
              max={t.duration}
              value={time}
              step=".1"
              onChange={(e) => seek(+e.target.value)}
            />
            <div className="times">
              <small>{clock(time)}</small>
              <small>−{clock(Math.max(0, t.duration - time))}</small>
            </div>
          </>
        )}
        <div className="controls">
          {full && (
            <button
              aria-label="Shuffle"
              className={shuffle ? "danger" : ""}
              onClick={() => mix(!shuffle)}
            >
              <Shuffle />
            </button>
          )}
          <button aria-label="Previous" onClick={() => step(-1)}>
            <SkipBack fill="currentColor" />
          </button>
          <button aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
            {playing ? (
              <Pause fill="currentColor" />
            ) : (
              <Play fill="currentColor" />
            )}
          </button>
          <button aria-label="Next" onClick={() => step(1)}>
            <SkipForward fill="currentColor" />
          </button>
          {full && (
            <button
              aria-label="Repeat"
              className={repeat ? "danger" : ""}
              onClick={() => loop((repeat + 1) % 3)}
            >
              {repeat === 2 ? <Repeat1 /> : <Repeat />}
            </button>
          )}
        </div>
        {full && (
          <>
            <div className="flex items-center gap-3">
              <Volume2 />
              <input
                className="seek"
                aria-label="Volume"
                type="range"
                step=".01"
                max={1}
                value={volume}
                onChange={(e) => level(+e.target.value)}
              />
            </div>
            <div className="row">
              <select
                aria-label="Speed"
                value={speed}
                onChange={(e) => rate(+e.target.value)}
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((x) => (
                  <option value={x} key={x}>
                    {x}×
                  </option>
                ))}
              </select>
              <select
                aria-label="Sleep timer"
                value={sleep ? "set" : "0"}
                onChange={(e) =>
                  timer(
                    +e.target.value
                      ? Date.now() + 60000 * Number(e.target.value)
                      : 0,
                  )
                }
              >
                <option value="0">{sleep ? "Cancel" : "Sleep"}</option>
                {sleep > 0 && (
                  <option value="set" disabled>
                    {new Date(sleep).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </option>
                )}
                {[10, 20, 30, 60].map((x) => (
                  <option value={x} key={x}>
                    {x} min
                  </option>
                ))}
              </select>
              {t.listen && (
                <button onClick={() => watch(video ? "" : t.id)}>
                  {video ? "Audio" : "Video"}
                </button>
              )}
              {"webkitShowPlaybackTargetPicker" in
                HTMLMediaElement.prototype && (
                <button
                  aria-label="AirPlay"
                  onClick={() =>
                    (
                      active() as HTMLMediaElement & {
                        webkitShowPlaybackTargetPicker: () => void;
                      }
                    ).webkitShowPlaybackTargetPicker()
                  }
                >
                  <Airplay />
                </button>
              )}
              {video && document.pictureInPictureEnabled && (
                <button
                  aria-label="Picture in picture"
                  onClick={() => film.current?.requestPictureInPicture()}
                >
                  <PictureInPicture />
                </button>
              )}
              <button aria-label="Queue" onClick={() => show(!panel)}>
                <ListMusic />
              </button>
            </div>
          </>
        )}
      </div>
      {full && panel && (
        <section className="queue panel">
          <div className="queue-header">
            <h2>Queue</h2>
            <button
              className="danger"
              disabled={!queue.some((id) => id !== t.id)}
              onClick={() => {
                remove();
                mix(false);
                loop(0);
              }}
            >
              Clear Queue
            </button>
            <button aria-label="Close queue" onClick={() => show(false)}>
              <X />
            </button>
          </div>
          {queue.map((id, i) => (
            <div className="track" key={id}>
              <button
                className={"identity " + (id === t.id ? "danger" : "")}
                aria-current={id === t.id ? "true" : undefined}
                onClick={() => choose(id)}
              >
                <span>
                  {id === t.id && <small>Now playing</small>}
                  <b>{title(id)}</b>
                </span>
              </button>
              {id !== t.id && (
                <>
                  {[-1, 1].map((d) => (
                    <button
                      key={d}
                      aria-label={d < 0 ? "Move up" : "Move down"}
                      disabled={!queue[i + d] || queue[i + d] === t.id}
                      onClick={() => {
                        const ids = [...queue];
                        ids.splice(i, 1);
                        ids.splice(i + d, 0, id);
                        set(ids);
                      }}
                    >
                      {d < 0 ? <ArrowUp /> : <ArrowDown />}
                    </button>
                  ))}
                  <button
                    title="Remove from queue"
                    aria-label={"Remove " + title(id) + " from queue"}
                    onClick={() => remove(id)}
                  >
                    <X />
                  </button>
                </>
              )}
            </div>
          ))}
          {!queue.some((id) => id !== t.id) && (
            <p className="text-center">No other songs in the queue.</p>
          )}
        </section>
      )}
    </motion.section>
  );
}
