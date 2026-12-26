import { expect, test } from "bun:test";
import example from "./fixtures/example.json";
import { compileDynamicValue, compileEnemyAbility, dynamicValueHash } from "./ability.ts";
import { compileEnemyPolicy } from "./policy.ts";
import { compileEncounter } from "../compile/encounter.ts";
import { TemplateLibrary } from "../compile/library.ts";
import { nativeMechanics } from "../mechanics/index.ts";
import { BattleRunner } from "../runner/runner.ts";
import type { RuleValues } from "../rules/rulebook.ts";
import { compileWorkerBuild } from "../worker-build.ts";
import { calculateTeamDamage } from "../../../team-damage-runtime.ts";

const fixed = (Value: number) => ({ IsDynamic: false, FixedValue: { Value } });
const dynamic = (OpCodes: string, DynamicHashes: number[], FixedValues: { Value: number }[] = []) =>
  ({ IsDynamic: true, PostfixExpr: { OpCodes, DynamicHashes, FixedValues } });

test("postfix instructions bind source slots, arithmetic, equality and negation without executing code", () => {
  expect(compileDynamicValue(dynamic("AQAAAAQR", [123], [{ Value: .1 }]), new Map([[123, 4]]))).toBe(.4);
  expect(compileDynamicValue(dynamic("AQAAAAYR", [123], [{ Value: 4 }]), new Map([[123, 4]]))).toBe(1);
  expect(compileDynamicValue(dynamic("AQAOEQ==", [123]), new Map([[123, 4]]))).toBe(-4);
  expect(dynamicValueHash("Reduction")).toBe(508751997);
  for (const value of [dynamic("AQAR", [123]), dynamic("Fw==", []), dynamic("AQAAAAUR", [123], [{ Value: 0 }]),
    dynamic("AQARAA==", [123]), dynamic("not base64", []), dynamic("AAAR", [], [{ Value: "unknown()" } as never])]) {
    expect(() => compileDynamicValue(value, new Map([[999, 1]]))).toThrow();
  }
});

test("a rejected source returns path diagnostics and never exposes a partial template", () => {
  const source = structuredClone(example);
  source.sources.abilities.TrainingStrike.OnStart.push({ $type: "RPG.GameCore.UnknownMechanism" } as never);
  const result = compileEnemyAbility(source);
  expect(result.ok).toBe(false);
  expect(result).not.toHaveProperty("template");
  if (!result.ok) expect(result.unsupported).toContainEqual({
    path: "SkillList/0:TrainingStrike/OnStart/1", node_type: "RPG.GameCore.UnknownMechanism", reason: "unknown_task",
  });
  const cyclic = structuredClone(example);
  cyclic.sources.abilities.TrainingStrike.OnStart = [{ $type: "RPG.GameCore.TriggerAbility", AbilityName: { Value: "TrainingStrike" } }] as never;
  expect(compileEnemyAbility(cyclic).ok).toBe(false);
  const invalid = structuredClone(example);
  (invalid.sources.abilities.TrainingStrike as Record<string, unknown>).OnAdd = [{ $type: "RPG.GameCore.DefineDynamicValue" }];
  expect(compileEnemyAbility(invalid).ok).toBe(false);
  const unknownTarget = structuredClone(example);
  unknownTarget.sources.abilities.TrainingStrike.OnStart = [{ $type: "RPG.GameCore.DamageByAttackProperty",
    TargetType: { $type: "RPG.GameCore.TargetAlias", Alias: "Unknown" },
    AttackProperty: { DamageType: "Physical", DamagePercentage: fixed(2) } }] as never;
  expect(compileEnemyAbility(unknownTarget).ok).toBe(false);
  const hiddenTask = structuredClone(example);
  hiddenTask.sources.abilities.TrainingStrike.OnStart = [{ $type: "RPG.GameCore.PredicateTaskList",
    Predicate: { $type: "RPG.GameCore.ByDistance" }, SuccessTaskList: [{ $type: "RPG.GameCore.PredicateTaskList",
      SuccessTaskList: [], FailedTaskList: [], TaskList: [{ $type: "RPG.GameCore.UnknownMechanism" }] }],
    FailedTaskList: [] }] as never;
  expect(compileEnemyAbility(hiddenTask).ok).toBe(false);
});

test("source size, depth, cycles and task expansion are bounded", () => {
  expect(compileEnemyAbility({ text: "x".repeat(512 * 1024) }).ok).toBe(false);
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  expect(compileEnemyAbility(cyclic).ok).toBe(false);
  let deep: unknown = 0;
  for (let index = 0; index < 65; index++) deep = { child: deep };
  expect(compileEnemyAbility(deep).ok).toBe(false);
  const expanded = structuredClone(example);
  expanded.sources.abilities.TrainingStrike.OnStart = Array.from({ length: 4097 }, () => ({ $type: "RPG.GameCore.SkillExecutionStart" })) as never;
  expect(compileEnemyAbility(expanded).ok).toBe(false);
});

