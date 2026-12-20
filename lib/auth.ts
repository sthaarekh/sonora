import { NextRequest, NextResponse } from "next/server";
import { verify } from "@node-rs/argon2";
import { get, put, drop, db } from "./store";
import {
  randomBytes,
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
export const token = () => randomBytes(24).toString("hex");
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const session = (r: NextRequest) =>
  "session:" + digest(r.cookies.get("sonora")?.value || "");
export const owner = async (r: NextRequest) => !!(await get(session(r)));
export function fail(message: string, status = 400): never {
  throw NextResponse.json({ error: message }, { status });
}
export async function limit(name: string, max: number) {
  const key = "limit:" + name + ":" + Math.floor(Date.now() / 60000);
  const rows = await db.$queryRaw<
    { count: number }[]
  >`INSERT INTO "Entry" ("key","value","expires") VALUES (${key},'1'::jsonb,NOW()+interval '2 minutes') ON CONFLICT ("key") DO UPDATE SET "value"=to_jsonb("Entry"."value"::int+1) RETURNING "value"::int AS count`;
  if (rows[0].count > max)
    fail("Too many requests. Try again in a minute.", 429);
}
export async function login(r: NextRequest, logout: boolean) {
  const result = NextResponse.json({ ok: true });
  if (logout) {
    await drop(session(r));
    result.cookies.delete("sonora");
    return result;
  }
  await limit("login", 6);
  const { password, remember } = await r.json();
  const hash = Buffer.from(process.env.OWNER_HASH || "", "base64").toString();
  if (!hash) fail("Set the owner password on the server first.", 503);
  if (
    typeof password !== "string" ||
    password.length > 512 ||
    !(await verify(hash, password))
  )
    fail("Incorrect password.", 401);
  const id = token(),
    ttl = remember ? 2592000 : 43200;
  await put("session:" + digest(id), {}, ttl);
  result.cookies.set("sonora", id, {
    httpOnly: true,
    sameSite: "strict",
    secure:
      !!process.env.VERCEL || process.env.APP_ORIGIN?.startsWith("https:"),
    path: "/",
    maxAge: remember ? ttl : undefined,
  });
  return result;
}

// Sign short-lived export links separately from private library sessions.
export function exportLink(
  id: string,
  until = Date.now() + 3600000,
  action = "download",
) {
  const secret = process.env.LINK_SECRET || process.env.OWNER_HASH;
  if (!secret) return "/api/" + action + "/" + id;
  const signature = createHmac("sha256", secret)
    .update(action + "." + id + "." + until)
    .digest("base64url");
  return (
    "/api/" + action + "/" + id + "?until=" + until + "&signature=" + signature
  );
}
export function verifyLink(r: NextRequest, id: string, action = "download") {
  const expiry = Number(r.nextUrl.searchParams.get("until"));
  const expected = exportLink(id, expiry, action);
  if (!expected.includes("?")) return;
  const provided = Buffer.from(r.nextUrl.pathname + r.nextUrl.search);
  const correct = Buffer.from(expected);
  if (
    !Number.isSafeInteger(expiry) ||
    expiry <= Date.now() ||
    provided.length !== correct.length ||
    !timingSafeEqual(provided, correct)
  )
    fail("Download link expired.", 403);
}
