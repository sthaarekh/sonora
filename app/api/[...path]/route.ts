import { searchYoutube } from "../../../lib/search";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { preparePlayer, enqueue, cleanup } from "../../../lib/cloud";
export const maxDuration = 300;
import { NextRequest, NextResponse } from "next/server";
import { Readable } from "node:stream";
import { get, put, write, db } from "../../../lib/store";
import { formats, heights, Job, Track } from "../../../lib/types";
import {
  fail,
  limit,
  login,
  owner,
  token,
  exportLink,
  verifyLink,
} from "../../../lib/auth";
import { stream } from "../../../lib/stream";
import { library, mutate, tags } from "../../../lib/library";
import { square } from "../../../lib/media";
import { z } from "zod";
const json = (value: unknown) =>
  NextResponse.json(value, {
    headers: { "Cache-Control": "private,no-store" },
  });
async function handler(
  r: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    const [action, id, part] = (await params).path;
    const post = r.method === "POST",
      length = Number(r.headers.get("content-length"));
    if (
      action === "cleanup" &&
      process.env.CRON_SECRET &&
      r.headers.get("authorization") === "Bearer " + process.env.CRON_SECRET
    ) {
      await cleanup();
      return json({ ok: true });
    }
    if (post) {
      if (
        r.headers.get("origin") !== (process.env.APP_ORIGIN || r.nextUrl.origin)
      )
        fail("Invalid origin", 403);
      if (
        !r.headers.has("content-length") ||
        length >
          (action === "upload"
            ? 536870912
            : ["cover", "art"].includes(action)
              ? 10485760
              : 1048576)
      )
        fail("File too large or missing length.", 413);
      if (["login", "logout"].includes(action))
        return await login(r, action === "logout");
      if (action === "mac-ticket") {
        if (!(await owner(r))) fail("Unlock your library.", 401);
        await limit("mac-ticket", 12);
        const job = z
          .object({
            id: z.string().regex(/^[\w-]{11}$/),
            format: z.enum(["mp3", "mp4"]),
          })
          .parse(await r.json());
        const ticket = token();
        await put("mac:" + ticket, job, 60);
        return json({ ticket });
      }
      if (action === "mac-claim") {
        const { ticket } = z
          .object({ ticket: z.string().regex(/^[a-f0-9]{48}$/) })
          .parse(await r.json());
        const key = "mac:" + ticket;
        const claim = await get<{ id: string; format: string }>(key);
        if (!claim) fail("Invalid or expired ticket.", 403);
        const used = await db.entry.deleteMany({
          where: { key, expires: { gt: new Date() } },
        });
        if (!used.count) fail("Invalid or expired ticket.", 403);
        return json(claim);
      }
      if (action === "warm-player") {
        if (!(await owner(r))) fail("Unlock your library.", 401);
        if (process.env.VERCEL) {
          await limit("warm-player", 4);
          return json({ ready: !!(await preparePlayer().catch(() => false)) });
        }
        return json({});
      }
      if (action === "search-youtube" || action === "listen-youtube") {
        if (!(await owner(r))) fail("Unlock your library.", 401);
        if (action === "listen-youtube") {
          const video = z
            .string()
            .regex(/^[\w-]{11}$/)
            .parse(id);
          const cached = await db.entry.findFirst({
            where: {
              key: { startsWith: "job:" },
              expires: { gt: new Date(Date.now() + 300000) },
              AND: [
                { value: { path: ["youtube"], equals: video } },
                { value: { path: ["temporary"], equals: true } },
                { value: { path: ["state"], equals: "done" } },
              ],
            },
            orderBy: { expires: "desc" },
          });
          if (cached)
            return json({
              ...(cached.value as unknown as Job),
              availableUntil: cached.expires!.getTime(),
            });
        }
        if (action === "search-youtube") {
          await limit("search", 30);
          const q = z
            .string()
            .trim()
            .min(1)
            .max(160)
            .parse((await r.json()).query);
          try {
            return json(await searchYoutube(q));
          } catch {
            fail("YouTube search is unavailable. Try again shortly.", 502);
          }
        }
      }
      if (action === "youtube") {
        await limit("youtube", 40);
        const key = z
            .string()
            .regex(/^[\w-]{11}$/)
            .parse(id),
          url = "https://www.youtube.com/watch?v=" + key;
        const res = await fetch(
          "https://www.youtube.com/oembed?format=json&url=" +
            encodeURIComponent(url),
          { signal: AbortSignal.timeout(9000) },
        ).catch(() => null);
        return json({ url, ...(res?.ok ? await res.json() : {}) });
      }
      if (action === "upload-ticket") {
        if (!process.env.BLOB_READ_WRITE_TOKEN) return json(null);
        await limit("tickets", 10);
        const key = token();
        await put("ticket:" + key, {}, 3600);
        return json({
          key,
          credential: await generateClientTokenFromReadWriteToken({
            pathname: key + "src",
            maximumSizeInBytes: 536870912,
            ttlDays: 1,
            validUntil: Date.now() + 3600000,
            addRandomSuffix: false,
            allowOverwrite: false,
          }),
        });
      }
      if (
        [
          "upload",
          "direct",
          "youtube-download",
          "listen-youtube",
          "uploaded",
        ].includes(action)
      ) {
        await limit("upload", 16);
        if (
          (await db.entry.count({
            where: { key: { startsWith: "job:" }, expires: { gt: new Date() } },
          })) >= 60
        )
          fail("Conversion storage busy. Try again later.", 429);
        let body: ReadableStream | null = r.body;
        if (action === "direct") {
          const url = new URL((await r.json()).url);
          if (
            url.protocol !== "https:" ||
            url.port ||
            url.username ||
            url.password ||
            !(process.env.DIRECT_HOSTS || "")
              .split(",")
              .includes(url.hostname) ||
            /(^|\.)(youtube\.com|youtu\.be|googlevideo\.com|youtube-nocookie\.com)$/.test(
              url.hostname,
            )
          )
            fail(
              "This host is unavailable. Upload your authorized original instead.",
            );
          const res = await fetch(url, {
            redirect: "error",
            signal: AbortSignal.timeout(120000),
          });
          if (!res.ok) fail("Cannot retrieve this file.");
          body = res.body;
        }
        if (!body) fail("Choose a file.");
        const key =
          action === "uploaded"
            ? z
                .string()
                .regex(/^[a-f0-9]{48}$/)
                .parse(id)
            : token();
        const job: Job = {
          id: key,
          sourceExt:
            r.nextUrl.searchParams
              .get("name")
              ?.toLowerCase()
              .match(
                /\.(mp4|m4v|mov|mkv|webm|wav|flac|mp3|aac|ogg|oga|opus|aiff|m4a)$/,
              )?.[1] || "bin",
          title: (r.nextUrl.searchParams.get("name") || "Untitled")
            .replace(/\.[^.]+$/, "")
            .slice(0, 180),
          artist: "",
          album: "",
          genre: "",
          track: "",
          date: "",
          height: 0,
          duration: 0,
          progress: 0,
          size: 0,
          hash: "",
          state: "inspect",
          format: "mp3",
          rate: 192,
          audio: false,
          cover: false,
          added: 0,
        };
        let sourceVideo: Track | undefined;
        let guest: string | undefined;
        if (action === "uploaded") {
          const ticket = await db.entry.deleteMany({
            where: { key: "ticket:" + key, expires: { gt: new Date() } },
          });
          if (!ticket.count) fail("Upload expired. Choose your file again.");
        } else if (
          action === "youtube-download" ||
          action === "listen-youtube"
        ) {
          job.temporary = action === "listen-youtube";
          job.youtube = z
            .string()
            .regex(/^[\w-]{11}$/)
            .parse(id);
          job.format = job.temporary
            ? "mp3"
            : z.enum(["mp3", "mp4"]).parse((await r.json()).format);
          job.title = "YouTube " + id;
          if (!job.temporary) {
            const unlocked = await owner(r);
            const cookie = r.cookies.get("sonora-exports")?.value;
            if (!unlocked)
              guest =
                cookie && /^[a-f0-9]{48}$/.test(cookie) ? cookie : token();
            // Keep export IDs private to this browser or the unlocked library.
            const prefix = "recent:" + (guest || "owner") + ":" + id + ":";
            async function recent(format: string) {
              const ref = await get<{ id: string }>(prefix + format);
              if (!ref) return;
              const file = await get<Job>("job:" + ref.id);
              if (
                file?.state === "done" &&
                !file.temporary &&
                file.youtube === id &&
                file.format === format
              )
                return file;
            }
            const file = await recent(job.format);
            if (file) return json({ ...file, download: exportLink(file.id) });
            if (process.env.VERCEL && job.format === "mp3") {
              sourceVideo = await recent("mp4");
              if (!sourceVideo && unlocked)
                sourceVideo = (await library()).tracks.find(
                  (t) => t.youtube === id && t.format === "mp4" && t.audio,
                );
            }
            await put(prefix + job.format, { id: key }, 3000);
          }
        } else
          await write(
            key + "src",
            Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]),
          );
        const task = await enqueue(
          job,
          r.headers.get("accept") === "audio/mpeg",
          sourceVideo,
        );
        if (task?.preview) {
          return new Response(task.preview, {
            headers: {
              "Content-Type": "audio/mpeg",
              "Cache-Control": "private,no-store,no-transform",
              "X-Sonora-Job": job.id,
            },
          });
        }
        if (task && job.temporary && r.headers.get("prefer") === "wait=20") {
          // Flush the ID for cancellation. Older clients and local workers
          // still get the immediate JSON response and poll for completion.
          const encoder = new TextEncoder();
          const body = new ReadableStream({
            async start(controller) {
              controller.enqueue(encoder.encode(" "));
              let timeout: ReturnType<typeof setTimeout> | undefined;
              try {
                const result = await Promise.race([
                  task.finished,
                  new Promise<Job>((resolve) => {
                    timeout = setTimeout(() => resolve(job), 20000);
                  }),
                ]);
                if (controller.desiredSize !== null) {
                  controller.enqueue(encoder.encode(JSON.stringify(result)));
                  controller.close();
                }
              } finally {
                clearTimeout(timeout);
              }
            },
          });
          return new Response(body, {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "private,no-store",
              "X-Sonora-Job": job.id,
            },
          });
        }
        const response = json(job);
        if (guest)
          response.cookies.set("sonora-exports", guest, {
            httpOnly: true,
            secure: r.nextUrl.protocol === "https:",
            sameSite: "strict",
            path: "/api/youtube-download",
            maxAge: 3600,
          });
        return response;
      }
    }
    if (id && !/^[a-f0-9]{48}$/.test(id)) fail("Invalid identifier");
    if (
      [
        "listening",
        "original",
        "status",
        "preview",
        "download",
        "cancel",
        "cover",
        "convert",
      ].includes(action)
    ) {
      const key = "job:" + id;
      const [j, authorized] = await Promise.all([
        get<Job>(key),
        action === "listening" ? owner(r) : undefined,
      ]);
      if (!j) fail("Temporary file expired. Upload again.", 404);
      if (j.temporary) {
        if (!(authorized ?? (await owner(r))))
          fail("Unlock your library.", 401);
        if (
          !post &&
          action === "listening" &&
          j.state === "done" &&
          (part === "out" || part === "jpg")
        )
          return await stream(r, j, part);
        if (action !== "status" && action !== "cancel")
          fail("Unavailable", 404);
      }
      if (!post) {
        if (action === "original" && j.state === "ready") {
          verifyLink(r, id, "original");
          return await stream(
            r,
            { ...j, format: j.sourceExt || "bin" },
            "src",
            true,
            true,
          );
        }
        if (
          action === "status" &&
          process.env.VERCEL &&
          j.state === "working" &&
          Number((j as Job & { lease: number }).lease) < Date.now()
        )
          return json({
            ...j,
            state: "failed",
            error: "The processing time limit was reached.",
          });
        if (action === "status")
          return json(
            j.state === "done" && !j.temporary
              ? { ...j, download: exportLink(id) }
              : j.state === "ready"
                ? { ...j, original: exportLink(id, undefined, "original") }
                : j,
          );
        if (action === "preview") return await stream(r, j, "jpg");
        if (action === "download" && j.state === "done") {
          verifyLink(r, id);
          return await stream(r, j, "out", true);
        }
      } else {
        if (action === "cancel") {
          await put(key, { ...j, state: "cancelled" }, 30);
          return json({});
        }
        if (!["ready", "done", "failed"].includes(j.state) || !j.hash)
          fail("Source unavailable");
        if (action === "cover") {
          await write(
            id + "jpg",
            Readable.from(await square(Buffer.from(await r.arrayBuffer()))),
          );
          j.cover = true;
        } else if (action === "convert") {
          await limit("exports", 20);
          const input = await r.json(),
            { format, rate, height } = input;
          const video = ["mp4", "webm"].includes(format);
          if (
            !formats.includes(format) ||
            (!video && !j.audio) ||
            (video &&
              (!j.height ||
                !(heights.includes(height) || height === j.height) ||
                height > j.height)) ||
            ![128, 192, 256, 320].includes(rate)
          )
            fail("Invalid output settings");
          Object.assign(j, tags.parse(input), {
            format,
            rate,
            state: "convert",
            progress: 0,
            listen: false,
            error: "",
          });
          if (video) j.height = height;
        } else fail("Invalid operation");
        await enqueue(j);
        return json(j);
      }
      fail("Unavailable", 404);
    }
    if (!(await owner(r))) fail("Unlock your library.", 401);
    if (post) return json(await mutate(r, action, id));
    const data = await library();
    if (action === "library") return json(data);
    const track = data.tracks.find((t) => t.id === id);
    if (action === "media" && track)
      return await stream(
        r,
        track,
        part,
        r.nextUrl.searchParams.has("download"),
      );
    fail("Not found", 404);
  } catch (e) {
    if (e instanceof Response) return e;
    if (e instanceof z.ZodError) return jsonError("Check the supplied fields.");
    console.error(e);
    return jsonError(
      "Could not process this request. Check the file and try again.",
    );
  }
}
function jsonError(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}
export { handler as GET, handler as POST, handler as HEAD };
