import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfileStore } from "../../../packages/account/index.ts";
import { createStarRailTeamDamageQuery } from "../team-damage-command.ts";
import { parseStarRailTeamDamage } from "../team-damage-model.ts";
import { calculateTeamDamage, type TeamBattleResult } from "../team-damage-runtime.ts";
import example from "../team-engine/native/enemy/fixtures/example.json";

test("enemy model parameters preserve legacy profile parsing and never turn an id suffix into a profile", () => {
  const plain = parseStarRailTeamDamage("*队伍伤害详情 飞霄 1怪 3轮")!;
  expect(plain).not.toHaveProperty("enemyId");
  for (const colon of [":", "："]) {
    expect(parseStarRailTeamDamage(`*队伍伤害详情 飞霄 1怪 3轮 敌人${colon}boss-3`)).toEqual({ ...plain, enemyId: "boss-3" });
    expect(parseStarRailTeamDamage(`*队伍伤害详情2 飞霄 1怪 3轮 敌人${colon}boss-3`))
      .toMatchObject({ profileId: 2, enemyId: "boss-3", roles: ["飞霄"] });
    expect(parseStarRailTeamDamage(`*队伍伤害详情 飞霄 1怪 3轮 档案2 敌人${colon}boss-3`))
      .toMatchObject({ profileId: 2, enemyId: "boss-3", roles: ["飞霄"] });
    expect(parseStarRailTeamDamage(`*队伍伤害详情 飞霄 1怪 3轮 敌人${colon}boss-3 档案2`))
      .toMatchObject({ profileId: 2, enemyId: "boss-3", roles: ["飞霄"] });
  }
  for (const suffix of ["敌人:", "敌人:../other", "敌人:https://fixture.invalid/model", "敌人:a.js", "敌人:a 敌人:b",
    "敌人:a 敌人：b", `敌人:${"x".repeat(65)}`, "敌人:UPPER", "敌人:foo/bar"]) {
    expect(parseStarRailTeamDamage(`*队伤 飞霄 ${suffix}`)).toMatchObject({ enemyChoiceInvalid: true });
  }
});

async function fixture(run: (value: {
  root: string; directory: string; profiles: ReturnType<typeof createProfileStore>;
  theme: { root: string; defaultStyle: boolean; characters: {}; weapons: {}; relicById: Map<string, never>;
    relicSets: Map<string, never>; relicValues: {}; customAliases: Map<string, string> };
}) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "lotus-sr-enemy-command-"));
  const users = join(root, "users"), directory = join(root, "enemy-abilities");
  await mkdir(users); await mkdir(directory);
  await writeFile(join(users, "42.yaml"), Bun.YAML.stringify({ user: { qq: "42" }, profile: { id: 1 },
    account: { stuid: "77", ltuid: "77", stoken: "synthetic-token", cookie: "ltuid=77;cookie_token=synthetic",
      current_uid: { sr: "100000731" }, game_roles: { sr: [{ uid: "100000731", game_biz: "hkrpg_cn", region: "prod_gf_cn", is_chosen: true }] } } }));
  try { await run({ root, directory, profiles: createProfileStore(users), theme: {
    root, defaultStyle: false, characters: {}, weapons: {}, relicById: new Map<string, never>(), relicSets: new Map<string, never>(), relicValues: {}, customAliases: new Map<string, string>(),
  } }); } finally { await rm(root, { recursive: true, force: true }); }
}

const context = () => ({ user_id: 42, message_type: "private", privateCredentialSignal: new AbortController().signal });

