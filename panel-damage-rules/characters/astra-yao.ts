import { createTranslator } from "../../../../packages/i18n/index.ts";
import catalog from "../../i18n/zh-CN.json";
import type { Buff, DamageDetail, Params, SkillValues, Variables } from "../types.ts";
const $t = createTranslator("starrail", catalog.messages);

const cutnote = (params: Params, talent: SkillValues) => {
  const max = Number(talent.t!['切分音上限']!) || 10
  const num = Math.trunc(Number(params.cutnote))
  if (!Number.isFinite(num)) return max
  return Math.max(0, Math.min(max, num))
}

const atkBuff = ({ talent, attr, calc }: Variables) => talent.e!['攻击力提高百分比']! * calc(attr.atk!) + talent.e!['攻击力提高固定值']!

const atkBuff2 = ({ attr, calc }: Variables) => 0.12 * calc(attr.atk!)

export const defParams = {
  q: true, // 终结技【星夜的安可曲】结界持续期间
  cutnote: 10 // 【切分音】层数，上限由天赋决定
}

export const details: DamageDetail[] = [{
  title: $t("panel-damage-rules.characters.astra-yao.upstream_0"),
  dmg: ({ talent }, dmg) => dmg(talent.a!['技能伤害']!, 'a')
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_1"),
  dmg: ({ talent }, dmg) => dmg(talent.a2!['技能伤害']!, 'a2')
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_2"),
  dmg: ({ talent }, dmg) => dmg(talent.q!['技能伤害']!, 'q')
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_3"),
  dmg: ({ talent }, dmg) => dmg(talent.q!['附加伤害']!, 'q')
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_4"),
  dmg: ({ talent, attr, calc, cons }) => {
    const pct = talent.e!['攻击力提高百分比']!
    const flat = talent.e!['攻击力提高固定值']!
    const extra = cons >= 2 ? 0.12 : 0
    // 详情面板的 attr.atk 已含本战技(及2魂)的加攻，需按公式倒推加攻前的攻击力
    const atk = (calc(attr.atk!) - flat * (1 + extra)) / ((1 + pct) * (1 + extra))
    const buff = pct * atk + flat
    return { avg: buff + extra * (atk + buff), metric: "support" }
  }
}]

export const mainAttr = 'atk,cpct,cdmg'
export const defDmgIdx = 2
export const createdBy = $t("panel-damage-rules.characters.astra-yao.upstream_5")

export const buffs: Buff[] = [{
  title: $t("panel-damage-rules.characters.astra-yao.upstream_6"),
  data: {
    atkPlus: atkBuff
  }
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_7"),
  check: ({ params }) => params.q !== false,
  data: {
    enemydmg: ({ talent }) => talent.q!['易伤']! * 100
  }
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_8"),
  data: {
    aDmg: ({ talent, params }) => talent.t!['普攻伤害提高']! * 100 * cutnote(params, talent),
    a2Dmg: ({ talent, params }) => talent.t!['普攻伤害提高']! * 100 * cutnote(params, talent)
  }
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_9"),
  tree: 1,
  data: {
    cpct: 50,
    cdmg: ({ attr, calc }: Variables) => Math.min(200, Math.floor(Math.max(0, calc(attr.atk!) - 2000) / 200) * 20)
  }
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_10"),
  tree: 3,
  check: ({ talent, params }) => cutnote(params, talent) > 0,
  data: { dmg: 40 }
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_11"),
  cons: 2,
  data: {
    atkPlus: atkBuff2
  }
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_12"),
  cons: 2,
  data: {
    cdmg: ({ talent, params }) => Math.min(40, cutnote(params, talent) * 4)
  }
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_13"),
  cons: 4,
  data: { a2Pct: 60, qPct: 100 }
}, {
  title: $t("panel-damage-rules.characters.astra-yao.upstream_14"),
  cons: 6,
  check: ({ params }) => params.q !== false,
  data: { kx: 20 }
}]
