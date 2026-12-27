import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readShowcaseSettings } from "../panel-showcase-config.ts";
import { fetchStarRailShowcase, showcaseSourceName, showcaseTarget } from "../panel-showcase.ts";
import { createProfileStore } from "@lotus-yunzai/account";
import { createProfileHoyoClient } from "@lotus-yunzai/hoyo-client";
import { lockFile } from "../../../lib/file-lock.ts";
import type { ReplyOptions } from "../../../lib/messages.ts";
import { createStarRailPanel, managedSnapshot } from "../panel.ts";
import { parsePanelCommand } from "../panel-model.ts";
import { panelExportFile } from "../panel-file.ts";

const role = { uid: "500000123", region: "prod_qd_cn", gameBiz: "hkrpg_cn" };
const signal = new AbortController().signal;
const now = new Date("2026-12-27T12:00:00Z");
const character = {
  avatarId: 1001, level: 80, promotion: 6, rank: 2,
  equipment: { tid: 21001, level: 80, promotion: 6, rank: 2 },
  skillTreeList: [{ pointId: 1001001, level: 6 }, { pointId: 1001201, level: 1 }],
  relicList: [{ tid: 61011, type: 1, level: 15, mainAffixId: 1, subAffixList: [{ affixId: 2, cnt: 2, step: -1 }] }],
};
const custom = (url = "https://profile.example.test/sr/{uid}?key=fixture", name = "Fixture showcase") =>
  showcaseTarget(role, { selector: "554", url, name });

test("custom selection preserves regional selectors and rejects an absent endpoint", () => {
  const target = custom();
  expect(target).toMatchObject({ uid: role.uid, region: role.region, provider: "custom", name: "Fixture showcase",
    endpoint: `https://profile.example.test/sr/${role.uid}?key=fixture` });
  expect(target.key).toMatch(/^[a-f0-9]{64}$/u);
  expect(custom("https://alternate.example.test/?uid=").key).not.toBe(target.key);
  expect(custom(undefined, "Renamed").key).not.toBe(target.key);
  expect(showcaseTarget({ uid: "800000123", region: "prod_official_asia", gameBiz: "hkrpg_global" },
    { selector: "554", url: "invalid" }).provider).toBe("enka");
  for (const input of ["5", { selector: "5" }, { selector: "5", url: "https://user:pass@example.test/" }]) {
    expect(() => showcaseTarget(role, input)).toThrow();
  }
  expect(() => showcaseTarget({ ...role, gameBiz: "hkrpg_global" }, { selector: "5", url: "https://example.test/" })).toThrow();
});

