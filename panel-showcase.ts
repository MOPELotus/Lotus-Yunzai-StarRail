import { createTranslator as createTextTranslator } from "../../packages/i18n/index.ts";
import messageCatalog from "./i18n/zh-CN.json";
const $t = createTextTranslator("starrail", messageCatalog.messages);
import { readStarRailExtraEidolon } from "./panel-model.ts";
import type { GameRole } from "@lotus-yunzai/account";
import { normalizeStarRailRegion } from "./region.ts";
import { canonicalStarRailPanelCharacter, id, object, readLegacyPanel, whole, type PanelSnapshot, type ShowcaseProvider } from "./panel-model.ts";
import { buildPublicServiceUrl, normalizePublicServiceName } from "../../packages/http/public-service-url.ts";
import { createHash } from "node:crypto";

const endpoints = {
  mihomo: "https://api.mihomo.me/sr_info/",
  avocado: "https://avocado.wiki/v1/raw/info/",
  enka: "https://enka.network/api/hsr/uid/",
} as const;
export const showcaseProviderNames = { mihomo: "Mihomo", avocado: "Avocado", enka: "EnkaHSR", custom: $t("panel-showcase.custom-service") } as const;
const serverCodes: Readonly<Record<string, ShowcaseProvider>> = { "0": "mihomo", "2": "mihomo", "3": "avocado", "4": "enka", "5": "custom" };
export interface ShowcaseSettings { readonly selector: string; readonly url?: string; readonly name?: string }
export type ReadShowcaseSettings = () => Promise<string | ShowcaseSettings>;
const uidRegions: Readonly<Record<string, string>> = {
  "1": "prod_gf_cn", "2": "prod_gf_cn", "3": "prod_gf_cn", "4": "prod_gf_cn", "5": "prod_qd_cn",
  "6": "prod_official_usa", "7": "prod_official_eur", "8": "prod_official_asia", "18": "prod_official_asia", "9": "prod_official_cht",
};
const skillKeys: Readonly<Record<string, string>> = { "001": "a", "002": "e", "003": "q", "004": "t", "007": "z", "301": "me", "302": "mt", "420": "xe" };
type Role = Pick<GameRole, "uid" | "region" | "gameBiz">;
type Transport = (url: URL, init: RequestInit) => Promise<Response>;
const maxBytes = 512 * 1024;

export class ShowcaseError extends Error {
  constructor(message: string, readonly notListed = false) {
    super(message);
  }
}

export function showcaseServerCode(code: string): ShowcaseProvider | undefined {
  return Object.hasOwn(serverCodes, code) ? serverCodes[code] : undefined;
}

export function showcaseTarget(role: Role, config: string | ShowcaseSettings = "0") {
  const uid = role.uid;
  const prefix = /^(?:18|[1-9])\d{8}$/u.test(uid) ? uid.slice(0, -8) : "";
  const region = uidRegions[prefix];
  const regionIndex = region === "prod_gf_cn" ? 0 : region === "prod_qd_cn" ? 1 : 2;
  const biz = regionIndex === 2 ? "hkrpg_global" : "hkrpg_cn";
  if (!region || (role.region && normalizeStarRailRegion(role.region) !== region) || (role.gameBiz && role.gameBiz !== biz)) {
    throw new ShowcaseError($t("panel-showcase.text_3b527fc569"));
  }
  const selector = typeof config === "string" ? config : config.selector;
  const choice = /^[0-5]{1,3}$/u.test(selector) ? selector[regionIndex] ?? selector[0]! : "";
  const provider = showcaseServerCode(choice);
  if (choice === "1") throw new ShowcaseError($t("panel-showcase.text_d1c8eb0a33"));
  if (!provider) throw new ShowcaseError($t("panel-showcase.text_ba5795a8d5"));
  const endpoint = provider === "custom" ? buildPublicServiceUrl(typeof config === "string" ? "" : config.url, uid) : undefined;
  if (provider === "custom" && !endpoint) throw new ShowcaseError($t("panel-showcase.text_ba5795a8d5"));
  const name = provider === "custom" ? normalizePublicServiceName(typeof config === "string" ? "" : config.name,
    showcaseProviderNames.custom) : undefined;
  const key = endpoint && createHash("sha256").update(endpoint.href).update("\0").update(name!).digest("hex");
  return { uid, region, provider, endpoint: endpoint?.href, name, key };
}

