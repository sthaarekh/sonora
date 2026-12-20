import * as blob from "@vercel/blob";
const cloud = !!process.env.BLOB_READ_WRITE_TOKEN;
import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
const root = process.env.DATA_DIR || (cloud ? "/tmp/sonora" : ".data/files");
const globalDb = globalThis as typeof globalThis & { db?: PrismaClient };
export const db = (globalDb.db ??= new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 4 }),
}));
export async function get<T>(key: string) {
  const row = await db.entry.findUnique({ where: { key } });
  if (row && (!row.expires || row.expires.getTime() > Date.now()))
    return row.value as T;
}
export async function put(key: string, data: object, ttl?: number) {
  const value = data as Prisma.InputJsonValue,
    expires = ttl ? new Date(Date.now() + ttl * 1000) : null;
  await db.entry.upsert({
    where: { key },
    create: { key, value, expires },
    update: { value, expires },
  });
}
export const drop = (key: string) => db.entry.deleteMany({ where: { key } });
const Bucket = process.env.S3_BUCKET;
const s3 = Bucket
  ? new S3Client({
      endpoint: process.env.S3_ENDPOINT,
      region: process.env.AWS_REGION || "auto",
      forcePathStyle: true,
    })
  : null;
export async function read(Key: string, start?: number, end?: number) {
  if (cloud) {
    const result = await blob.get(Key, {
      access: "private",
      useCache: false,
      headers:
        start === undefined ? {} : { range: "bytes=" + start + "-" + end },
    });
    if (!result?.stream) throw Error("File not found");
    return Readable.fromWeb(
      result.stream as Parameters<typeof Readable.fromWeb>[0],
    );
  }
  if (!s3) return createReadStream(join(root, Key), { start, end });
  return (
    await s3.send(
      new GetObjectCommand({
        Bucket,
        Key,
        Range: start === undefined ? undefined : "bytes=" + start + "-" + end,
      }),
    )
  ).Body as Readable;
}
export async function size(Key: string) {
  if (cloud) return (await blob.head(Key)).size;
  return s3
    ? (await s3.send(new HeadObjectCommand({ Bucket, Key }))).ContentLength!
    : (await stat(join(root, Key))).size;
}
export async function remove(Key: string) {
  if (cloud) return blob.del(Key);
  if (s3) await s3.send(new DeleteObjectCommand({ Bucket, Key }));
  else await rm(join(root, Key), { force: true });
}
export async function write(Key: string, input: Readable, max = 536870912) {
  await mkdir(root, { recursive: true });
  const tmp = join(root, randomUUID());
  let length = 0;
  try {
    await pipeline(
      input,
      new Transform({
        transform(chunk, _, done) {
          length += chunk.length;
          done(length > max ? Error("Too large") : null, chunk);
        },
      }),
      createWriteStream(tmp),
    );
    if (!length) throw Error("Empty");
    if (cloud)
      await blob.put(Key, createReadStream(tmp), {
        access: "private",
        allowOverwrite: true,
        addRandomSuffix: false,
        multipart: length > 5 * 1024 * 1024,
        contentType: "application/octet-stream",
      });
    else if (s3)
      await s3.send(
        new PutObjectCommand({
          Bucket,
          Key,
          Body: createReadStream(tmp),
          ContentLength: length,
        }),
      );
    else await (await import("node:fs/promises")).rename(tmp, join(root, Key));
  } finally {
    await rm(tmp, { force: true });
  }
}
