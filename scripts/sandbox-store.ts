// Per-job sandbox files. No database or object store credentials enter the VM.
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
export async function read(key: string) {
  return createReadStream(key);
}
export async function write(key: string, input: Readable) {
  await pipeline(input, createWriteStream(key));
}