export function showcaseSourceName(source: { readonly provider: ShowcaseProvider; readonly name?: string } |
  Pick<PanelSnapshot, "source" | "showcaseName">) {
  const provider = "provider" in source ? source.provider : source.source;
  return provider === "custom" ? normalizePublicServiceName("name" in source ? source.name :
    "showcaseName" in source ? source.showcaseName : undefined, showcaseProviderNames.custom) :
    Object.hasOwn(showcaseProviderNames, provider) ? showcaseProviderNames[provider as ShowcaseProvider] : provider;
}

async function responseJson(response: Response) {
  if (!response.body) throw new ShowcaseError($t("panel-showcase.text_0c978e0112"));
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body.cancel().catch(() => undefined);
    throw new ShowcaseError($t("panel-showcase.text_e88ef73c7b"));
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, content = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new ShowcaseError($t("panel-showcase.text_e88ef73c7b"));
      content += decoder.decode(value, { stream: true });
    }
    return JSON.parse(content + decoder.decode()) as unknown;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function listed(value: unknown, max: number) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) throw new ShowcaseError($t("panel-showcase.text_4f6a42de0f"));
  return value;
}

function normalizeRelics(value: unknown, avocado: boolean) {
  const relics: Record<string, unknown> = {};
  for (const raw of listed(value, 6)) {
    const row = object(raw);
    const item = id(avocado ? row?.id : row?.tid), slot = whole(row?.type, 6);
    if (!item || !slot || Object.hasOwn(relics, slot)) throw new ShowcaseError($t("panel-showcase.text_0113a4a48f"));
    const attrIds = listed(avocado ? row?.sub_affix_id : row?.subAffixList, 4).flatMap(raw => {
      const sub = object(raw);
      const affix = id(avocado ? sub?.id : sub?.affixId), count = whole(sub?.cnt, 20), step = Number(sub?.step ?? 0);
      return affix && count !== undefined && Number.isInteger(step) && Math.abs(step) <= 50 ? [`${affix},${count},${step}`] : [];
    });
    relics[slot] = { id: item, level: whole(row?.level, 15), star: /^[3-6]\d{4}$/u.test(item) ? Number(item[0]) - 1 : undefined,
      mainId: id(avocado ? row?.main_affix_id : row?.mainAffixId), attrIds };
  }
  return relics;
}

function normalizeAvatar(input: unknown, provider: Exclude<ShowcaseProvider, "custom">) {
  const row = object(input);
  const original = id(row?.avatarId ?? row?.AvatarID), level = whole(row?.level ?? row?.Level, 80);
  if (!row || !/^[1-9]\d{3}$/u.test(original) || !level) throw new ShowcaseError($t("panel-showcase.text_a44b2217ef"));
  const avatarId = canonicalStarRailPanelCharacter(original, whole(row.enhancedId, 1) === 1);
  const avocado = provider === "avocado";
  const source = provider === "mihomo" ? "homo" : provider === "enka" ? "EnkaHSR" : "avocado.wiki";
  const talent: Record<string, number> = {}, trees: string[] = [];
  const points = new RegExp(`^1?${original}`);
  const skillRows = listed(avocado ? row.behaviorList : row.skillTreeList, 32);
  for (const raw of skillRows) {
    const item = object(raw);
    const point = id(avocado ? item?.id : item?.pointId), skill = whole(item?.level, 25);
    if (!point || !skill) continue;
    const key = skillKeys[point.replace(points, "")];
    if (key) talent[key] = skill;
    else trees.push(avatarId !== original && point.startsWith(`1${original}`) ? avatarId + point.slice(5) : point);
  }
  const equip = object(row.equipment);
  const equipId = id(avocado ? equip?.id : equip?.tid);
  return { original, id: avatarId, name: $t("panel-showcase.text_c4a7b73faf", { "avatarId": avatarId }), _source: source, level, promote: whole(row.promotion, 6), cons: whole(row.rank, 6) ?? 0, exCons: readStarRailExtraEidolon(row, original),
    weapon: equipId ? { id: equipId, level: whole(equip?.level, 80), promote: whole(equip?.promotion, 6), affix: whole(equip?.rank, 5) } : undefined,
    talent, trees: skillRows.length ? trees : undefined, artis: normalizeRelics(avocado ? row.relics : row.relicList, avocado) };
}

