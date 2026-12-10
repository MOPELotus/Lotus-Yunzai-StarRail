import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { createProfileStore, ProfileRequestContext } from "@lotus-yunzai/account";
import { starRailGachaPools, type StarRailGachaPool } from "@lotus-yunzai/hoyo-client";
import { issueScopedBusinessIdentity } from "../../../lib/scoped-business-identity.ts";
import { lockFile } from "../../../lib/file-lock.ts";
import { bindStarRailBusinessScope, starRailBusinessOwner, starRailBusinessDirectory } from "../business-identity.ts";
import { createStarRailRosterQuery } from "../personal-roster-command.ts";
import { readTheme } from "../panel-card.ts";
import { createStarRailGachaHistoryStore } from "../gacha-store.ts";
import type { StarRailGachaSnapshot } from "../gacha-history.ts";
import { starRailGachaIdentityLabel } from "../gacha-result-card.ts";

const role = { uid: "500000123", region: "prod_qd_cn", gameBiz: "hkrpg_cn", nickname: "模拟档案", chosen: true };
function scopeFor(root: string, char: string) {
  const principal = char.repeat(64), owner = `qqbot_${principal}`, cancel = new AbortController();
  const source: ProfileRequestContext = { qq: owner, profileId: 2, revision: "fixture-v1", game: "sr", role,
    device: { id: "", fp: "", name: "", model: "", androidVersion: "", raw: {} },
    account: { cookie: "fixture", stoken: "fixture", stokenCookie: "", stuid: "", ltuid: "", mid: "", ltoken: "" } };
  let checks = 0;
  const raw = { requestSelectedContext: async (who: string, slot: number, game: string) => {
    checks++; expect([who, slot, game]).toEqual([owner, 2, "sr"]); return source;
  } } as unknown as ReturnType<typeof createProfileStore>;
  const scope = issueScopedBusinessIdentity({ protocolActor: "fixture-user", authRevision: "fixture-auth-v1", realmKey: "f".repeat(64), principal, conversationKey: "synthetic-channel",
    storageOwnerKey: owner, dataRoot: join(root, char), store: raw, current: () => !cancel.signal.aborted, signal: cancel.signal });
  bindStarRailBusinessScope(scope.store, scope);
  return { scope, source, cancel, checks: () => checks };
}

test("scoped roster authenticates an opaque principal, rejects forgery and stops publication after revocation", async () => {
  const root = await mkdtemp(join(tmpdir(), "sr-scoped-roster-"));
  try {
    const a = scopeFor(root, "a"), b = scopeFor(root, "b");
    const charDir = join(root, "theme", "meta-sr", "character");
    await mkdir(charDir, { recursive: true });
    await writeFile(join(charDir, "data.json"), JSON.stringify({ 1220: { name: "飞霄", star: 5 } }));
    const theme = await readTheme(join(root, "theme"));
    let fetches = 0, paints = 0;
    const client = { fetchStarRailPersonalRoster: async (account: ProfileRequestContext) => {
      fetches++; expect(account.qq).toBe(a.scope.owner);
      return { roster: [{ id: 1220, level: 80, rarity: 5, rank: 1 }], summary: { nickname: "模拟档案" }, talents: [],
        revision: a.source.revision, refreshedCookie: false };
    } };
    const query = createStarRailRosterQuery(a.scope.store, client as never, a.scope.signal,
      { theme: async () => theme, draw: async () => { paints++; return []; }, qFace: false });
    const context = { profileOwner: a.scope, user_id: undefined, message_type: "group" };
    const command = { mode: "roster" as const, profileId: 2 };
    expect(await query(context, command)).toContain("飞霄");
    expect(fetches).toBe(1); expect(paints).toBe(1); expect(a.checks()).toBeGreaterThan(2);
    expect(await query({ ...context, profileOwner: b.scope }, command)).not.toContain("飞霄");
    expect(await query({ ...context, profileOwner: { ...a.scope }, user_id: 42 } as never, command)).not.toContain("飞霄");
    expect(await query({ ...context, profileOwner: undefined, user_id: 42 }, command)).not.toContain("飞霄");
    expect(fetches).toBe(1);
    const revoked = createStarRailRosterQuery(a.scope.store, { fetchStarRailPersonalRoster: async (account: ProfileRequestContext) => {
      const result = await client.fetchStarRailPersonalRoster(account); a.cancel.abort(); return result;
    } } as never, a.scope.signal, { theme: async () => theme, draw: async () => { paints++; return []; } });
    expect(await revoked(context, command)).toEqual([]); expect(paints).toBe(1);
    expect(starRailBusinessOwner(context, a.scope.store)).toBeUndefined();
    b.cancel.abort();
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("scoped gacha archives isolate owners and reject foreign or revoked writes before publication", async () => {
  const root = await mkdtemp(join(tmpdir(), "sr-scoped-history-"));
  try {
    const a = scopeFor(root, "a"), b = scopeFor(root, "b");
    const archiveA = createStarRailGachaHistoryStore(starRailBusinessDirectory(a.scope.store, "gacha", ""), lockFile, [], a.scope);
    const archiveB = createStarRailGachaHistoryStore(starRailBusinessDirectory(b.scope.store, "gacha", ""), lockFile, [], b.scope);
    const latest: StarRailGachaSnapshot = { uid: role.uid, region: role.region, revision: "fixture-v1", refreshedCookie: false,
      brief: { version_id: "", items: [] }, pools: (Object.keys(starRailGachaPools) as StarRailGachaPool[]).map(type => ({
        type, name: starRailGachaPools[type], pity: null, cards: [], fiveStars: [],
      })) };
    await archiveA.merge({ qq: a.scope.owner, profileId: 2 }, latest, a.scope.verify);
    expect(await archiveA.read(a.scope.owner, role.uid)).toMatchObject({ qq: a.scope.owner, uid: role.uid });
    expect(await archiveB.read(b.scope.owner, role.uid)).toBeNull();
    await expect(archiveB.read(a.scope.owner, role.uid)).rejects.toThrow();
    await expect(archiveB.merge({ qq: a.scope.owner, profileId: 2 }, latest, b.scope.verify)).rejects.toThrow();
    await expect(archiveB.merge({ qq: b.scope.owner, profileId: 2 }, latest, async () => { b.cancel.abort(); })).rejects.toThrow();
    expect(await Bun.file(join(root, "b", "starrail", "gacha", b.scope.owner, role.uid + ".json")).exists()).toBe(false);
    a.cancel.abort(); await expect(archiveA.read(a.scope.owner, role.uid)).rejects.toThrow();
  } finally { await rm(root, { recursive: true, force: true }); }
});


test("gacha receipts identify QQBot without publishing the scoped owner hash and retain numeric QQ labels", () => {
  const owner = `qqbot_${"a".repeat(64)}`;
  expect(starRailGachaIdentityLabel(owner, 2, role.uid)).toBe("QQBot · 档案 2 · UID 500000123");
  expect(starRailGachaIdentityLabel(owner, 2)).toBe("QQBot · 档案 2");
  expect(starRailGachaIdentityLabel("42", 2, role.uid)).toBe("QQ 42 · 档案 2 · UID 500000123");
  expect(starRailGachaIdentityLabel("42", 2)).toBe("QQ 42 · 档案 2");
});