test("parsed user choice reaches the actual worker and encounter, changes damage, and default calls remain unchanged", () => fixture(async f => {
  const selected = structuredClone(example);
  selected.enemy.base_stats.hp = 1e9;
  const tasks = (selected.sources.abilities.TrainingStrike.OnStart[0]!.TaskList as Record<string, unknown>[])[1]!.SuccessTaskList as Record<string, unknown>[];
  tasks.find(row => row.$type === "RPG.GameCore.AddModifier")!.TargetType = { $type: "RPG.GameCore.TargetAlias", Alias: "Caster" };
  const withoutTask = structuredClone(selected);
  const branch = (withoutTask.sources.abilities.TrainingStrike.OnStart[0]!.TaskList as Record<string, unknown>[])[1]!;
  branch.SuccessTaskList = (branch.SuccessTaskList as Record<string, unknown>[]).filter(row => row.$type !== "RPG.GameCore.AddModifier");
  expect(withoutTask.enemy).toEqual(selected.enemy);
  await writeFile(join(f.directory, "fixture-3.json"), JSON.stringify(selected));
  await writeFile(join(f.directory, "without-task.json"), JSON.stringify(withoutTask));
  const calculated: Array<{ result: TeamBattleResult; argumentCount: number; selected: boolean }> = [];
  const reports: unknown[] = [];
  const query = createStarRailTeamDamageQuery(f.profiles, async () => undefined, new AbortController().signal, {
    enemyAbilityDirectory: f.directory, theme: async () => f.theme,
    calculate: async (...args) => {
      const result = await calculateTeamDamage(...args);
      calculated.push({ result, argumentCount: args.length, selected: args[4]?.enemyAbility !== undefined });
      return result;
    },
    render: async report => { reports.push(report); throw Error("synthetic render unavailable"); },
  });
  const plain = parseStarRailTeamDamage("*队伍伤害详情 飞霄 1怪 3轮")!;
  const chosen = parseStarRailTeamDamage("*队伍伤害详情 飞霄 1怪 3轮 敌人:fixture-3")!;
  const original = await query(context(), plain);
  const changed = await query(context(), chosen);
  await query(context(), parseStarRailTeamDamage("*队伍伤害详情 飞霄 1怪 3轮 敌人:without-task")!);
  const repeated = await query(context(), plain);
  expect(calculated).toHaveLength(4);
  expect(calculated.map(row => row.argumentCount)).toEqual([4, 5, 5, 4]);
  expect(calculated.map(row => row.selected)).toEqual([false, true, true, false]);
  expect(calculated[1]!.result.total).toBeGreaterThan(calculated[2]!.result.total);
  expect(calculated[3]!.result).toEqual(calculated[0]!.result);
  expect(repeated).toBe(original);
  expect(changed).toContain("fixture-3");
  expect(changed).not.toBe(original);
  expect(changed).not.toContain("固定假人");
  expect(original).toContain("固定假人");
  expect(reports).toHaveLength(4);
  expect(reports[0]).not.toHaveProperty("customEnemyId");
  expect(reports[1]).toMatchObject({ customEnemyId: "fixture-3" });
  expect(reports[2]).toMatchObject({ customEnemyId: "without-task" });
  expect(reports[3]).not.toHaveProperty("customEnemyId");
}), 15_000);

test("invalid, missing and unsupported choices reject the command without dispatching a default worker", () => fixture(async f => {
  let calculations = 0;
  const rejected = structuredClone(example);
  rejected.sources.abilities.TrainingStrike.OnStart.push({ $type: "RPG.GameCore.UnknownMechanism" } as never);
  await writeFile(join(f.directory, "unsupported.json"), JSON.stringify(rejected));
  await writeFile(join(f.directory, "broken.json"), "{");
  const query = createStarRailTeamDamageQuery(f.profiles, async () => undefined, new AbortController().signal, {
    enemyAbilityDirectory: f.directory, theme: async () => f.theme,
    calculate: async () => { calculations++; throw Error("must not reach worker"); }, render: async () => { throw Error("synthetic render unavailable"); },
  });
  for (const parameter of ["敌人:../bad", "敌人:", "敌人:a 敌人:b", "敌人:missing", "敌人:unsupported", "敌人:broken"]) {
    const outcome = await query(context(), parseStarRailTeamDamage(`*队伤 飞霄 ${parameter}`)!);
    expect(typeof outcome).toBe("string");
    expect(outcome).not.toContain("team-damage-command.enemy-ability.");
  }
  expect(calculations).toBe(0);
}));
