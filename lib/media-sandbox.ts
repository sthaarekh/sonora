import { Sandbox } from "@vercel/sandbox";
import { createHash } from "node:crypto";
import { db, get, put } from "./store";

// Only dependencies go into this image. Application files, credentials,
// job metadata and media are never written until after the snapshot.
const setup = `
npm install --no-audit --no-fund --ignore-scripts sharp@0.35.6 tsx@4.23.16 @ffprobe-installer/linux-x64@5.2.0 @ffmpeg-installer/linux-x64@4.1.0 &
packages=$!
if [ "$INSTALL_PYTHON" = 1 ]; then
uv venv .data/youtube-env
uv pip install --python .data/youtube-env/bin/python 'yt-dlp[default]==2026.12.12'
fi
wait "$packages"
chmod +x node_modules/@ffprobe-installer/linux-x64/ffprobe node_modules/@ffmpeg-installer/linux-x64/ffmpeg
`;
const key = "tools:" + createHash("sha256").update(setup).digest("hex");
const ttl = 86400;

export async function command(
  vm: Sandbox,
  script: string,
  signal: AbortSignal,
) {
  const result = await vm.runCommand({
    cmd: "bash",
    args: ["-ec", script],
    signal,
  });
  if (result.exitCode !== 0) throw Error((await result.stderr()).slice(-650));
}

export async function mediaSandbox(signal: AbortSignal, youtube: boolean) {
  const options = { persistent: false, timeout: 260000, signal };
  const restore = (snapshotId: string) =>
    Sandbox.create({ ...options, source: { type: "snapshot", snapshotId } });
  const cached = await get<{ id: string }>(key).catch(() => undefined);
  if (cached?.id) {
    try {
      return await restore(cached.id);
    } catch {
      signal.throwIfAborted();
      // An expired or removed snapshot must not prevent playback.
    }
  }

  const install = async () => {
    const vm = await Sandbox.create(options);
    try {
      await command(
        vm,
        "INSTALL_PYTHON=" + Number(youtube) + "\n" + setup,
        signal,
      );
      return vm;
    } catch (error) {
      await vm.stop().catch(() => {});
      throw error;
    }
  };
  const vm = await install();
  if (!youtube || cached?.id === "") return vm;
  // Only one concurrent cold start should publish a snapshot.
  const lock = key + ":building";
  const acquired = await db.entry
    .create({
      data: { key: lock, value: {}, expires: new Date(Date.now() + 300000) },
    })
    .catch(() => null);
  if (!acquired) return vm;
  try {
    const latest = await get<{ id: string }>(key);
    if (latest && latest.id !== cached?.id) return vm;
    const { snapshotId } = await vm.snapshot({
      expiration: ttl * 1000,
      signal,
    });
    const ready = await restore(snapshotId);
    await put(key, { id: snapshotId }, ttl - 300).catch(() => {});
    return ready;
  } catch {
    await vm.stop().catch(() => {});
    signal.throwIfAborted();
    // If snapshots are unavailable, avoid retrying twice for every request.
    await put(key, { id: "" }, 900).catch(() => {});
    return install();
  } finally {
    await db.entry.deleteMany({ where: { key: lock } }).catch(() => {});
  }
}

// One unused sandbox per deployment, with no user input or media in it.
// Claiming deletes its row atomically, so two songs cannot share a filesystem.
const standby = key + ":standby:" + (process.env.VERCEL_URL || "local");

export async function warmPlayer(prepare: (vm: Sandbox) => Promise<string>) {
  const snapshot = await get<{ id: string }>(key);
  if (!snapshot?.id) return;
  await db.entry.deleteMany({
    where: { key: standby, expires: { lte: new Date() } },
  });
  const reservation = await db.entry.createMany({
    data: [
      {
        key: standby,
        value: {},
        expires: new Date(Date.now() + 30000),
      },
    ],
    skipDuplicates: true,
  });
  if (!reservation.count) return;
  let vm: Sandbox | undefined;
  try {
    vm = await Sandbox.create({
      persistent: false,
      timeout: 30000,
      source: { type: "snapshot", snapshotId: snapshot.id },
      signal: AbortSignal.timeout(10000),
    });
    const commandId = await prepare(vm);
    await db.entry.update({
      where: { key: standby },
      data: {
        value: { name: vm.name, commandId },
        expires: new Date(Date.now() + 20000),
      },
    });
    return true;
  } catch {
    await vm?.stop().catch(() => {});
    await db.entry.deleteMany({ where: { key: standby } });
  }
}

export async function claimPlayer(signal: AbortSignal) {
  const [row] = await db.$queryRaw<
    { value: { name: string; commandId: string } }[]
  >`
    DELETE FROM "Entry" WHERE key = ${standby}
      AND expires > NOW() AND value->>'name' IS NOT NULL
    RETURNING value`;
  const warm = row?.value;
  if (!warm?.name || !warm.commandId) return;
  const vm = await Sandbox.get({ name: warm.name, signal });
  if (vm.status !== "running") return;
  try {
    const [worker] = await Promise.all([
      vm.getCommand(warm.commandId, { signal }),
      vm.extendTimeout(240000, { signal }),
    ]);
    if (worker.exitCode !== null) throw Error("Player expired");
    return {
      vm,
      async wait(signal: AbortSignal) {
        const result = await worker.wait({ signal });
        if (result.exitCode !== 0)
          throw Error((await result.stderr()).slice(-650));
      },
    };
  } catch {
    await vm.stop().catch(() => {});
  }
}
