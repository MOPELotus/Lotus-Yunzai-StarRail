import { createTranslator as createTextTranslator } from "../../packages/i18n/index.ts";
import messageCatalog from "./i18n/zh-CN.json";
const $t = createTextTranslator("starrail", messageCatalog.messages);
import { gameCommandProfileId, MAX_PROFILE_ID } from "@lotus-yunzai/account";
import { canonicalStarRailPanelCharacter, text } from "./panel-model.ts";
import panelCharacterNames from "./challenge-character-names.json";
import { alias as panelAliases, abbr as panelAbbr } from "./panel-theme/character-alias.ts";

const spellings = /^(?:#?(?:崩坏星穹铁道|星穹铁道|星穹|星铁|星轨|穹轨|崩铁|铁道)|\*+)\s*(?:队伍伤害|队伤|伤害)(详情|过程|全图)?/u;

export function parseStarRailTeamDamage(message: string) {
  const prefix = spellings.exec(message);
  if (!prefix) return;
  let body = message.slice(prefix[0].length);
  const enemyChoices = [...body.matchAll(/(?:^|\s)(敌人[:：])([^\s]*)/gu)];
  const enemyChoice: { readonly enemyId?: string; readonly enemyChoiceInvalid?: true } = enemyChoices.length
    ? enemyChoices.length === 1 && /^[a-z0-9][a-z0-9_-]{0,63}$/u.test(enemyChoices[0]![2]!)
      ? { enemyId: enemyChoices[0]![2]! } : { enemyChoiceInvalid: true }
    : {};
  if (enemyChoices.length) body = body.replace(/(?:^|\s)敌人[:：][^\s]*/gu, " ").trimEnd();
  const front = /^(\d+)(?!\d)/u.exec(body);
  const back = front || /(?:lv|等级)\s*\d+$/iu.test(body) ? undefined
    : /(?:\s*档案\s*|(?<![a-zA-Z.\d])\s*)([1-9]\d{0,2})$/u.exec(body);
  const profileId = gameCommandProfileId("sr", front?.[1] ?? back?.[1]);
  if (profileId < 1 || profileId > MAX_PROFILE_ID) return { profileId, detail: false, cycle: 5, enemies: 3, roles: [], uid: "", ...enemyChoice };
  if (front) body = body.slice(front[0].length);
  if (back) body = body.slice(0, back.index);
  const explicit = /^\s+([1-9]\d{7,9})(?!\d)/u.exec(body);
  if (explicit) body = body.slice(explicit[0].length);
  const round = /(?:轮次|轮|cycle)\s*(\d{1,2})|(\d{1,2})(?:轮|T)/giu;
  const enemy = /([135])\s*(?:怪|目标|敌)/gu;
  const cycles = round.exec(body);
  const enemies = Number(enemy.exec(body)?.[1] ?? 3);
  const roles = body.replaceAll(round, " ").replaceAll(enemy, " ").split(/[\s,，、。|｜]+/u).filter(Boolean);
  return { profileId, detail: !!prefix[1], cycle: Math.min(20, Math.max(1, Number(cycles?.[1] ?? cycles?.[2] ?? 5))),
    enemies, roles, uid: explicit?.[1] ?? "", ...enemyChoice };
}

export type TeamDamageCommand = NonNullable<ReturnType<typeof parseStarRailTeamDamage>>;
type Json = Record<string, unknown>;
const aliases = new Map<string, string[]>([
  ["飞托阮同", ["飞霄", "托帕", "阮梅", "同谐主"]],
  ["飞托阮主", ["飞霄", "托帕", "阮梅", "同谐主"]],
  ["飞霄追击", ["飞霄", "托帕", "阮梅", "同谐主"]],
  ["追击队", ["飞霄", "托帕", "阮梅", "同谐主"]],
  ["黄泉队", ["黄泉", "椒丘", "砂金", "佩拉"]],
  ["黄椒砂佩", ["黄泉", "椒丘", "砂金", "佩拉"]],
  ["黑塔队", ["大黑塔", "翡翠", "阮梅", "藿藿"]],
]);
const roleKey = (input: string) => input.normalize("NFKC").toLowerCase().replace(/[\s·•・.。&_\-—/\\|:,、()[\]【】「」『』]/gu, "");
const roleAliases = new Map(Object.entries({
  "开拓者·同谐": ["同谐主", $t("team-damage-model.text_bb9aebc7c1"), $t("team-damage-model.text_92d758d0d0"), $t("team-damage-model.text_3faaedafda"), $t("team-damage-model.text_6365b92696")],
  "开拓者·记忆": ["记忆主", $t("team-damage-model.text_0af75fa9ce"), $t("team-damage-model.text_595c0d1d3d")],
  "开拓者·毁灭": ["毁灭主", $t("team-damage-model.text_d81fa6cc35"), $t("team-damage-model.text_6df1de01b8")],
  "开拓者·存护": ["存护主", $t("team-damage-model.text_6a4b997356"), $t("team-damage-model.text_1d3d3fb6c4")],
  "开拓者·虚无": ["虚无主", $t("team-damage-model.text_e7898fecdc")],
  "开拓者·巡猎": ["巡猎主", $t("team-damage-model.text_5b2521b934")],
  "阮•梅": ["阮梅", $t("team-damage-model.text_f65e01184f")],
  "托帕&账账": ["托帕", $t("team-damage-model.text_965439114f"), $t("team-damage-model.text_5e908c3bdd"), $t("team-damage-model.text_6f7975354a")],
  "银狼LV.999": ["银狼lv999", $t("team-damage-model.text_835a9e65d2"), $t("team-damage-model.text_18e870ed04"), $t("team-damage-model.text_79b7a20aa0")],
  "千冶•刃": ["千冶刃", $t("team-damage-model.text_0896f4e577")],
}).map(([name, names]) => [roleKey(name), names]));

export interface TeamRole extends Json {
  item_id: string | number;
  nick_name?: string;
  name?: string;
  element?: string;
  path?: string;
  hasLegacy?: boolean;
  enhancementRequested?: boolean;
}

const panelNames: Readonly<Record<string, string>> = panelCharacterNames;
const knownAliases: Readonly<Record<string, string>> = panelAliases;
const shortNames: Readonly<Record<string, string>> = panelAbbr;

function teamRoleCatalogName(role: TeamRole) {
  return text(role.nick_name) || text(role.name) || String(role.item_id);
}

export function teamRoleName(role: TeamRole) {
  return String(role.item_id) === "1224" ? panelNames["1224"]! : teamRoleCatalogName(role);
}

export class TeamDamageError extends Error {}

export function resolveTeamDamageRoles(tokens: readonly string[], catalog: readonly TeamRole[], {
  customAliases, ownedIds = [],
}: { readonly customAliases?: ReadonlyMap<string, string>; readonly ownedIds?: readonly string[] } = {}) {
  const entries = new Map<string, TeamRole>();
  const owned = new Set(ownedIds);
  for (const role of [...catalog].sort((a, b) =>
    Number(owned.has(String(b.item_id))) - Number(owned.has(String(a.item_id))) || Number(b.item_id) - Number(a.item_id))) {
    const id = String(role.item_id);
    const name = teamRoleCatalogName(role);
    const panelName = panelNames[id] ?? name;
    const enhanced = canonicalStarRailPanelCharacter(id, true);
    const aliases = [name, text(role.name), id, panelName, shortNames[panelName] ?? "",
      ...(knownAliases[panelName]?.split(",") ?? []), ...(roleAliases.get(roleKey(name)) ?? [])];

    if (/[&＆]/u.test(name)) aliases.push(name.split(/[&＆]/u)[0]!, name.replace(/[&＆]/u, "和"), name.replace(/[&＆]/u, "与"));
    const trailblazer = name.match(/^开拓者[·•.・]?(.*)$/u)?.[1];
    if (trailblazer) {
      aliases.push($t("team-damage-model.text_2fa2f417ac", { "trailblazer": trailblazer }), $t("team-damage-model.text_79a225f323", { "trailblazer": trailblazer }));
      if (/^80(?:0[1-9]|10)$/u.test(String(role.item_id))) aliases.push($t("team-damage-model.text_a919c4c33c", { "trailblazer": trailblazer, "value2": Number(role.item_id) % 2 ? $t("team-damage-model.text_4e79758a99") : $t("team-damage-model.text_0ab4610b92") }));
    }
    for (const term of aliases.map(roleKey)) if (term && !entries.has(term)) entries.set(term, role);
    if (enhanced !== id) {
      const selected = { ...role, enhancementRequested: true };
      for (const alias of [enhanced, `${name}Pro`, $t("team-damage-model.text_9d0092844b", { "name": name }), $t("team-damage-model.text_fba705dda0", { "name": name }), $t("team-damage-model.text_f324fffdc0", { "name": name })]) {
        const key = roleKey(alias);
        if (!entries.has(key)) entries.set(key, selected);
      }
    }
  }
  for (const [alias, canonical] of customAliases ?? []) {
    const key = roleKey(alias);
    const role = entries.get(roleKey(canonical));
    if (key && !entries.has(key) && role) entries.set(key, role);
  }
  const terms = [...entries.keys()].sort((a, b) => b.length - a.length);
  const expanded = tokens.length === 1 ? aliases.get(roleKey(tokens[0]!)) ?? tokens : tokens;
  const selected: TeamRole[] = [];
  for (const token of expanded) {
    if (selected.length === 4) break;
    let remaining = roleKey(token);
    const segmented: TeamRole[] = [];
    while (remaining) {
      const term = terms.find(candidate => remaining.startsWith(candidate));
      if (!term) throw new TeamDamageError($t("team-damage-model.text_924f0e9b32", { "value1": text(token, 30) }));
      segmented.push(entries.get(term)!);
      remaining = remaining.slice(term.length);
    }
    selected.push(...segmented.slice(0, 4 - selected.length));
  }
  if (!selected.length) throw new TeamDamageError($t("team-damage-model.text_0a6ba292fe"));
  const characterIds = selected.map(role => {
    const id = String(role.item_id);
    if (/^80(?:0[1-9]|10)$/u.test(id)) return "trailblazer";
    return id === "1224" ? "1001" : id;
  });
  if (new Set(characterIds).size !== selected.length) throw new TeamDamageError($t("team-damage-model.text_6f0b030a7a"));
  return selected;
}
