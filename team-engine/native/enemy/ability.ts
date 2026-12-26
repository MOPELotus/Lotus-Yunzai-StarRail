// Bounded native port of HSR_Nous adapters/enemy_ability.py at cdae2b35 (MIT).
import { entries, map, number, string } from "../compile/library.ts";
import type { RuleValues } from "../rules/rulebook.ts";
import { compileEnemyPolicy } from "./policy.ts";

export interface AbilityIssue {
  readonly path: string;
  readonly node_type: string;
  readonly reason: string;
}
export type AbilityImportResult = { readonly ok: true; readonly template: RuleValues; readonly handled: readonly string[] }
  | { readonly ok: false; readonly unsupported: readonly AbilityIssue[] };
type Value = number | string;
const core = "RPG.GameCore.";
const elements: Readonly<Record<string, string>> = { Physical: "physical", Fire: "fire", Ice: "ice",
  Thunder: "thunder", Wind: "wind", Quantum: "quantum", Imaginary: "imaginary" };
const presentation = new Set(["SkillExecutionStart", "SkillPerformFinish", "DamagePerformFinish", "WaitSecond",
  "WaitAnimEvent", "WaitAnimState", "TriggerAnimState", "TriggerEffect", "RemoveEffect", "TriggerSound",
  "ShowSkillTextDialog", "LookAt", "MoveToTargetList", "MoveToTargetPosition", "TriggerModelShake",
  "SetEntityVisible", "SetEntityPosition", "SetTargetDamageTextVisible", "TriggerSoundInAnim"]);
