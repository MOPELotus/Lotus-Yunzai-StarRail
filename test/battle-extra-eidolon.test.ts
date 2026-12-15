import { expect, test } from "bun:test";
import { normalizeStarRailChallenge, parseChallengeQuery } from "../challenge-model.ts";
import { makeRogueCard, parseStarRailRogue } from "../rogue-model.ts";

test("battle and rogue snapshots preserve extra eidolons independently of ordinary rank", () => {
  const avatars = [{ id: 1204, rank: 2, ex_ranks: [{ id: 120401 }] },
    { id: 1308, rank: 0, exCons: 0, ex_ranks: [{ id: 130801 }] }, { id: 1213, rank: 6 }];
  for (const kind of ["hall", "story", "boss"] as const) {
    const command = { hall: "*混沌", story: "*虚构", boss: "*末日" }[kind];
    const result = normalizeStarRailChallenge([{ kind, schedule: "1", simple: false,
      data: { all_floor_detail: [{ maze_id: 112, name: "fixture", node_1: { avatars } }] } }],
      parseChallengeQuery(command)!, () => undefined)[0]!;
    expect(result.floors[0]!.nodes[0]!.avatars.map(a => [a.rank, a.exCons])).toEqual([[2, 1], [0, 0], [6, 0]]);
  }
  const peak = normalizeStarRailChallenge([{ kind: "peak", schedule: "3", simple: false,
    data: { challenge_peak_records: [{ boss_record: { avatars }, mob_infos: [{ maze_id: 1 }], mob_records: [{ maze_id: 1, avatars }] }] } }],
    parseChallengeQuery("*异相仲裁")!, () => undefined)[0]!;
  expect(peak.peak[0]!.boss!.avatars.map(a => a.exCons)).toEqual([1, 0, 0]);
  expect(peak.peak[0]!.mobs[0]!.avatars.map(a => a.exCons)).toEqual([1, 0, 0]);
  const rogue = makeRogueCard("100000001", { current_record: { records: [{ final_lineup: avatars }] } }, parseStarRailRogue("*模拟宇宙")!);
  expect("card" in rogue).toBe(true);
  if ("card" in rogue) expect(rogue.card.records.flatMap(r => r.sections.flatMap(s => s.tiles ?? [])).map(a => a.exCons)).toEqual([1, 0, 0]);
  expect(avatars[0]).not.toHaveProperty("exCons");
});