test("custom config resolves endpoint and display name without executing legacy exports", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lotus-sr-custom-config-"));
  const root = pathToFileURL(directory + "/");
  try {
    await mkdir(join(directory, "config"));
    await writeFile(join(directory, "config/global.yaml"), "starrail:\n  showcase_server: '554'\n  showcase_url: 'https://example.test/sr/{uid}'\n  showcase_name: 'Local service'\n");
    const settings = await readShowcaseSettings(root, { selector: "", url: "https://override.test/?uid=", name: "  Override\nservice  " });
    expect(settings).toEqual({ selector: "554", url: "https://override.test/?uid=", name: "Override service" });
    expect(showcaseTarget(role, settings).endpoint).toBe(`https://override.test/?uid=${role.uid}`);
    await writeFile(join(directory, "config/global.yaml"), "starrail: {showcase_server: '5', showcase_url: 'https://bad.test/#fragment'}\n");
    await expect(readShowcaseSettings(root, { selector: "", url: undefined })).rejects.toThrow("配置无效");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("custom Mihomo and Enka shapes share normalization and do not persist endpoint secrets", async () => {
  const target = custom();
  for (const reply of [
    { uid: role.uid, detailInfo: { uid: role.uid, assistAvatarList: [{ ...character, level: 50 }], avatarDetailList: [character] } },
    { uid: role.uid, detailInfo: { uid: role.uid, assistAvatarDetail: [{ ...character, avatarId: undefined, AvatarID: 1001 }], avatarDetailList: [character] } },
    { detailInfo: { uid: role.uid, assistAvatarDetail: character } },
  ]) {
    const result = await fetchStarRailShowcase(target, signal, async (url, init) => {
      expect(url.href).toBe(target.endpoint!);
      expect(init).toMatchObject({ method: "GET", credentials: "omit", redirect: "error" });
      expect([...new Headers(init.headers).keys()]).toEqual(["accept", "user-agent"]);
      expect(init.body).toBeUndefined();
      return Response.json(reply);
    }, now);
    expect(result).toMatchObject({ source: "custom", showcaseName: "Fixture showcase", showcaseKey: target.key,
      updatedAt: now.toISOString(), avatars: [{ id: "1001", legacy: { source: "customSr", dataComplete: true } }] });
    expect(managedSnapshot(role.uid, JSON.parse(JSON.stringify(result)), true)).toMatchObject({ source: "custom", showcaseName: "Fixture showcase" });
    expect(JSON.stringify(result)).not.toContain("profile.example.test");
    expect(JSON.stringify(result)).not.toContain("key=fixture");
    expect(showcaseSourceName(result)).toBe("Fixture showcase");
    const exported = JSON.parse(panelExportFile(result).bytes.toString());
    expect(exported.showcaseName).toBe("Fixture showcase");
    expect(exported.showcaseKey).toBeUndefined();
    expect(JSON.stringify(exported)).not.toContain("key=fixture");
  }
});

test("custom Avocado shape retains its field mapping", async () => {
  const result = await fetchStarRailShowcase(custom(), signal, async () => Response.json({ playerDetailInfo: {
    uid: role.uid, displayAvatars: [{ avatarId: 1001, level: 70, equipment: { id: 21001, level: 75 },
      behaviorList: [{ id: 1001001, level: 5 }], relics: [{ id: 61011, type: 1, level: 12,
        main_affix_id: 1, sub_affix_id: [{ id: 2, cnt: 1 }] }] }],
  } }), now);
  expect(result).toMatchObject({ source: "custom", avatars: [{ cone: { id: "21001" }, skills: [{ key: "a", level: 5 }],
    relics: [{ legacySubIds: ["2,1,0"] }], legacy: { source: "customSr" } }] });
});

test("custom Miao status wrapper projects only ordinary panel fields and bounded TTL", async () => {
  const result = await fetchStarRailShowcase(custom(), signal, async () => Response.json({ status: 0, data: {
    uid: role.uid, region: role.region, cookie: "not-to-be-persisted", cacheExpireAt: now.getTime() / 1000 + 120,
    avatars: [{ id: 1001, level: 80, promote: 6, cons: 2, talent: { 1001001: 6, 1001201: 1 },
      weapon: { id: 21001, level: 80, promote: 6, affix: 2 },
      artis: { 1: { id: 61011, level: 15, star: 5, mainId: 1, attrIds: ["2,2,-1"] } } }],
  } }), now);
  expect(result).toMatchObject({ source: "custom", showcaseTtl: 120, avatars: [{ id: "1001", skills: [{ key: "a", level: 6 }],
    traces: [{ id: "1001201", active: true }], legacy: { source: "customSr", dataComplete: true } }] });
  expect(JSON.stringify(result)).not.toContain("not-to-be-persisted");
});

test("custom responses retain UID, region, status, redirect and payload limits", async () => {
  for (const reply of [
    { detailInfo: { avatarDetailList: [character] } },
    { uid: "800000123", detailInfo: { uid: role.uid, avatarDetailList: [character] } },
    { detailInfo: { uid: role.uid, region: "ASIA", avatarDetailList: [character] } },
    { status: 0, data: { uid: "800000123", avatars: [{ id: 1001, level: 80 }] } },
    { status: 1, data: { uid: role.uid, avatars: [{ id: 1001, level: 80 }] } },
  ]) await expect(fetchStarRailShowcase(custom(), signal, async () => Response.json(reply), now)).rejects.toThrow();
  await expect(fetchStarRailShowcase(custom(), signal, async () => Response.json({ detailInfo: { uid: role.uid } },
    { headers: { "content-length": String(512 * 1024 + 1) } }), now)).rejects.toThrow();
  const redirected = new Response(null, { status: 302 });
  await expect(fetchStarRailShowcase(custom(), signal, async () => redirected, now)).rejects.toThrow();
  const controller = new AbortController(); controller.abort();
  await expect(fetchStarRailShowcase(custom(), controller.signal, async () => { throw Error("must not fetch"); }, now)).rejects.toThrow();
});

test("ordinary fallback cache is invalidated when the configured custom endpoint changes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lotus-sr-custom-cache-"));
  const keys = ["LOTUS_STAR_RAIL_LEGACY_PANEL_DIR", "LOTUS_STAR_RAIL_SHOWCASE_SERVER", "LOTUS_STAR_RAIL_SHOWCASE_URL", "LOTUS_STAR_RAIL_SHOWCASE_NAME"] as const;
  const environment = keys.map(key => [key, Bun.env[key]] as const);
  const original = globalThis.fetch;
  const requests: string[] = [];
  let notices = 0;
  try {
    Bun.env.LOTUS_STAR_RAIL_LEGACY_PANEL_DIR = directory;
    Bun.env.LOTUS_STAR_RAIL_SHOWCASE_SERVER = "5";
    Bun.env.LOTUS_STAR_RAIL_SHOWCASE_URL = "https://first.example.test/sr/{uid}";
    Bun.env.LOTUS_STAR_RAIL_SHOWCASE_NAME = "First fixture";
    await writeFile(join(directory, "42-2.yaml"), `version: 1\nuser: { qq: '42' }\nprofile: { id: 2 }\naccount:\n  game_roles: { sr: [{ uid: '${role.uid}', region: ${role.region}, game_biz: ${role.gameBiz} }] }\n  current_uid: { sr: '${role.uid}' }\n`);
    globalThis.fetch = Object.assign(async (input: URL | Request | string) => {
      const url = new URL(input instanceof Request ? input.url : input);
      requests.push(url.hostname);
      return Response.json({ ttl: 3600, detailInfo: { uid: role.uid, avatarDetailList: [character] } });
    }, { preconnect: original.preconnect });
    const profiles = createProfileStore(directory);
    const client = createProfileHoyoClient(profiles, async () => { throw Error("official account HTTP not expected"); });
    const archive = join(directory, "showcases");
    const panel = createStarRailPanel(profiles, client, lockFile, signal, undefined, join(directory, "managed"), undefined, archive);
    const context = { user_id: 42, message_type: "private", privateCredentialSignal: signal,
      reply: async (_message: unknown, _quoted?: boolean, options?: ReplyOptions) => {
        notices++; await options?.onDelivered?.(1); return true;
      } };
    await panel("42", parsePanelCommand("*展板更新面板2")!, context);
    const saved = join(archive, "42", `${role.uid}.json`);
    const first = JSON.parse(await readFile(saved, "utf8"));
    expect(first).toMatchObject({ source: "custom", showcaseName: "First fixture" });
    await panel("42", parsePanelCommand("*重载面板2")!, context);
    expect(requests).toEqual(["first.example.test"]);
    expect(notices).toBe(0);
    Bun.env.LOTUS_STAR_RAIL_SHOWCASE_URL = "https://second.example.test/sr/{uid}";
    Bun.env.LOTUS_STAR_RAIL_SHOWCASE_NAME = "Second fixture";
    await panel("42", parsePanelCommand("*重载面板2")!, context);
    expect(requests).toEqual(["first.example.test", "second.example.test"]);
    expect(notices).toBe(1);
    const second = JSON.parse(await readFile(saved, "utf8"));
    expect(second.showcaseKey).not.toBe(first.showcaseKey);
    expect(second).toMatchObject({ source: "custom", showcaseName: "Second fixture" });
  } finally {
    globalThis.fetch = original;
    for (const [key, value] of environment) {
      if (value === undefined) delete Bun.env[key]; else Bun.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
}, 15000);
