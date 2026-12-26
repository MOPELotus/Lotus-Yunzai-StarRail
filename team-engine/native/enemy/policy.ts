// Sequence/cooldown semantics adapted from HSR_Nous cdae2b35 (MIT).
import { map } from "../compile/library.ts";
import type { CompiledAction, Mechanic } from "../compile/types.ts";
import type { RuleValues } from "../rules/rulebook.ts";

export interface EnemySequencePolicy extends RuleValues {
  readonly sequence: readonly string[];
  readonly cooldown: Readonly<Record<string, number>>;
  readonly initial_cooldown: Readonly<Record<string, number>>;
}

export function compileEnemyPolicy(input: unknown): EnemySequencePolicy {
  const raw = map(input);
  if (Object.keys(raw).some(key => !["sequence", "cooldown", "initial_cooldown"].includes(key)) ||
      !Array.isArray(raw.sequence) || !raw.sequence.length || raw.sequence.length > 256 ||
      raw.sequence.some(id => typeof id !== "string" || !id || id.length > 128)) {
    throw new TypeError("enemy_policy:invalid_sequence");
  }
  const sequence = raw.sequence as string[];
  const counters = (value: unknown) => {
    if (value !== undefined && (!value || typeof value !== "object" || Array.isArray(value))) {
      throw new TypeError("enemy_policy:invalid_cooldown");
    }
    const result = map(value);
    for (const [id, count] of Object.entries(result)) {
      if (!sequence.includes(id) || typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
        throw new TypeError("enemy_policy:invalid_cooldown");
      }
    }
    return Object.freeze({ ...result }) as Readonly<Record<string, number>>;
  };
  return Object.freeze({ sequence: Object.freeze([...sequence]),
    cooldown: counters(raw.cooldown), initial_cooldown: counters(raw.initial_cooldown) });
}

export class EnemyPolicyRuntime {
  readonly #states = new Map<string, { index: number; cooldown: Map<string, number> }>();

  initialize(id: string, model: Mechanic): void {
    const policy = model.raw as EnemySequencePolicy;
    this.#states.set(id, { index: 0, cooldown: new Map(Object.entries(policy.initial_cooldown)) });
  }

  select(id: string, model: Mechanic, actions: readonly CompiledAction[],
    available: (action: CompiledAction) => boolean): CompiledAction | undefined {
    const policy = model.raw as EnemySequencePolicy;
    let state = this.#states.get(id);
    if (!state) {
      this.initialize(id, model);
      state = this.#states.get(id)!;
    }
    for (let count = 0; count < policy.sequence.length; count++) {
      const actionId = policy.sequence[state.index++ % policy.sequence.length]!;
      const action = actions.find(row => row.id === actionId);
      if (!action || (state.cooldown.get(actionId) ?? 0) > 0 || !available(action)) continue;
      state.cooldown.set(actionId, policy.cooldown[actionId] ?? 0);
      return action;
    }
  }

  tick(id: string): void {
    const state = this.#states.get(id);
    if (state) for (const [action, left] of state.cooldown) state.cooldown.set(action, Math.max(0, left - 1));
  }
}