class Library extends TemplateLibrary {
  constructor(readonly filter: "none" | "cap" | "cancel" | "shield" = "none") { super(); }
  override async read(): Promise<RuleValues> {
    const observer = { event: "on_action", condition: "$event.actor == 'enemy_0' and $self.hp < $self.max_hp",
      effects: [{ effect_type: "gain_resource", resource_id: "observed", amount: 1 }] };
    return { name: "hero", actor_type: "character", element: "fire", custom_resources: { observed: { max: 100, current: 0 } }, base_stats: {
      hp: 1e6, atk: 0, def: 1000, spd: 100, max_energy: 0,
    }, actions: [{ action_id: "basic", action_type: "basic", target_type: "single", energy_gain: 0 }],
    hooks: [observer, ...(this.filter === "none" ? [] : this.filter === "shield" ? [{ event: "on_battle_start", effects: [{
      effect_type: "apply_modifier", target: "self", modifier: { modifier_id: "test_shield", modifier_type: "buff",
        duration: 0, shield: { flat: 1e6 } },
    }] }] : [{ event: "before_take_damage", condition: "$event.target == $self.actor_id",
      effects: [{ effect_type: this.filter === "cancel" ? "cancel_event" : "modify_amount", amount: 1 }] }])] };
  }
}
async function battle(filter: "none" | "cap" | "cancel" | "shield" = "none", ability: unknown = example, count = 1) {
  const encounter = await compileEncounter({ team: [{ id: "hero" }], stage: {
    id: "fixture", mode: "forgotten_hall", maxActionValue: 401,
    enemies: Array.from({ length: count }, (_, index) => ({ id: "enemy_" + index, template: "unused", ability })),
  } }, new Library(filter));
  const warnings: string[] = [];
  const runner = new BattleRunner(encounter, nativeMechanics({ diagnose: value => warnings.push(value) }));
  runner.run();
  expect(warnings).toEqual([]);
  return runner;
}

test("imported tasks execute damage, modifiers and a captured branch after writing a dynamic value", async () => {
  const source = structuredClone(example);
  const branch = (source.sources.abilities.TrainingStrike.OnStart[0]!.TaskList as Record<string, unknown>[])[1]!;
  branch.FailedTaskList = [{ $type: "RPG.GameCore.DamageByAttackProperty",
    TargetType: { $type: "RPG.GameCore.TargetAlias", Alias: "AbilityTargetEntity" },
    AttackProperty: { DamageType: "Physical", DamagePercentage: fixed(99) } }];
  const runner = await battle("none", source);
  const hits = runner.events.filter(event => event.kind === "after_being_hit" && event.payload.source === "enemy_0");
  expect(hits.map(event => event.time)).toEqual([160, 240, 320, 400]);
  expect(hits.every(event => event.payload.action_id === "training_strike" && Number(event.payload.amount) > 0)).toBe(true);
  const hero = runner.state.actors.get("hero")!;
  expect(hero.modifiers.get("TrainingDefenceDown")?.stacks).toBe(1);
  expect(runner.panelOf(hero).stats.def_).toBe(750);
  expect(hero.resources.get("observed")).toBe(4);
  expect(runner.events.findIndex(event => event.kind === "after_being_hit")).toBeLessThan(
    runner.events.findIndex(event => event.kind === "on_action" && event.payload.actor === "enemy_0"));
  // A success branch writes TrainingCounter=0. The failed branch must retain its captured false result.
  expect(runner.events.filter(event => event.kind === "after_apply_modifier")).toHaveLength(4);
});

test("imported attacks preserve standard damage waterfalls, cancellation, shields and skill identity", async () => {
  const capped = await battle("cap");
  const hits = capped.events.filter(event => event.kind === "after_being_hit" && event.payload.source === "enemy_0");
  expect(hits.every(event => event.payload.amount === 1 && event.payload.action_id === "training_strike")).toBe(true);
  expect(capped.state.actors.get("hero")?.currentHp).toBe(1e6 - 4);
  const cancelled = await battle("cancel");
  expect(cancelled.state.actors.get("hero")?.currentHp).toBe(1e6);
  expect(cancelled.events.some(event => event.kind === "after_being_hit")).toBe(false);
  const shielded = await battle("shield");
  expect(shielded.state.actors.get("hero")?.currentHp).toBe(1e6);
  expect(shielded.events.some(event => event.kind === "shield_absorbed" && Number(event.payload.amount) > 0)).toBe(true);
});

test("sequence cooldowns skip unavailable entries and keep each enemy's state independent", async () => {
  const source = structuredClone(example);
  source.policy.sequence = ["missing", "training_strike"];
  source.policy.cooldown.training_strike = 2;
  source.policy.initial_cooldown.training_strike = 2;
  const runner = await battle("none", source, 2);
  for (const enemy of ["enemy_0", "enemy_1"]) {
    expect(runner.events.filter(event => event.kind === "on_action" && event.payload.actor === enemy)
      .map(event => event.time)).toEqual([240, 400]);
  }
  for (const raw of [{ sequence: [] }, { sequence: ["a"], cooldowns: {} },
    { sequence: ["a"], cooldown: { a: -1 } }, { sequence: ["a"], initial_cooldown: { other: 1 } }]) {
    expect(() => compileEnemyPolicy(raw)).toThrow();
  }
});

test("optional worker and public calculation inputs execute the imported model while default sandbags remain available", async () => {
  const request = { roles: [{ id: "1220" }], cycle: 1, enemies: 1 };
  const ordinary = await compileWorkerBuild(request);
  expect(ordinary.encounter.stage.enemies[0]?.raw.enemy_id).toBe("sandbag");
  const imported = await compileWorkerBuild({ ...request, enemyAbility: example });
  expect(imported.encounter.stage.enemies[0]?.raw.enemy_id).toBe("training_model");
  expect(imported.notices).toHaveLength(1);
  const result = await calculateTeamDamage(request.roles, 1, 1, AbortSignal.timeout(5000), { enemyAbility: example });
  expect(Number.isFinite(result.total)).toBe(true);
  expect(result.warnings).toContain(imported.notices[0]!);
});