function matchesShowcaseRegion(value: unknown, expected: string) {
  if (value === undefined) return true;
  if (normalizeStarRailRegion(value) === expected) return true;
  if (typeof value !== "string") return false;
  const region = value.toUpperCase();
  if (region === "CN") return expected === "prod_gf_cn" || expected === "prod_qd_cn";
  const aliases: Readonly<Record<string, string>> = {
    USA: "prod_official_usa", US: "prod_official_usa", EU: "prod_official_eur",
    EUR: "prod_official_eur", ASIA: "prod_official_asia", CHT: "prod_official_cht",
  };
  return aliases[region] === expected;
}

function normalizeShowcase(input: unknown, target: ReturnType<typeof showcaseTarget>, started: Date): PanelSnapshot {
  const { uid, region, provider } = target;
  const root = object(input);
  if (provider === "custom" && typeof root?.status === "number") return normalizeMiaoShowcase(root, target, started);
  const format = provider === "custom" ? (object(root?.playerDetailInfo) ? "avocado" : "enka") : provider;
  const avocado = format === "avocado";
  const profile = object(avocado ? root?.playerDetailInfo : root?.detailInfo);
  const claimed = [root?.uid, profile?.uid].filter(value => value !== undefined);
  if (!profile) throw new ShowcaseError($t("panel-showcase.text_d96b3bfb80"), true);
  const regions = [root?.region, profile.region, root?.server, profile.server];
  if (!claimed.length || claimed.some(value => id(value) !== uid) || regions.some(value => !matchesShowcaseRegion(value, region))) {
    throw new ShowcaseError($t("panel-showcase.text_eda86548e9"));
  }
  const assistDetail = profile.assistAvatarDetail === undefined ? [] : Array.isArray(profile.assistAvatarDetail)
    ? listed(profile.assistAvatarDetail, 12) : [profile.assistAvatarDetail];
  const assist = avocado ? (profile.assistAvatar ? [profile.assistAvatar] : [])
    : provider === "custom" ? [...listed(profile.assistAvatarList, 12), ...assistDetail]
      : format === "enka" && assistDetail.length ? assistDetail : listed(profile.assistAvatarList, 12);
  const shown = profile.isDisplayAvatar === false ? [] : listed(avocado ? profile.displayAvatars : profile.avatarDetailList, 12);
  const display = new Map<string, ReturnType<typeof normalizeAvatar>>();
  for (const raw of [...assist, ...shown]) {
    const row = normalizeAvatar(raw, format);
    display.set(row.original, row);
  }
  const avatars = Object.fromEntries([...display.values()].map(row => [row.id, provider === "custom" ? { ...row, _source: "customSr" } : row]));
  const snapshot = readLegacyPanel(uid, { uid, avatars });
  if (!snapshot.avatars.length) throw new ShowcaseError($t("panel-showcase.text_fbf3ad7e7f"), true);
  return { ...snapshot, source: provider, updatedAt: started.toISOString(), showcaseTtl: Math.max(60, whole(root?.ttl, 86_400) ?? 60),
    ...(provider === "custom" ? { showcaseName: target.name, showcaseKey: target.key } : {}) };
}

