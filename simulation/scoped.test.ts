import { test, expect } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfileStore } from "../../../packages/account/index.ts";
import { issueScopedBusinessIdentity } from "../../../lib/scoped-business-identity.ts";
import { lockFile } from "../../../lib/file-lock.ts";
import { createStarRailSimulation } from "./commands.ts";
import { createWarpArchive, readWarpAccount } from "./store.ts";
import { createWarpSettingsStore } from "./settings.ts";

test("opaque simulation authenticates capability, isolates wallets, and revokes archive access", async () => {
  const root = await mkdtemp(join(tmpdir(), "sr-scoped-simulation-"));
  const scope = (letter: string) => {
    const principal = letter.repeat(64), owner = `qqbot_${principal}`, directory = join(root, letter);
    return issueScopedBusinessIdentity({ protocolActor: "fixture-user", authRevision: "fixture-auth-v1", principal, realmKey: "d".repeat(64), conversationKey: "group:fixture",
      storageOwnerKey: owner, dataRoot: directory, store: createProfileStore(join(directory, "profiles"), { scopedOwner: owner }),
      signal: new AbortController().signal, current: () => true });
  };
  const a = scope("a"), b = scope("b"), directory = join(root, "simulation");
  try {
    const run = createStarRailSimulation({ lockFile, directory, signal: a.signal, profileScope: a });
    const context = { profileOwner: a, message_type: "group", isMaster: true };
    const first = await run("#星铁领取星轨票", context);
    expect(typeof first).toBe("string");
    const archive = createWarpArchive(directory, lockFile, a);
    expect(readWarpAccount(await archive.read(a.owner, "1")).balance.special).toBe(100);
    await expect(archive.read(b.owner, "1")).rejects.toThrow();
    await run("#星铁领取星轨票", { ...context, profileOwner: b });
    await run("#星铁领取星轨票", { ...context, profileOwner: { ...a } });
    expect(await createWarpArchive(join(root, "untouched"), lockFile, b).read(b.owner, "1")).toBeNull();
    const settings = createWarpSettingsStore(lockFile, directory, a);
    expect((await settings.read()).enabled).toBe(true);
    await expect(settings.update(value => ({ ...value, enabled: false }))).resolves.toBeDefined();
    a.abort();
    expect(await run("#星铁领取星轨票", context)).toBeUndefined();
    await expect(archive.read(a.owner, "1")).rejects.toThrow();
    await expect(settings.read()).rejects.toThrow();
  } finally { await rm(root, { recursive: true, force: true }); }
});
