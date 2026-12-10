import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createProfileStore } from "@lotus-yunzai/account";
import { issueScopedBusinessIdentity } from "../../../lib/scoped-business-identity.ts";
import { protocolConversationKey, type ProtocolIncomingMessage } from "../../../lib/adapters/optional-protocol.ts";
import { ownedPanelAuthorization } from "../../../lib/owned-panel-authorization.ts";
import { lockFile } from "../../../lib/file-lock.ts";
import { createModule } from "../index.ts";
import { createStarRailSignedPanelExport } from "../panel-signed-export.ts";
import { discardedStarRailPanel } from "../panel-discard.ts";

const uid = "100000122";
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "scoped-owned-sr-export-"));
  const principal = "a".repeat(64), owner = `qqbot_${principal}`;
  const directory = join(root, "profiles"), legacy = join(root, "legacy");
  await Promise.all([mkdir(directory), mkdir(legacy)]);
  const store = createProfileStore(directory, { scopedOwner: owner });
  const protocolMessage: ProtocolIncomingMessage = { scope: { adapter: "qqbot", instance: "fixture", account: "bot" },
    conversation: { kind: "private", id: "dm-owner" }, actor: "fixture-user", messageId: "request", parts: [] };
  const scope = issueScopedBusinessIdentity({ protocolActor: protocolMessage.actor, principal, realmKey: "b".repeat(64),
    authRevision: "fixture", conversationKey: protocolConversationKey(protocolMessage), storageOwnerKey: owner,
    dataRoot: root, store, current: () => true, signal: new AbortController().signal });
  const document = { user: { qq: owner }, profile: { id: 1 }, account: { stuid: "99001", stoken: "fixture", cookie: "ltuid=99001;cookie_token=fixture",
    current_uid: { sr: uid }, game_roles: { sr: [{ uid, region: "prod_gf_cn", game_biz: "hkrpg_cn" }] } } };
  const profile = join(directory, `${owner}.yaml`);
  await writeFile(profile, Bun.YAML.stringify(document));
  const panel = { uid, cookie: "legacy-secret", info: { qq: "42", stoken: "legacy-secret" }, _profile: 1700000000000,
    avatars: { 1102: { id: "1102", level: 80, _source: "homo", talent: { a: 6 }, secret: "legacy-secret" } } };
  const file = join(legacy, `${uid}.json`), original = JSON.stringify(panel);
  await writeFile(file, original);
  const proofScope = { user: owner, signal: scope.signal, isCurrent: scope.current, profileScope: scope, protocolMessage, message_type: "private" };
  return { root, scope, legacy, profile, document, file, original, protocolMessage, proofScope };
}

test("private module explicitly exports only a currently owned UID legacy snapshot as sanitized JSON", async () => {
  const f = await fixture(), old = Bun.env.LOTUS_STAR_RAIL_LEGACY_PANEL_DIR;
  const files: { name: string; bytes: Uint8Array }[] = [];
  try {
    Bun.env.LOTUS_STAR_RAIL_LEGACY_PANEL_DIR = f.legacy;
    const module = createModule({ profileScope: f.scope, lockFile, signal: f.scope.signal });
    const message = `#星铁导出面板 UID ${uid}`;
    const context = { profileOwner: f.scope, protocolMessage: f.protocolMessage, message_type: "private", normalizedMessage: message,
      reply() {}, uploadFile: async (file: { name: string; bytes: Uint8Array }) => { files.push(file); return "confirmed" as const; } };
    expect(await module.fallback(message, context)).toContain(`${uid}.json`);
    expect(files).toHaveLength(1);
    const text = new TextDecoder().decode(files[0]!.bytes), parsed = JSON.parse(text);
    expect(parsed.uid).toBe(uid); expect(parsed.avatars["1102"].level).toBe(80);
    expect(text).not.toContain("legacy-secret"); expect(text).not.toContain(f.scope.owner); expect(parsed.info).toBeUndefined();
    expect(await readFile(f.file, "utf8")).toBe(f.original);
    expect(await module.fallback(message, { ...context, message_type: "group" })).toContain("私聊");
    expect(await module.fallback(message, { ...context, protocolMessage: { ...f.protocolMessage, actor: "other-user" } })).toBeUndefined();
    await writeFile(f.profile, Bun.YAML.stringify({ ...f.document, account: { ...f.document.account, game_roles: {} } }));
    expect(await module.fallback(message, context)).toContain("认证角色");
    expect(files).toHaveLength(1);
    await module.dispose();
  } finally {
    f.scope.abort(); if (old === undefined) delete Bun.env.LOTUS_STAR_RAIL_LEGACY_PANEL_DIR; else Bun.env.LOTUS_STAR_RAIL_LEGACY_PANEL_DIR = old;
    await rm(f.root, { recursive: true, force: true });
  }
});

