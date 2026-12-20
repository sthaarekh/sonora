import { z } from "zod";
import { db, get, read, remove, write } from "./store";
import { blank, Library, Job } from "./types";
import { fail, token } from "./auth";
import { square } from "./media";
import { Readable } from "node:stream";
const field = z.string().trim().max(180);
export const tags = z.object({
  title: field.min(1),
  artist: field,
  album: field,
});
export const library = async () =>
  (await get<Library>("library")) || structuredClone(blank);
export async function mutate(r: Request, action: string, id: string) {
  const data = await library(),
    track = data.tracks.find((t) => t.id === id);
  const old = data.version++;
  const files = ["jpg", "listen", "out"];
  let pending: string | undefined;
  try {
    if (action === "save" || action === "playlist-track") {
      const opts = z
        .object({
          playlist: z
            .object({
              index: z.number().int().nonnegative().optional(),
              name: field.min(1),
            })
            .optional(),
        })
        .parse(await r.json());
      let list;
      if (opts.playlist) {
        const { index, name } = opts.playlist;
        if (index !== undefined) {
          list = data.lists[index];
          if (!list || list.name !== name)
            fail("Playlist changed. Refresh and retry.", 409);
        } else {
          if (data.lists.length >= 200) fail("Playlist limit reached.");
          if (
            data.lists.some((x) => x.name.toLowerCase() === name.toLowerCase())
          )
            fail("A playlist already has this name.");
          list = { name, ids: [] as string[] };
          data.lists.push(list);
        }
        if (list.ids.length >= 5000) fail("This playlist is full.");
      }
      let saved = track;
      if (action === "save") {
        const job = await get<Job>("job:" + id);
        if (!job || job.state !== "done") fail("Export expired. Try again.");
        saved = data.tracks.find(
          (t) =>
            t.hash === job.hash ||
            (job.temporary && t.youtube === job.youtube && t.format === "mp3"),
        );
        if (saved && !job.temporary && !list)
          fail("This original is already in your library.");
        if (!saved) {
          if (
            data.tracks.reduce((sum, t) => sum + t.size, job.size) >
            Number(process.env.QUOTA_MB || 10240) * 1048576
          )
            fail("Library storage full.");
          pending = token();
          const copy = {
            ...job,
            id: pending,
            temporary: false,
            added: Date.now(),
          };
          for (const file of files)
            if (
              file === "out" ||
              (file === "jpg" && copy.cover) ||
              (file === "listen" && copy.listen)
            )
              await write(copy.id + file, await read(id + file));
          data.tracks.unshift(copy);
          saved = copy;
        }
      }
      if (!saved) fail("Track unavailable.", 404);
      if (list && !list.ids.includes(saved.id)) list.ids.push(saved.id);
    } else if (action === "lists") {
      data.lists = z
        .array(
          z.object({
            name: field.min(1),
            ids: z.array(z.string().regex(/^[a-f0-9]{48}$/)).max(5000),
          }),
        )
        .max(200)
        .parse(await r.json());
    } else {
      if (!track) fail("Track unavailable", 404);
      switch (action) {
        case "edit":
          Object.assign(track, tags.parse(await r.json()));
          break;
        case "played":
          track.played = Date.now();
          break;
        case "favorite":
          track.favorite = !track.favorite;
          break;
        case "art":
          await write(
            id + "jpg",
            Readable.from(await square(Buffer.from(await r.arrayBuffer()))),
          );
          track.cover = true;
          break;
        case "delete":
          data.tracks = data.tracks.filter((t) => t !== track);
          data.lists.forEach((l) => (l.ids = l.ids.filter((x) => x !== id)));
          break;
        default:
          fail("Unknown action");
      }
    }
    if (!old) await db.entry.create({ data: { key: "library", value: data } });
    else if (
      !(
        await db.entry.updateMany({
          where: { key: "library", value: { path: ["version"], equals: old } },
          data: { value: data },
        })
      ).count
    )
      fail("Library changed. Refresh and retry.", 409);
  } catch (error) {
    if (pending)
      await Promise.allSettled(files.map((file) => remove(pending + file)));
    throw error;
  }
  if (action === "delete") await Promise.all(files.map((f) => remove(id + f)));
  return data;
}
