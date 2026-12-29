import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { findPanelAvatar, scorePanelAvatarRelics } from "../panel-card.ts";
import { normalizePanel, parsePanelCommand, type PanelAvatar } from "../panel-model.ts";
import { scoreStarRailRelics } from "../relic-score.ts";

const character = { id: 1507, name: "千冶•刃", elem: "火", baseAttr: { hp: 1358.28, atk: 543.31, def: 485.1 } };
const theme: Parameters<typeof findPanelAvatar>[2] = {
  root: fileURLToPath(new URL("./nonexistent-mortenax-theme", import.meta.url)),
  defaultStyle: false, characters: { "1507": character }, weapons: {},
  relicById: new Map(), relicSets: new Map(), relicValues: {}, customAliases: new Map(),
};

function avatar(slot: number, propertyType: number, value: string, name = "千冶•刃"): PanelAvatar {
  return normalizePanel("500000123", [{ id: 1507, name, level: 80, rank: 0,
    relics: [{ id: slot === 6 ? 63016 : 61020 + slot, pos: slot, rarity: 5, level: 15,
      main_property: { property_type: propertyType, value },
      properties: [
        { property_type: 52, value: "6.48%" }, { property_type: 53, value: "12.96%" },
        { property_type: 34, value: "5.4%" }, { property_type: 57, value: "4.32%" },
      ],
    }],
  }]).avatars[0]!;
}

const options = { name: "千冶•刃", abbr: "千冶刃", element: "火" };

test("Mortenax Blade aliases reach the canonical 1507 scoring preset", async () => {
  const panel = avatar(4, 51, "25.03", "千冶刃");
  const command = parsePanelCommand("*千冶刃遗器");
  expect(command).toMatchObject({ type: "relics", name: "千冶刃" });
  for (const name of ["千冶•刃", "千冶刃", "SP刃", "mortenaxblade", "1507"]) {
    const selected = findPanelAvatar([panel], name, theme)!;
    expect(selected.id).toBe("1507");
    const { name: canonical, score } = await scorePanelAvatarRelics(selected, theme, character);
    expect(canonical).toBe("千冶•刃");
    expect(score?.charWeight).toMatchObject({ hp: 100, speed: 100, recharge: 100, cpct: 100, cdmg: 100 });
    expect(score?.artis[4]?.mainFactor).toBe(1);
  }
});

test("both viable boot and rope main stats retain meaningful scores with identical substats", () => {
  const samples = [
    { slot: 4, type: 32, value: "43.2%", key: "hp", mark: "40.0" },
    { slot: 4, type: 51, value: "25.03", key: "speed", mark: "39.4" },
    { slot: 6, type: 32, value: "43.2%", key: "hp", mark: "39.0" },
    { slot: 6, type: 54, value: "19.44%", key: "recharge", mark: "39.0" },
  ];
  for (const sample of samples) {
    const result = scoreStarRailRelics(avatar(sample.slot, sample.type, sample.value), options)!;
    expect(result.incomplete).toBe(0);
    expect(result.artis[sample.slot]).toMatchObject({ main: { key: sample.key }, mainFactor: 1, mark: sample.mark });
  }
});

test("speed substats use the same full weight without changing HP or critical weights", () => {
  const panel = avatar(1, 27, "706");
  panel.relics[0]!.subs[2] = { key: "speed", value: "2.6" };
  const result = scoreStarRailRelics(panel, options)!;
  expect(result.charWeight).toMatchObject({ hp: 100, speed: 100, recharge: 100, cpct: 100, cdmg: 100, dmg: 50 });
  expect(result.artis[1]?.attrs.find(stat => stat.key === "speed")?._mark).toBe(100);
});

test("ordinary Blade and Tribbie speed-dependent presets remain separate", () => {
  const ordinary = { ...avatar(4, 51, "25.03"), id: "1205", name: "刃" };
  expect(scoreStarRailRelics(ordinary, { name: "刃", abbr: "刃", element: "风" })?.charWeight)
    .toMatchObject({ hp: 100, atk: 50, speed: 100, recharge: 50, dmg: 100 });
  const tribbie = { ...ordinary, id: "1403", name: "缇宝" };
  const base = { name: "缇宝", abbr: "缇宝", element: "量子" };
  expect(scoreStarRailRelics(tribbie, { ...base, speed: 109 })?.charWeight.speed).toBeUndefined();
  expect(scoreStarRailRelics(tribbie, { ...base, speed: 110 })?.charWeight.speed).toBe(100);
});

test("an orb with the wrong element still receives the existing main-stat penalty", () => {
  const panel = avatar(5, 14, "38.88%");
  const correct = scoreStarRailRelics(panel, options)!.artis[5]!;
  const wrong = scoreStarRailRelics(panel, { ...options, element: "风" })!.artis[5]!;
  expect(correct.mainFactor).toBe(.75);
  expect(wrong.mainFactor).toBe(.5);
  expect(wrong._mark).toBeLessThan(correct._mark);
});
