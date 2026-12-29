import { expect, test } from "bun:test";
import { normalizePanel, readLegacyPanel, type PanelAvatar } from "../panel-model.ts";
import { scoreStarRailRelics } from "../relic-score.ts";
import defaultValues from "../panel-theme/relic-values.json";

type MainRow = { base: number; step: number };
type Values = { starData: Record<string, { main: Record<string, MainRow>; sub?: Record<string, unknown> }>; [key: string]: unknown };
const values = defaultValues as unknown as Values;
const options = { name: "千冶•刃", abbr: "千冶刃", element: "火" };
const uid = "500000123";

function avatar(key: "hp" | "recharge", rarity = 5, level = 15): PanelAvatar {
  const value = values.starData[rarity]!.main[key]!;
  return normalizePanel(uid, [{ id: 1507, name: "千冶•刃", level: 80, rank: 0, relics: [{
    id: 63016, pos: 6, rarity, level,
    main_property: { property_type: key === "hp" ? 32 : 54, value: `${(value.base + value.step * level).toFixed(6)}%` },
    properties: [{ property_type: 52, value: "6.48%" }, { property_type: 53, value: "12.96%" }],
  }] }]).avatars[0]!;
}

function rate(panel: PanelAvatar, metadata?: Values) {
  return scoreStarRailRelics(panel, { ...options, ...(metadata ? { relicValues: metadata } : {}) })!;
}

function reference(part: ReturnType<typeof rate>["artis"][number]) {
  return (part as typeof part & { mainStatReference?: string }).mainStatReference;
}

test("Mortenax recharge rope earns the same valid main-stat contribution as its HP alternative", () => {
  const hp = rate(avatar("hp")), recharge = rate(avatar("recharge"));
  const left = hp.artis[6]!, right = recharge.artis[6]!;
  expect(left.mark).toBe("39.0");
  expect(right.mark).toBe(left.mark);
  expect(right.main._mark).toBeCloseTo(left.main._mark, 10);
  expect(right.main.mark).toBe(250);
  expect(right.mainFactor).toBe(1);
  expect(right.pMax).toBe(left.pMax);
  expect(right.attrs).toEqual(left.attrs);
  expect(reference(right)).toBe("hp");
  expect(reference(left)).toBeUndefined();
  expect(recharge.charWeight).toEqual(hp.charWeight);
});

test("calibration uses each actual rarity and level, including level zero", () => {
  for (const rarity of [2, 3, 4, 5]) {
    for (let level = 0; level <= rarity * 3; level++) {
      const hp = rate(avatar("hp", rarity, level)).artis[6]!;
      const recharge = rate(avatar("recharge", rarity, level)).artis[6]!;
      expect(recharge._mark).toBeCloseTo(hp._mark, 10);
      expect(recharge.main._mark).toBeCloseTo(hp.main._mark, 10);
      expect(reference(recharge)).toBe("hp");
    }
  }
});

test("legacy and official property shapes share the calibrated main-stat result", () => {
  const legacy = (key: "hp" | "recharge") => readLegacyPanel(uid, { uid, avatars: { "1507": {
    id: 1507, name: "千冶•刃", level: 80, promote: 6, cons: 0, _source: "mysPanelHSR",
    artis: { "6": { id: 63016, level: 15, star: 5, mainId: key === "hp" ? 3 : 2,
      attrIds: ["7,2,2", "8,2,2"] } },
  } } }).avatars[0]!;
  const hp = rate(legacy("hp")).artis[6]!, recharge = rate(legacy("recharge")).artis[6]!;
  expect(recharge.main.key).toBe("recharge");
  expect(recharge.main._mark).toBeCloseTo(hp.main._mark, 10);
  expect(recharge._mark).toBeCloseTo(hp._mark, 10);
  expect(recharge.attrs).toEqual(hp.attrs);
  expect(reference(recharge)).toBe("hp");
});

test("the selected metadata controls calibration instead of a fixed multiplier or builtin replacement", () => {
  const custom = structuredClone(values);
  custom.starData[5]!.main.hp = { base: 30, step: 2 };
  custom.starData[5]!.main.recharge = { base: 5, step: .5 };
  const hp = rate(avatar("hp", 5, 7), custom).artis[6]!;
  const recharge = rate(avatar("recharge", 5, 7), custom).artis[6]!;
  expect(hp.main._mark).toBeCloseTo(44 / 4.32 * 100 / 4 + .01, 10);
  expect(recharge.main._mark).toBeCloseTo(hp.main._mark, 10);
  expect(recharge._mark).toBeCloseTo(hp._mark, 10);
  expect(reference(recharge)).toBe("hp");
  expect(rate(avatar("recharge", 5, 7)).artis[6]!.main._mark).not.toBeCloseTo(recharge.main._mark, 3);
  const small = rate(avatar("recharge", 2, 0)).artis[6]!;
  const raw = values.starData[2]!.main.recharge!.base / 3.11 * 100 / 4;
  expect(small.main._mark - .01).not.toBeCloseTo(raw * 1.6, 3);
});

