import { expect, mock, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfileStore, ProfileError } from "@lotus-yunzai/account";
import { createProfileHoyoClient } from "@lotus-yunzai/hoyo-client";
import { lockFile } from "../../../lib/file-lock.ts";
import { createStarRailPanelArchive } from "../panel-discard.ts";
import { parsePanelCommand } from "../panel-model.ts";

mock.module("../panel-detail-skia.ts", () => ({ renderStarRailPanelDetail: async () => { throw Error("text fallback fixture"); } }));
const { createStarRailPanel } = await import("../panel.ts");

async function runCase(options: { state?: 0 | 1; failed?: boolean; missingPro?: boolean; request?: string; loggedOut?: boolean; delegated?: boolean }) {
  const root = await mkdtemp(join(tmpdir(), "lotus-sr-current-form-"));
  const qq = "42", uid = "500000123";
  const role = { uid, region: "prod_gf_cn", gameBiz: "hkrpg_cn", nickname: "", chosen: true };
  const profiles = createProfileStore(root);
  const source = { qq, profileId: 1, game: "sr", role, account: { cookie: "ltuid=60; cookie_token=fixture", stoken: "", stokenCookie: "", ltuid: "60", stuid: "60", mid: "", ltoken: "" }, revision: "fixture" } as Awaited<ReturnType<typeof profiles.requestContext>>;
  const bound = { ...profiles, requestContext: async (target: string) => {
    expect(target).toBe(qq);
    if (options.loggedOut) throw new ProfileError("login-required", "fixture");
    return source;
  }, savedRole: async () => role };
  let reads = 0, replies = 0;
  const client = { ...createProfileHoyoClient(bound), async fetchStarRailPanel() {
    reads++;
    if (options.failed) throw Error("offline");
    return { revision: "fixture", refreshedCookie: false, avatars: [{ id: 1205, cur_enhanced_id: options.state }] };
  } };
  const avatar = (id: string, name: string) => ({ id, name, level: 80, rank: 0, element: "风", path: "毁灭", face: "", splash: "", skills: [], traces: [], stars: [], stats: [], relics: [] });
  const store = createStarRailPanelArchive(lockFile, join(root, "managed"));
  try {
    await store.update({ qq, uid }, async () => {}, () => ({ result: undefined, document: {
      version: 1, uid, source: "miyoushe", updatedAt: new Date().toISOString(),
      avatars: [avatar("1205", "刃"), ...options.missingPro ? [] : [avatar("2205", "刃Pro")]],
    } }));
    const before = JSON.stringify(await store.read(qq, uid));
    const command = createStarRailPanel(bound, client, lockFile, new AbortController().signal, undefined, join(root, "managed"));
    const context = { message_type: "private", user_id: options.delegated ? 99 : 42, isDelegated: options.delegated, reply: async () => { replies++; } };
    const response = await command(qq, parsePanelCommand(options.request ?? "*刃面板")!, context);
    expect(JSON.stringify(await store.read(qq, uid))).toBe(before);
    expect(replies).toBe(0);
    return { response, reads };
  } finally { await rm(root, { recursive: true, force: true }); }
}

test("named panel chooses current enhanced state without saving or public refresh", async () => {
  const r = await runCase({ state: 1 });
  expect(r.reads).toBe(1);
  expect(r.response).toContain("刃Pro");
});
test("failed state read and logged-out local reads prefer enhanced cache", async () => {
  expect((await runCase({ failed: true })).response).toContain("刃Pro");
  const r = await runCase({ loggedOut: true });
  expect(r.reads).toBe(0);
  expect(r.response).toContain("刃Pro");
});
test("explicit normal form bypasses state request", async () => {
  const r = await runCase({ state: 1, request: "*刃普通面板" });
  expect(r.reads).toBe(0);
  expect(r.response).toContain("刃");
  expect(r.response).not.toContain("刃Pro");
});
test("known enhanced state with missing enhanced cache reports absent instead of normal or refresh", async () => {
  const r = await runCase({ state: 1, missingPro: true });
  expect(r.reads).toBe(1);
  expect(r.response).toContain("没有「刃」");
});

test("delegated lookup reads target profile instead of sender", async () => {
  const r = await runCase({ state: 1, delegated: true });
  expect(r.reads).toBe(1);
  expect(r.response).toContain("刃Pro");
});
test("explicit Pro bypasses state request and normal state selects base cache", async () => {
  const explicit = await runCase({ state: 0, request: "*刃Pro面板" });
  expect(explicit.reads).toBe(0);
  expect(explicit.response).toContain("刃Pro");
  const normal = await runCase({ state: 0 });
  expect(normal.reads).toBe(1);
  expect(normal.response).not.toContain("刃Pro");
});
