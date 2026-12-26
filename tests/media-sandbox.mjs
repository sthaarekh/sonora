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
const {
  mediaSandbox,
  warmPlayer,
  claimPlayer,
} = require("../lib/media-sandbox.ts");
const start = () => mediaSandbox(new AbortController().signal, true);
assert.equal((await start()).restored, "1");
assert.equal((await start()).restored, "1");
assert.equal(installs, 1);
const entry = globalThis.db.entry;
entry.createMany = async ({ data: [record] }) => {
  if (rows.has(record.key)) return { count: 0 };
  rows.set(record.key, record);
  return { count: 1 };
};
entry.update = async ({ where, data }) => rows.set(where.key, data);
globalThis.db.$queryRaw = async (_, key) => {
  const row = rows.get(key);
  if (!row?.value.name) return [];
  rows.delete(key);
  return [row];
};
Sandbox.get = async ({ name }) => {
  assert.equal(name, "fresh");
  return {
    status: "running",
    async extendTimeout() {},
    async getCommand(id) {
      assert.equal(id, "worker");
      return { exitCode: null, wait: async () => ({ exitCode: 0 }) };
    },
  };
};
let prepared = 0;
const prepare = async (vm) => {
  vm.name = "fresh";
  prepared++;
  return "worker";
};
await Promise.all([warmPlayer(prepare), warmPlayer(prepare)]);
assert.equal(prepared, 1);
const claim = () => claimPlayer(new AbortController().signal);
const players = (await Promise.all([claim(), claim()])).filter(Boolean);
assert.equal(players.length, 1);
await players[0].wait(new AbortController().signal);
console.log("Verified single-use warm worker and concurrent claims.");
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
