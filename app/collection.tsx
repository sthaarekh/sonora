import { useState } from "react";
import Link from "next/link";
import {
  Home,
  Search,
  Clock,
  History,
  Music,
  Disc3,
  User,
  Heart,
  ListMusic,
  Film,
  Download,
  Settings,
  PanelLeft,
  Plus,
  MoreHorizontal,
  Play,
  X,
} from "lucide-react";
import { Library, Track, clock } from "../lib/types";
import { Art, api, Upload, media } from "./common";
import Player from "./player";
import Discover from "./discover";
const sections = [
  "Home",
  "YouTube",
  "Recently Added",
  "Recently Played",
  "Songs",
  "Albums",
  "Artists",
  "Favorites",
  "Playlists",
  "Videos",
  "Downloads",
  "Settings",
];
const icons = [
  Home,
  Search,
  Clock,
  History,
  Music,
  Disc3,
  User,
  Heart,
  ListMusic,
  Film,
  Download,
  Settings,
];
export default function Collection({
  data,
  change,
  visible,
  lock,
}: {
  data: Library;
  change: (p: string, b?: unknown) => Promise<void>;
  visible: boolean;
  lock: () => void;
}) {
  const { tracks, lists } = data;
  const [page, go] = useState("Home"),
    [mini, collapse] = useState(false),
    [query, search] = useState(""),
    [sort, order] = useState("Newest"),
    [group, select] = useState(""),
    [list, pick] = useState(-1),
    [target, edit] = useState(""),
    [version, refresh] = useState(0);
  const [queue, setQueue] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.queue || "[]");
    } catch {
      return [];
    }
  });
  const [current, start] = useState(() => localStorage.current || "");
  const [auto, play] = useState(false);
  const [listening, listen] = useState<Track>();
  const t = tracks.find((x) => x.id === target),
    song = listening || tracks.find((x) => x.id === current);
  const set = (ids: string[]) => {
    setQueue(ids);
    localStorage.setItem("queue", JSON.stringify(ids));
  };
  function choose(id: string) {
    listen(undefined);
    start(id);
    play(true);
    localStorage.setItem("current", id);
  }
  function navigate(p: string) {
    go(p);
    pick(-1);
    select("");
    search("");
    order("Newest");
  }
  async function update(path: string, body?: unknown) {
    try {
      await change(path, body);
      return true;
    } catch (e) {
      alert((e as Error).message);
      return false;
    }
  }
  const key = page === "Albums" ? "album" : "artist";
  const groupName = (x: Track) => x[key] || "Unknown " + key;
  const grouped = ["Albums", "Artists"].includes(page);
  const playlist = lists[list];
  let rows = (
    playlist
      ? playlist.ids
          .map((id) => tracks.find((x) => x.id === id))
          .filter((x): x is Track => !!x)
      : tracks
  ).filter((x) =>
    [x.title, x.artist, x.album]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  if (group) rows = rows.filter((x) => groupName(x) === group);
  if (page === "Favorites") rows = rows.filter((x) => x.favorite);
  if (page === "Recently Played")
    rows = rows.filter((x) => x.played).sort((a, b) => b.played! - a.played!);
  if (page === "Videos")
    rows = rows.filter((x) => ["mp4", "webm"].includes(x.format));
  if (page === "Songs")
    rows = rows.filter((x) => !["mp4", "webm"].includes(x.format));
  if (sort === "Title") rows.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "Artist") rows.sort((a, b) => a.artist.localeCompare(b.artist));
  function addList(id?: string) {
    const name = prompt("Playlist name")?.trim();
    if (name) void update("lists", [...lists, { name, ids: id ? [id] : [] }]);
  }
  function enqueue(next: boolean) {
    const ids = queue.filter((x) => x !== target);
    ids.splice(next ? ids.indexOf(current) + 1 : ids.length, 0, target);
    set(ids);
    if (!song) {
      start(target);
      play(false);
    }
    edit("");
  }
  function begin(id: string) {
    set(rows.map((x) => x.id));
    choose(id);
  }
  return (
    <>
      <div hidden={!visible}>
        <div className={"collection " + (mini ? "compact" : "")}>
          <aside>
            <button
              aria-label="Collapse sidebar"
              onClick={() => collapse(!mini)}
            >
              <PanelLeft />
            </button>
            {sections.map((s, i) => {
              const Icon = icons[i];
              return (
                <button
                  title={s}
                  key={s}
                  aria-current={page === s ? "page" : undefined}
                  onClick={() => navigate(s)}
                >
                  <Icon />
                  <span>{s}</span>
                </button>
              );
            })}
          </aside>
          <main className="shelf">
            <div className="flex justify-between items-center gap-2">
              <h1>{group || playlist?.name || page}</h1>
              {page !== "YouTube" && (
                <Link href="/" className="primary">
                  <Plus />
                  Import
                </Link>
              )}
            </div>
            {page === "YouTube" ? (
              <Discover
                data={data}
                change={change}
                current={listening}
                onPlay={(track) => {
                  if (!track.temporary) {
                    set([track.id]);
                    choose(track.id);
                    return;
                  }
                  listen(track);
                  play(true);
                }}
              />
            ) : page === "Settings" ? (
              <section className="panel mt-8">
                <h2>Storage</h2>
                <p>
                  {tracks.length} items ·{" "}
                  {(tracks.reduce((n, x) => n + x.size, 0) / 1048576).toFixed(
                    1,
                  )}{" "}
                  MB of exports. Remove files from the track menu.
                </p>
                <h2>Install Sonora</h2>
                <p>
                  On iPhone, open Safari’s Share menu and choose Add to Home
                  Screen. On Android, open Chrome’s menu and choose Install app
                  or Add to Home screen.
                </p>
                <p>Background playback depends on your device and browser.</p>
                <button
                  className="primary"
                  onClick={async () => {
                    await api("logout", {});
                    localStorage.removeItem("queue");
                    localStorage.removeItem("current");
                    lock();
                  }}
                >
                  Log out
                </button>
              </section>
            ) : (
              <>
                {page === "Playlists" && !playlist ? (
                  <>
                    <button className="mt-5" onClick={() => addList()}>
                      <Plus />
                      New playlist
                    </button>
                    {lists.map((l, i) => (
                      <button className="track" key={i} onClick={() => pick(i)}>
                        <ListMusic />
                        {l.name} · {l.ids.length}
                      </button>
                    ))}
                  </>
                ) : (
                  <>
                    <div className="tools">
                      <Search />
                      <input
                        type="search"
                        aria-label="Search library"
                        placeholder="Search your library"
                        value={query}
                        onChange={(e) => search(e.target.value)}
                      />
                      <select
                        aria-label="Sort"
                        value={sort}
                        onChange={(e) => order(e.target.value)}
                      >
                        <option>
                          {playlist || page === "Recently Played"
                            ? "Default"
                            : "Newest"}
                        </option>
                        <option>Title</option>
                        <option>Artist</option>
                      </select>
                    </div>
                    {playlist && (
                      <div className="row">
                        <button
                          onClick={() => {
                            const name = prompt(
                              "Rename playlist",
                              playlist.name,
                            );
                            if (name)
                              void update(
                                "lists",
                                lists.map((l, i) =>
                                  list === i ? { ...l, name } : l,
                                ),
                              );
                          }}
                        >
                          Rename
                        </button>
                        <button
                          onClick={async () => {
                            if (
                              confirm("Delete playlist?") &&
                              (await update(
                                "lists",
                                lists.filter((_, i) => i !== list),
                              ))
                            )
                              pick(-1);
                          }}
                        >
                          Delete playlist
                        </button>
                      </div>
                    )}
                    {!rows.length && (
                      <div className="empty">
                        <Music />
                        <h2>
                          {tracks.length
                            ? "Nothing here yet"
                            : "Your library is empty"}
                        </h2>
                        <p>
                          {tracks.length
                            ? "Try another search or collection."
                            : "Import an original, convert it and choose Save to library."}
                        </p>
                      </div>
                    )}
                    {grouped && !group ? (
                      <div className="covers">
                        {[...new Set(rows.map(groupName))].map((name) => (
                          <button key={name} onClick={() => select(name)}>
                            <Art t={rows.find((x) => groupName(x) === name)!} />
                            {name}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <>
                        {page === "Home" && rows.length > 0 && (
                          <>
                            <h2>Recently added</h2>
                            <div className="covers">
                              {rows.slice(0, 4).map((x) => (
                                <button key={x.id} onClick={() => begin(x.id)}>
                                  <Art t={x} />
                                  {x.title}
                                </button>
                              ))}
                            </div>
                            <h2>All media</h2>
                          </>
                        )}
                        {rows.map((x) => (
                          <div key={x.id} className="track">
                            <button
                              className="identity"
                              onClick={() => begin(x.id)}
                            >
                              <Art t={x} />
                              <span>
                                <b>{x.title}</b>
                                <small>
                                  {x.artist || "Unknown artist"} ·{" "}
                                  {x.album || x.format.toUpperCase()}
                                </small>
                              </span>
                            </button>
                            <small>{clock(x.duration)}</small>
                            {page === "Downloads" ? (
                              <a
                                aria-label="Download"
                                href={media(x) + "?download"}
                              >
                                <Download />
                              </a>
                            ) : (
                              <button
                                aria-label="Favorite"
                                aria-pressed={!!x.favorite}
                                onClick={() => update("favorite/" + x.id)}
                              >
                                <Heart
                                  fill={x.favorite ? "var(--red)" : "none"}
                                />
                              </button>
                            )}
                            <button
                              aria-label="Track options"
                              onClick={() => edit(x.id)}
                            >
                              <MoreHorizontal />
                            </button>
                          </div>
                        ))}
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </main>
        </div>
        {t && (
          <dialog
            ref={(d) => {
              if (d && !d.open) d.showModal();
            }}
            onCancel={() => edit("")}
            className="panel editor"
          >
            <button
              className="float-right"
              aria-label="Close"
              onClick={() => edit("")}
            >
              <X />
            </button>
            <h2>Track options</h2>
            <div className="row">
              <button onClick={() => enqueue(true)}>
                <Play />
                Play next
              </button>
              <button onClick={() => enqueue(false)}>
                <Plus />
                Queue
              </button>
              <a href={media(t) + "?download"}>
                <Download />
              </a>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await update(
                    "edit/" + target,
                    Object.fromEntries(new FormData(e.currentTarget)),
                  )
                )
                  edit("");
              }}
            >
              {(["title", "artist", "album"] as const).map((k) => (
                <input
                  key={k}
                  name={k}
                  aria-label={k}
                  required={k === "title"}
                  defaultValue={t[k]}
                  placeholder={k}
                />
              ))}
              <div className="row">
                <Upload
                  art
                  onFile={async (f) => {
                    if (await update("art/" + target, f)) refresh(version + 1);
                  }}
                >
                  Replace cover
                </Upload>
                <button className="primary">Save details</button>
              </div>
            </form>
            <button onClick={() => addList(target)}>
              <Plus />
              New playlist
            </button>
            {lists.map((l, i) => (
              <button
                key={i}
                onClick={() =>
                  update(
                    "lists",
                    lists.map((item) =>
                      l === item
                        ? {
                            ...l,
                            ids: l.ids.includes(target)
                              ? l.ids.filter((x) => x !== target)
                              : [...l.ids, target],
                          }
                        : item,
                    ),
                  )
                }
              >
                {l.ids.includes(target) ? "Remove from " : "Add to "}
                {l.name}
              </button>
            ))}
            <button
              className="danger"
              onClick={async () => {
                if (
                  confirm("Permanently delete " + t.title + "?") &&
                  (await update("delete/" + target))
                ) {
                  set(queue.filter((x) => x !== target));
                  edit("");
                }
              }}
            >
              Delete media
            </button>
          </dialog>
        )}
      </div>
      {song && (
        <Player
          {...{
            song,
            tracks: listening ? [listening] : tracks,
            queue: listening ? [listening.id] : queue,
            set,
            choose,
            auto,
            update,
          }}
        />
      )}
    </>
  );
}
