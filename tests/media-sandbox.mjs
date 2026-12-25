// node --import tsx tests/media-sandbox.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Sandbox } = require("@vercel/sandbox");
const rows = new Map();
globalThis.db = {
  entry: {
    findUnique: async ({ where }) => rows.get(where.key),
    create: async ({ data }) => rows.set(data.key, data),
    upsert: async ({ create }) => rows.set(create.key, create),
    deleteMany: async ({ where }) => rows.delete(where.key),
  },
};
let installs = 0,
  snapshots = 0,
  expired = false,
  disabled = false;
Sandbox.create = async ({ source }) => {
  if (source) {
    if (expired) throw Error("expired");
    return { restored: source.snapshotId };
  }
  return {
    async runCommand() {
      installs++;
      return { exitCode: 0 };
    },
    async snapshot() {
      if (disabled) throw Error("unavailable");
      expired = false;
      return { snapshotId: String(++snapshots) };
    },
    async stop() {},
  };
};
const { mediaSandbox } = require("../lib/media-sandbox.ts");
const start = () => mediaSandbox(new AbortController().signal, true);
assert.equal((await start()).restored, "1");
assert.equal((await start()).restored, "1");
assert.equal(installs, 1);
expired = true;
assert.equal((await start()).restored, "2");
assert.equal(installs, 2);
expired = disabled = true;
assert.ok((await start()).runCommand);
const prior = installs;
assert.ok((await start()).runCommand);
assert.equal(installs, prior + 1);
console.log(
  "Verified cold setup, reuse, expired snapshot and unavailable snapshot fallback.",
);