const literal = (value: string) => JSON.stringify(value);
const named = (value: unknown) => string(map(value).Value ?? value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function boundedJson(input: unknown): void {
  const seen = new WeakSet<object>();
  let nodes = 0;
  const visit = (value: unknown, depth: number) => {
    if (++nodes > 60_000 || depth > 64) throw new TypeError("ability:input_structure_limit");
    if (!value || typeof value !== "object") return;
    if (seen.has(value)) throw new TypeError("ability:cyclic_or_shared_object");
    seen.add(value);
    for (const child of Object.values(value)) visit(child, depth + 1);
  };
  visit(input, 0);
  if (Buffer.byteLength(JSON.stringify(input) ?? "") > 512 * 1024) throw new TypeError("ability:input_size_limit");
}

export function dynamicValueHash(text: string): number {
  let first = 5381, second = 5381;
  for (let index = 0; index < text.length; index += 2) {
    first = (Math.imul(first, 33) ^ text.charCodeAt(index)) | 0;
    if (index + 1 < text.length) second = (Math.imul(second, 33) ^ text.charCodeAt(index + 1)) | 0;
  }
  return (first + Math.imul(second, 1566083941)) | 0;
}

/** Decode only the documented upstream postfix instructions; unknown slots never become zero. */
export function compileDynamicValue(input: unknown, symbols: ReadonlyMap<number, Value> = new Map()): Value {
  if (finite(input)) return input;
  const raw = map(input);
  if (raw.IsDynamic !== true) {
    const value = map(raw.FixedValue).Value ?? raw.Value;
    if (!finite(value)) throw new TypeError("dynamic_value:invalid_fixed_value");
    return value;
  }
  const expr = map(raw.PostfixExpr), encoded = expr.OpCodes;
  if (typeof encoded !== "string" || encoded.length > 16_384 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw new TypeError("dynamic_value:invalid_base64");
  }
  const code = Buffer.from(encoded, "base64"), stack: Value[] = [];
  const fixed = Array.isArray(expr.FixedValues) ? expr.FixedValues : [];
  const dynamic = Array.isArray(expr.DynamicHashes) ? expr.DynamicHashes : [];
  for (let cursor = 0; cursor < code.length;) {
    const op = code[cursor++]!;
    if (op === 0 || op === 1) {
      const slot = code[cursor++];
      if (slot === undefined) throw new TypeError("dynamic_value:missing_slot");
      const hash = dynamic[slot];
      if (op === 1 && (!Number.isInteger(hash) || Number(hash) < -2147483648 || Number(hash) > 2147483647)) {
        throw new TypeError("dynamic_value:invalid_hash");
      }
      const value = op === 0 ? map(fixed[slot]).Value : symbols.get(Number(hash));
      if (!(finite(value) || (op === 1 && typeof value === "string"))) throw new TypeError("dynamic_value:unknown_slot");
      stack.push(value);
    } else if (op >= 2 && op <= 6) {
      const right = stack.pop(), left = stack.pop();
      if (right === undefined || left === undefined) throw new TypeError("dynamic_value:stack_underflow");
      if (op === 5 && right === 0) throw new TypeError("dynamic_value:division_by_zero");
      if (typeof left === "number" && typeof right === "number") {
        const result = op === 2 ? left + right : op === 3 ? left - right : op === 4 ? left * right
          : op === 5 ? left / right : Number(left === right);
        if (!Number.isFinite(result)) throw new TypeError("dynamic_value:nonfinite_result");
        stack.push(result);
      } else {
        const expression = `(${left}) ${["", "", "+", "-", "*", "/", "=="][op]} (${right})`;
        if (expression.length > 4096) throw new TypeError("dynamic_value:expression_limit");
        stack.push(expression);
      }
    } else if (op === 14) {
      const value = stack.pop();
      if (value === undefined) throw new TypeError("dynamic_value:stack_underflow");
      stack.push(typeof value === "number" ? -value : `-(${value})`);
    } else if (op === 17) {
      if (cursor !== code.length || stack.length !== 1) throw new TypeError("dynamic_value:invalid_termination");
      return stack[0]!;
    } else throw new TypeError("dynamic_value:unknown_opcode:" + op);
  }
  throw new TypeError("dynamic_value:missing_termination");
}

/** Input uses HSR_Nous's {enemy, skills, sources:{character_config, abilities}} source bundle. */
export function compileEnemyAbility(input: unknown): AbilityImportResult {
  try { boundedJson(input); }
  catch (error) { return { ok: false, unsupported: [{ path: "$", node_type: "EnemyAbility",
    reason: error instanceof Error ? error.message : String(error) }] }; }
  const bundle = map(input), enemy = map(bundle.enemy), sources = map(bundle.sources);
  const config = map(sources.character_config), abilities = map(sources.abilities);
  const modifiers = map(sources.modifiers);
  const skills = new Map(entries(bundle.skills).map(skill => [string(skill.trigger_key), skill]));
  const issues: AbilityIssue[] = [], handled = new Set<string>(), symbols = new Map<number, Value>();
  let visited = 0, branch = 0, outputBytes = 0;
  const issue = (path: string, node: string, reason: string) => {
    if (issues.length < 128) issues.push({ path, node_type: node, reason });
  };
  const fields = (raw: RuleValues, allowed: readonly string[]) => {
    const extra = Object.keys(raw).filter(key => !["$type", ...allowed].includes(key));
    if (extra.length) throw new TypeError("unsupported_fields:" + extra.join(","));
  };
  const target = (raw: unknown, fallback?: string): unknown => {
    const selector = map(raw);
    if (raw === undefined && fallback) return fallback;
    if (selector.$type !== core + "TargetAlias") throw new TypeError("unknown_target_type");
    fields(selector, ["Alias"]);
    const alias = string(selector.Alias);
    if (["Caster", "ModifierOwnerEntity"].includes(alias)) return "self";
    if (["SkillTargetEntity", "AbilityTargetEntity", "AttackTarget", "ProjectileHitEntity"].includes(alias)) return "$event.target";
    if (["AllLightTeam", "AllEnemy"].includes(alias)) return "all_enemies";
    if (["AllDarkTeam", "AllTeammate"].includes(alias)) return "all_allies";
    if (alias === "SkillTargetAdjacencyEntity") return { pool: "enemies", where: "is_adjacent($it, $event.target)" };
    throw new TypeError("unknown_target_alias:" + alias);
  };
  const ref = (selector: unknown) => {
    if (selector === "self") return "$self.actor_id";
    if (selector === "$event.target") return "$event.target";
    throw new TypeError("predicate_requires_single_target");
  };
  const value = (raw: unknown): Value => compileDynamicValue(raw, symbols);
  const containsTasks = (raw: unknown): boolean => !!raw && typeof raw === "object" &&
    Object.entries(raw).some(([key, child]) => /TaskList|EventList|Callback|^OnStart$/.test(key) || containsTasks(child));
  const isPresentation = (raw: unknown): boolean => Array.isArray(raw) && raw.every(entry => {
    const task = map(entry), type = string(task.$type);
    if (type === core + "PredicateTaskList") return Object.keys(task).every(key =>
      ["$type", "Predicate", "SuccessTaskList", "FailedTaskList"].includes(key)) &&
      isPresentation(task.SuccessTaskList ?? []) && isPresentation(task.FailedTaskList ?? []);
    return type.startsWith(core) && presentation.has(type.slice(core.length)) &&
      !containsTasks(task);
  });
  const modifier = (task: RuleValues): RuleValues => {
    const name = named(task.ModifierName), raw = map(modifiers[name]);
    if (!name || name.length > 128 || !Object.hasOwn(modifiers, name)) throw new TypeError("missing_modifier:" + name.slice(0, 128));
    fields(raw, ["LifeTime", "LifeStepMoment", "BehaviorFlagList", "_CallbackList", "Stacking", "DynamicValues"]);
    if (raw.Stacking !== "Replace" || (raw.LifeStepMoment && raw.LifeStepMoment !== "ModifierPhase1End")) {
      throw new TypeError("unsupported_modifier_stacking_or_anchor");
    }
    const flags = Array.isArray(raw.BehaviorFlagList) ? raw.BehaviorFlagList : [];
    if (flags.some(flag => !["STAT_DefenceDown", "STAT_AttackDown", "STAT_SpeedDown"].includes(string(flag)))) {
      throw new TypeError("unsupported_modifier_behavior");
    }
    const bound = new Map(symbols);
    for (const [key, amount] of Object.entries(map(task.DynamicValues))) bound.set(dynamicValueHash(key), value(amount));
    const properties: Record<string, string> = { DefenceAddedRatio: "def_pct", AttackAddedRatio: "atk_pct", SpeedAddedRatio: "spd_pct" };
    const stats: Record<string, number> = {};
    if (!Array.isArray(raw._CallbackList) || !raw._CallbackList.length) throw new TypeError("missing_modifier_callback");
    for (const callback of entries(raw._CallbackList)) {
      fields(callback, ["Event", "CallbackConfig"]);
      if (callback.Event !== "OnStack" || !Array.isArray(callback.CallbackConfig)) throw new TypeError("unsupported_modifier_callback");
      for (const item of entries(callback.CallbackConfig)) {
        if (++visited > 4096) throw new TypeError("expansion_limit");
        fields(item, ["TargetType", "Property", "PropertyValue"]);
        if (item.$type !== core + "StackProperty" || target(item.TargetType) !== "self") throw new TypeError("unsupported_modifier_property");
        const property = properties[string(item.Property)], amount = compileDynamicValue(item.PropertyValue, bound);
        if (!property || !finite(amount)) throw new TypeError("unsupported_modifier_property_value");
        stats[property] = (stats[property] ?? 0) + amount;
      }
    }
    const duration = value(task.LifeTime ?? raw.LifeTime ?? 0), chance = value(task.Chance ?? 1);
    if (!finite(duration) || !Number.isInteger(duration) || duration < 0 || !finite(chance) || chance < 0 || chance > 1) {
      throw new TypeError("unsupported_modifier_duration_or_chance");
    }
    return { effect_type: "apply_modifier", target: target(task.TargetType), apply_chance: chance,
      modifier: { modifier_id: name, name, modifier_type: "debuff", stat_effects: stats, duration,
        max_stack: 1, stacks: 1, stack_mode: "replace", dispellable: true, behavior_flags: flags } };
  };
  const predicate = (raw: RuleValues): string => {
    const type = string(raw.$type).replace(core, "");
    if (type === "ByCompareDynamicValue") {
      fields(raw, ["TargetType", "DynamicKey", "CompareType", "CompareValue"]);
      const operators: Record<string, string> = { Equal: "==", NotEqual: "!=", Less: "<", LessEqual: "<=", Greater: ">", GreaterEqual: ">=" };
      const operator = operators[string(raw.CompareType)], key = named(raw.DynamicKey);
      if (!operator || !key || key.length > 128) throw new TypeError("invalid_dynamic_predicate");
      return `dynamic_of(${ref(target(raw.TargetType, "self"))}, ${literal(key)}) ${operator} (${value(raw.CompareValue)})`;
    }
    if (type === "ByIsContainModifier") {
      fields(raw, ["TargetType", "ModifierName"]);
      const name = named(raw.ModifierName);
      if (!name || name.length > 128) throw new TypeError("missing_modifier_name");
      return `has_modifier(${ref(target(raw.TargetType, "self"))}, ${literal(name)})`;
    }
    throw new TypeError("unknown_predicate:" + string(raw.$type));
  };
  // Only declarations backed by this Config's own skill rows are bound.
  for (const [hash, declaration] of Object.entries(map(map(config.DynamicValues).Floats))) {
    const info = map(map(declaration).ReadInfo), params = skills.get(string(info.TriggerKey))?.param_list;
    if (info.Type === "SkillParam" && Array.isArray(params) && Number.isInteger(info.Index) && finite(params[Number(info.Index)])) {
      if (Number.isInteger(Number(hash)) && Number(hash) >= -2147483648 && Number(hash) <= 2147483647) {
        symbols.set(Number(hash), params[Number(info.Index)]);
      }
    }
  }
  const scanWrites = (raw: unknown, depth = 0) => {
    if (depth > 64) throw new TypeError("ability:depth_limit");
    if (!raw || typeof raw !== "object") return;
    const row = map(raw);
    if ([core + "DefineDynamicValue", core + "SetDynamicValue"].includes(string(row.$type))) {
      const key = named(row.DynamicKey ?? row.Key);
      if (key && key.length <= 128) symbols.set(dynamicValueHash(key), `dynamic_of($self.actor_id, ${literal(key)})`);
    }
    for (const child of Object.values(raw)) scanWrites(child, depth + 1);
  };
  const tasks = (inputTasks: unknown, effects: RuleValues[], path: string, stack: readonly string[], guard = "true") => {
    if (!Array.isArray(inputTasks)) { issue(path, "TaskList", "invalid_task_list"); return; }
    for (const [index, entry] of inputTasks.entries()) {
      if (++visited > 4096 || stack.length > 32) { issue(path, "TaskList", "expansion_limit"); return; }
      const task = map(entry), type = string(task.$type), name = type.startsWith(core) ? type.slice(core.length) : type;
      const location = path + "/" + index;
      const add = (effect: RuleValues) => {
        const model = guard === "true" ? effect : { ...effect, condition: guard };
        outputBytes += Buffer.byteLength(JSON.stringify(model));
        if (outputBytes > 2 * 1024 * 1024) throw new TypeError("ability:output_size_limit");
        effects.push(model);
      };
      try {
        if (presentation.has(name) && type.startsWith(core)) {
          if (containsTasks(task)) throw new TypeError("presentation_contains_tasks");
        } else if (type === core + "SequenceConfig") {
          fields(task, ["TaskList"]);
          tasks(task.TaskList, effects, location + "/TaskList", stack, guard);
        } else if (type === core + "TriggerAbility") {
          fields(task, ["AbilityName", "TargetType", "IsSkillPerform"]);
          if (task.TargetType !== undefined && target(task.TargetType) !== "self") throw new TypeError("ability_requires_caster");
          ability(named(task.AbilityName), effects, location, stack, guard);
        } else if ([core + "DefineDynamicValue", core + "SetDynamicValue"].includes(type)) {
          fields(task, ["TargetType", "DynamicKey", "Key", "ResetValue", "Value"]);
          const key = named(task.DynamicKey ?? task.Key);
          if (!key || key.length > 128) throw new TypeError("missing_dynamic_key");
          add({ effect_type: "set_dynamic_value", target: target(task.TargetType, "self"), dynamic_key: key,
            amount: value(task.ResetValue ?? task.Value ?? 0) });
        } else if (type === core + "PredicateTaskList") {
          fields(task, ["Predicate", "SuccessTaskList", "FailedTaskList"]);
          if (isPresentation(task.SuccessTaskList ?? []) && isPresentation(task.FailedTaskList ?? [])) {
            handled.add(type);
            continue;
          }
          const key = "_ability_branch_" + branch++;
          add({ effect_type: "set_dynamic_value", target: "self", dynamic_key: key, amount: predicate(map(task.Predicate)) });
          const test = `dynamic_of($self.actor_id, ${literal(key)})`;
          tasks(task.SuccessTaskList ?? [], effects, location + "/SuccessTaskList", stack, guard === "true" ? test : `(${guard}) and (${test})`);
          tasks(task.FailedTaskList ?? [], effects, location + "/FailedTaskList", stack, guard === "true" ? `not (${test})` : `(${guard}) and (not ${test})`);
        } else if (type === core + "DamageByAttackProperty") {
          fields(task, ["TargetType", "AttackProperty", "TriggerHitSound", "SpecialHitSoundEvent", "DisplayData"]);
          const attack = map(task.AttackProperty);
          fields(attack, ["DamagePercentage", "DamageType", "FormulaType", "AttackType", "SPHitRatio", "StanceValue",
            "HitAnimation", "HitEffect", "HitEffectHeight", "HitTimeSlowType"]);
          if (attack.AttackType && attack.AttackType !== "Normal") throw new TypeError("unsupported_attack_type");
          const element = elements[string(map(attack.DamageType).DamageType ?? attack.DamageType)], formula = string(attack.FormulaType, "ByAttack");
          if (!element || !["ByAttack", "ByMaxHP"].includes(formula)) throw new TypeError("unsupported_damage_formula");
          if ((attack.StanceValue !== undefined && value(attack.StanceValue) !== 0) ||
              (attack.SPHitRatio !== undefined && value(attack.SPHitRatio) !== 0 && value(attack.SPHitRatio) !== 1)) {
            throw new TypeError("enemy_damage_stance_not_supported");
          }
          add({ effect_type: "deal_damage", action_damage: true, target: target(task.TargetType), damage_type: element, action_type: "skill",
            [formula === "ByMaxHP" ? "scaling_hp" : "scaling_atk"]: value(attack.DamagePercentage) });
        } else if (type === core + "AddModifier") {
          fields(task, ["TargetType", "ModifierName", "Chance", "LifeTime", "DynamicValues"]);
          add(modifier(task));
        } else throw new TypeError("unknown_task");
        handled.add(type);
      } catch (error) { issue(location, type, error instanceof Error ? error.message : String(error)); }
    }
  };
  const ability = (name: string, effects: RuleValues[], path: string, stack: readonly string[], guard: string) => {
    if (name.length > 256) { issue(path, "AbilityReference", "ability_name_limit"); return; }
    // Upstream's explicit camera convention is presentation metadata, even when its asset is absent.
    if (name.endsWith("_Camera") && !Object.hasOwn(abilities, name)) { handled.add("presentation_ability:" + name); return; }
    if (!name || !Object.hasOwn(abilities, name)) { issue(path, "AbilityReference", "missing_ability:" + name); return; }
    if (stack.includes(name) || stack.length > 32) { issue(path, "AbilityReference", "cyclic_ability:" + name); return; }
    const raw = map(abilities[name]);
    for (const [key, child] of Object.entries(raw)) {
      if (!["Name", "OnStart", "TargetInfo"].includes(key) && child !== undefined && child !== null &&
          !(Array.isArray(child) && child.length === 0) && !(typeof child === "object" && Object.keys(child).length === 0)) {
        issue(path + "/" + key, "Ability", "unsupported_lifecycle");
      }
    }
    tasks(raw.OnStart ?? [], effects, path + ":" + name + "/OnStart", [...stack, name], guard);
  };
  const actions: RuleValues[] = [];
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(string(enemy.enemy_id))) throw new TypeError("ability:invalid_enemy_id");
    const stats = map(enemy.base_stats);
    if (!["hp", "atk", "def", "spd"].every(key => finite(stats[key])) || number(stats.hp) <= 0 || number(stats.spd) <= 0 ||
        number(stats.atk) < 0 || number(stats.def) < 0 || Object.values(stats).some(value => !finite(value))) {
      throw new TypeError("ability:invalid_base_stats");
    }
    if (enemy.weakness !== undefined && (!Array.isArray(enemy.weakness) ||
        enemy.weakness.some(value => !Object.values(elements).includes(String(value))))) throw new TypeError("ability:invalid_weakness");
    if (enemy.resistance !== undefined && (!enemy.resistance || typeof enemy.resistance !== "object" || Array.isArray(enemy.resistance) ||
        Object.entries(map(enemy.resistance)).some(([key, value]) => !Object.values(elements).includes(key) || !finite(value)))) {
      throw new TypeError("ability:invalid_resistance");
    }
    if (!Number.isInteger(enemy.level) || number(enemy.level) < 1) throw new TypeError("ability:invalid_level");
    scanWrites(abilities);
    const selected = bundle.triggers;
    if (selected !== undefined && (!Array.isArray(selected) || !selected.length || selected.some(item => typeof item !== "string"))) {
      throw new TypeError("ability:invalid_triggers");
    }
    const triggerSet = selected === undefined ? undefined : new Set(selected as string[]);
    const seenTriggers = new Set<string>();
    for (const [index, skill] of entries(config.SkillList).entries()) {
      if (issues.length >= 128) break;
      const trigger = string(skill.Name), row = skills.get(trigger), path = "SkillList/" + index;
      if (triggerSet && !triggerSet.has(trigger)) continue;
      seenTriggers.add(trigger);
      fields(skill, ["Name", "SkillType", "UseType", "TargetInfo", "ReadyAnimState", "EntryAbility"]);
      fields(map(skill.TargetInfo), ["TargetType", "SubTargetType"]);
      if (!row || !/^[A-Za-z0-9_:-]+$/.test(string(row.skill_id))) { issue(path, "SkillList", "missing_skill_row"); continue; }
      const targetInfo = map(skill.TargetInfo);
      const targets: Record<string, string> = { Caster: "self", EnemySelect: "single", AllEnemy: "aoe",
        AllTeamMember: "ally_aoe", FriendSelect: "ally_single" };
      let targetType = targets[string(targetInfo.TargetType)];
      if (targetInfo.SubTargetType === "TargetAdjoinEntity" && targetType === "single") targetType = "blast";
      else if (targetInfo.SubTargetType) { issue(path, "TargetInfo", "unsupported_subtarget"); continue; }
      if (!targetType || (skill.SkillType !== undefined && skill.SkillType !== "Skill")) { issue(path, "SkillList", "unsupported_skill_type_or_target"); continue; }
      const effects: RuleValues[] = [];
      ability(named(skill.EntryAbility), effects, path, [], "true");
      const id = string(row.skill_id);
      actions.push({ action_id: id, name: string(row.name, id), action_type: "skill", target_type: targetType,
        energy_gain: 0, task_effects: effects });
    }
    if (!actions.length) issue("SkillList", "SkillList", "empty_actions");
    if (triggerSet && [...triggerSet].some(trigger => !seenTriggers.has(trigger))) issue("triggers", "SkillList", "unknown_trigger");
    if (new Set(actions.map(row => row.action_id)).size !== actions.length) issue("SkillList", "SkillList", "duplicate_action_id");
    const policy = bundle.policy === undefined ? undefined : compileEnemyPolicy(bundle.policy);
    if (issues.length) return { ok: false, unsupported: issues };
    // Preserve only the public enemy model fields consumed by the native engine.
    const template: RuleValues = { enemy_id: enemy.enemy_id, name: string(enemy.name, string(enemy.enemy_id)), level: enemy.level,
      base_stats: { ...stats }, weakness: enemy.weakness ?? [], resistance: enemy.resistance ?? {}, actions,
      ability_import: { triggers: [...seenTriggers], coverage: "selected_active_skills" },
      ...(policy ? { policy } : {}) };
    return { ok: true, template, handled: [...handled].sort() };
  } catch (error) {
    issue("$", "EnemyAbility", error instanceof Error ? error.message : String(error));
    return { ok: false, unsupported: issues };
  }
}

export class UnsupportedEnemyAbility extends TypeError {
  constructor(readonly issues: readonly AbilityIssue[]) { super("enemy_ability:unsupported"); }
}

export function requireEnemyAbility(input: unknown): RuleValues {
  const result = compileEnemyAbility(input);
  if (!result.ok) throw new UnsupportedEnemyAbility(result.unsupported);
  return result.template;
}
