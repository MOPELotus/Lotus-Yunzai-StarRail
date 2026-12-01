import { expect, test } from "bun:test";
import { readLegacyPanel } from "../panel-model.ts";
import { starRailArkProfile } from "../ark-profile.ts";
import { readLegacyRelicAttributes } from "../panel-attributes.ts";
import defaults from "../panel-theme/relic-values.json";
const source = { uid: "100000001", avatars: { 1102: { id: 1102, name: "希儿", level: 80, promote: 6, cons: 0, _source: "enka", talent: { a: 6, e: 10, q: 10, t: 10 }, trees: [], weapon: { id: 23001, level: 80, promote: 6, affix: 1 }, artis: { 1: { id: 61011, level: 15, star: 5, mainId: 1, attrIds: ["7,2,1"] } } } } };
test("Star Rail Ark payload retains raw promotions, original skill levels and discrete relic rolls", () => {
 const avatar = readLegacyPanel(source.uid, source).avatars[0]!;
 const profile = starRailArkProfile(avatar)!;
 expect(profile).toMatchObject({ id: 1102, promote: 6, cons: 0, weapon: { id: 23001, affix: 1 }, talent: { q: 10 }, artis: { 1: { mainId: "1", attrIds: ["7,2,1"] } } });
 const attrs = readLegacyRelicAttributes(avatar.relics[0]!, defaults)!;
 const rename = (key: string) => key === "hpPlus" ? "hp" : key === "atkPlus" ? "atk" : key === "defPlus" ? "def" : key;
 const managed = { ...avatar, relics: [{ ...avatar.relics[0]!, legacyMainId: undefined, legacySubIds: undefined, main: { key: rename(attrs.main.key), value: String(attrs.main.value) }, subs: attrs.sub.map(row => ({ key: rename(row.key), value: String(row.value), times: row.rolls })) }] };
 expect(starRailArkProfile(managed)?.artis[1]).toMatchObject({ mainId: "1", attrIds: ["7,2,1"] });
 expect(starRailArkProfile({ ...avatar, skills: [{ key: "q", level: 12, original: 10, icon: "" }] })?.talent.q).toBe(10);
 expect(starRailArkProfile({ ...avatar, level: 70, legacy: undefined })).toBeUndefined();
});