function normalizeMiaoShowcase(root: Record<string, unknown>, target: ReturnType<typeof showcaseTarget>, started: Date): PanelSnapshot {
  const data = object(root.data);
  if (root.status !== 0 || !data) throw new ShowcaseError($t("panel-showcase.text_ce645452a0"));
  const claimed = [root.uid, data.uid].filter(value => value !== undefined);
  if (!claimed.length || claimed.some(value => id(value) !== target.uid) ||
      [root.region, data.region, root.server, data.server].some(value => !matchesShowcaseRegion(value, target.region))) {
    throw new ShowcaseError($t("panel-showcase.text_eda86548e9"));
  }
  const rows = Array.isArray(data.avatars) ? data.avatars : Object.values(object(data.avatars) ?? {});
  if (rows.length > 16) throw new ShowcaseError($t("panel-showcase.text_4f6a42de0f"));
  const avatars: Record<string, unknown> = {};
  for (const raw of rows) {
    const row = object(raw), avatar = id(row?.id);
    if (!row || !/^[1-9]\d{3}$/u.test(avatar) || Object.hasOwn(avatars, avatar)) throw new ShowcaseError($t("panel-showcase.text_a44b2217ef"));
    const talent: Record<string, number> = {}, trees: string[] = [];
    const points = new RegExp(`^1?${avatar}`);
    for (const [point, rawLevel] of Object.entries(object(row.talent) ?? {})) {
      const level = whole(rawLevel, 25);
      if (!level) continue;
      const key = Object.values(skillKeys).includes(point) ? point : skillKeys[point.replace(points, "")];
      if (key) talent[key] = level;
      else if (/^\d{7,8}$/u.test(point) && level === 1) trees.push(point);
    }
    const recordedTrees = listed(row.trees, 24).map(id).filter(Boolean);
    avatars[avatar] = { ...row, id: avatar, talent, trees: [...new Set([...trees, ...recordedTrees])], _source: "customSr" };
  }
  const snapshot = readLegacyPanel(target.uid, { uid: target.uid, avatars });
  if (!snapshot.avatars.length) throw new ShowcaseError($t("panel-showcase.text_fbf3ad7e7f"), true);
  const cacheSeconds = typeof data.cacheExpireAt === "number" && Number.isFinite(data.cacheExpireAt)
    ? Math.round(data.cacheExpireAt - started.getTime() / 1000) : undefined;
  return { ...snapshot, source: "custom", showcaseName: target.name, showcaseKey: target.key, updatedAt: started.toISOString(),
    showcaseTtl: Math.min(86_400, Math.max(60, cacheSeconds ?? whole(data.ttl, 86_400) ?? whole(root.ttl, 86_400) ?? 60)) };
}

export async function fetchStarRailShowcase(target: ReturnType<typeof showcaseTarget>, signal: AbortSignal,
  transport: Transport = fetch, started = new Date()): Promise<PanelSnapshot> {
  try {
    signal.throwIfAborted();
    const endpoint = target.provider === "custom" ? new URL(target.endpoint!) : new URL(target.uid, endpoints[target.provider]);
    const response = await transport(endpoint, {
      method: "GET", credentials: "omit", redirect: "error", headers: { Accept: "application/json", "User-Agent": "Lotus-Yunzai" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    });
    if (!response.ok || response.redirected || response.url && response.url !== endpoint.href) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 429) throw new ShowcaseError($t("panel-showcase.text_7f4ad197e7"));
      if (response.status === 404) throw new ShowcaseError($t("panel-showcase.text_41c3a4793b"), true);
      throw new ShowcaseError($t("panel-showcase.text_ce645452a0"));
    }
    signal.throwIfAborted();
    const result = normalizeShowcase(await responseJson(response), target, started);
    signal.throwIfAborted();
    return result;
  } catch (error) {
    if (signal.aborted || error instanceof ShowcaseError) throw error;
    throw new ShowcaseError($t("panel-showcase.text_9adcf00329"));
  }
}