test("missing or invalid calibration inputs preserve the existing uncalibrated score", () => {
  const cases: { panel: PanelAvatar; metadata?: Values }[] = [];
  for (const missing of ["hp", "recharge"]) {
    const metadata = structuredClone(values);
    delete metadata.starData[5]!.main[missing];
    cases.push({ panel: avatar("recharge"), metadata });
  }
  for (const invalid of [NaN, Infinity, -1]) {
    const metadata = structuredClone(values);
    metadata.starData[5]!.main.hp!.base = invalid;
    cases.push({ panel: avatar("recharge"), metadata });
  }
  for (const key of ["hp", "recharge"]) {
    const metadata = structuredClone(values);
    metadata.starData[5]!.main[key] = { base: 0, step: 0 };
    cases.push({ panel: avatar("recharge"), metadata });
  }
  const noStar = structuredClone(values);
  delete noStar.starData[5];
  cases.push({ panel: avatar("recharge"), metadata: noStar });
  for (const level of [undefined, -1, 1.5, 16, Infinity]) {
    const panel = avatar("recharge");
    panel.relics[0]!.level = level;
    cases.push({ panel });
  }
  const noRarity = avatar("recharge");
  noRarity.relics[0]!.rarity = undefined;
  cases.push({ panel: noRarity });
  for (const { panel, metadata } of cases) {
    // Same preset with another valid ID disables only the character-local calibration.
    const control = rate({ ...panel, id: "1508" }, metadata).artis[6]!;
    const actual = rate(panel, metadata).artis[6]!;
    expect(reference(actual)).toBeUndefined();
    expect(actual.main).toEqual(control.main);
    expect(actual._mark).toBeCloseTo(control._mark, 10);
  }
});

test("other characters and non-rope positions keep their existing main-stat rules", () => {
  const ordinary = { ...avatar("recharge"), id: "1205", name: "刃" };
  const ordinaryScore = scoreStarRailRelics(ordinary, { name: "刃", abbr: "刃", element: "风" })!.artis[6]!;
  const meta = values.starData[5]!.main.recharge!;
  expect(ordinaryScore.main._mark).toBeCloseTo((meta.base + meta.step * 15) / 3.11 * 50 / 4 + .01, 10);
  expect(reference(ordinaryScore)).toBeUndefined();
  const boot = avatar("recharge");
  boot.relics[0]!.slot = 4;
  const bootScore = rate(boot).artis[4]!;
  expect(bootScore.main._mark).toBeCloseTo((meta.base + meta.step * 15) / 3.11 * 100 / 4 + .01, 10);
  expect(reference(bootScore)).toBeUndefined();
  const anotherId = rate({ ...avatar("recharge"), id: "1508" }).artis[6]!;
  expect(reference(anotherId)).toBeUndefined();
  expect(anotherId.mark).toBe("33.4");
});

test("calibration neither invents an energy substat benefit nor changes score caps", () => {
  const plain = avatar("recharge"), invented = structuredClone(plain);
  invented.relics[0]!.subs.push({ key: "recharge", value: "3.11%" });
  const base = rate(plain), actual = rate(invented);
  const sub = actual.artis[6]!.attrs.find(item => item.key === "recharge")!;
  expect(sub._mark).toBeCloseTo(100, 10);
  expect(actual.charCfg.attrs.recharge!.mark).toBeCloseTo(100 / 3.11, 10);
  const controlBase = rate({ ...plain, id: "1508" }), controlInvented = rate({ ...invented, id: "1508" });
  expect(actual.artis[6]!._mark - base.artis[6]!._mark)
    .toBeCloseTo(controlInvented.artis[6]!._mark - controlBase.artis[6]!._mark, 10);
  const capped = avatar("recharge");
  capped.relics[0]!.subs = [{ key: "cpct", value: "999%" }, { key: "cdmg", value: "999%" }];
  expect(rate(capped).artis[6]!._mark).toBe(70);
});

test("a wrong-element orb retains its historical displayed main mark and actual penalty", () => {
  const panel = avatar("hp");
  panel.relics[0]!.slot = 5;
  panel.relics[0]!.main = { key: "ice", value: "38.88%" };
  const wrong = rate(panel).artis[5]!;
  expect(wrong.mainFactor).toBe(.5);
  expect(wrong.main._mark).toBeCloseTo(78.1456541398714, 10);
  expect(wrong.main.mark).toBe(78);
  expect(reference(wrong)).toBeUndefined();
});
