import type { PanelAvatar } from "./panel-model.ts";
import { readManagedRelicAttributes } from "./panel-attributes.ts";
import defaults from "./panel-theme/relic-values.json";
type Json = Record<string, any>;
// Reconstruct Miao's public game-only calculation snapshot, never an account file.
export function starRailArkProfile(avatar: PanelAvatar, metadata: Json = defaults) {
  const artis: Json = {};
  for (const part of avatar.relics) {
    let mainId = part.legacyMainId, attrIds = part.legacySubIds;
    if (!mainId) {
      const attrs = readManagedRelicAttributes(part, metadata);
      if (!attrs) return;
      mainId = Object.entries(metadata.mainIdx[part.slot] ?? {}).find(([, key]) => key === attrs.main.key)?.[0];
      const tiers = metadata.starData[part.rarity!]?.sub ?? {};
      attrIds = attrs.sub.map((attr, i) => {
        const entry = Object.entries(tiers).find(([, value]) => (value as Json).key === attr.key);
        if (!entry) return "";
        const cfg = entry[1] as Json;
        const rolls = attr.key === "speed" ? Math.floor(attr.value / cfg.base) || 1 : part.subs[i]?.times;
        if (!rolls) return "";
        const steps = Math.round((attr.value - rolls * cfg.base) / cfg.step);
        return `${entry[0]},${rolls},${steps}`;
      });
    }
    if (!mainId || !attrIds || attrIds.some(value => !/^\d+,\d+,-?\d+$/.test(value))) return;
    artis[part.slot] = { id: Number(part.id), level: part.level, star: part.rarity, mainId, attrIds };
  }
  const level = avatar.level;
  const promote = avatar.legacy?.promote ?? (level === 80 ? 6 : level !== undefined && level < 20 ? 0 : level !== undefined && level % 10 !== 0 ? Math.min(6, Math.max(0, Math.ceil((level - 20) / 10))) : undefined);
  if (!avatar.cone || !Object.keys(artis).length || promote === undefined) return;
  return { id: Number(avatar.id), name: avatar.name, level: avatar.level, promote, cons: avatar.rank ?? 0,
    weapon: { id: Number(avatar.cone.id), name: avatar.cone.name, level: avatar.cone.level, promote: avatar.cone.promote, affix: avatar.cone.rank },
    talent: Object.fromEntries(avatar.skills.map(skill => [skill.key, skill.original ?? skill.level])), trees: avatar.traces.filter(trace => trace.active).map(trace => Number(trace.id)), artis };
}