test("opaque export never maps to a numeric QQ archive, honors own deletion and stops on revoked ownership", async () => {
  const f = await fixture(); let uploaded = 0;
  try {
    const numeric = join(f.root, "numeric", "42"); await mkdir(numeric, { recursive: true });
    await writeFile(join(numeric, `${uid}.json`), JSON.stringify(discardedStarRailPanel(uid, 20)));
    const exportPanel = createStarRailSignedPanelExport(lockFile, f.scope.signal,
      { profileScope: f.scope, archiveDirectory: join(f.root, "numeric"), legacyPanelDirectory: f.legacy });
    const proof = await ownedPanelAuthorization(f.scope.store, "sr", uid, 1, f.proofScope);
    expect(proof).toBeDefined();
    const input = { qq: f.scope.owner, uid, signal: f.scope.signal, authorize: async () => !!await proof?.(),
      uploadFile: async () => { uploaded++; return "confirmed" as const; } };
    expect(await exportPanel(input)).toContain(`${uid}.json`); expect(uploaded).toBe(1);
    expect(await exportPanel({ ...input, qq: "42" })).toBeDefined(); expect(uploaded).toBe(1);
    const own = join(f.scope.dataRoot, "starrail", "panels", f.scope.owner); await mkdir(own, { recursive: true });
    await writeFile(join(own, `${uid}.json`), JSON.stringify(discardedStarRailPanel(uid, 30)), { mode: 0o600 });
    expect(await exportPanel(input)).toContain("已删除"); expect(uploaded).toBe(1);
    await rm(join(own, `${uid}.json`));
    let checks = 0;
    await exportPanel({ ...input, authorize: async () => {
      if (++checks === 2) await writeFile(f.profile, Bun.YAML.stringify({ ...f.document, account: { ...f.document.account, game_roles: {} } }));
      return !!await proof?.();
    } });
    expect(uploaded).toBe(1);
    expect(await readFile(f.file, "utf8")).toBe(f.original);
    await writeFile(f.profile, Bun.YAML.stringify(f.document));
    const renewed = await ownedPanelAuthorization(f.scope.store, "sr", uid, 1, f.proofScope);
    let finalChecks = 0;
    expect(await exportPanel({ ...input, authorize: async () => {
      if (++finalChecks === 3) await writeFile(join(own, `${uid}.json`), JSON.stringify(discardedStarRailPanel(uid, 40)));
      return !!await renewed?.();
    } })).toContain("已删除");
    expect(uploaded).toBe(1);
    await rm(join(own, `${uid}.json`));
    await writeFile(join(own, `${uid}.json`), JSON.stringify({ uid, avatars: [{ id: "1302", name: "private-edited-panel" }] }));
    await rm(f.file);
    expect(await exportPanel({ ...input, authorize: async () => !!await renewed?.() })).toContain("旧");
    expect(uploaded).toBe(1);
  } finally { f.scope.abort(); await rm(f.root, { recursive: true, force: true }); }
});
