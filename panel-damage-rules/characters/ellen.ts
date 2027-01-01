import { createTranslator } from "../../../../packages/i18n/index.ts";
import catalog from "../../i18n/zh-CN.json";
import type { Buff, DamageDetail, Params, SkillValues, Variables } from "../types.ts";
const $t = createTranslator("starrail", catalog.messages);

const biteOn = (params: Params) => params.bite !== false

const buffCount = (params: Params) => {
  const num = Math.trunc(Number(params.buffCount))
  if (!Number.isFinite(num)) return 2
  return Math.max(0, Math.min(2, num))
}

export const defParams = {
  bite: true, // 敌方目标处于【咬痕】状态
  buffCount: 2, // 为艾莲提供增益效果的我方目标数，最多计入2名
  a2: false // 本次伤害是否为【冰海潜游式】
}

export const details: DamageDetail[] = [{
  title: $t("panel-damage-rules.characters.ellen.upstream_0"),
  dmg: ({ talent }, dmg) => dmg(talent.a!['技能伤害']!, 'a')
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_1"),
  dmg: ({ talent }, dmg) => dmg(talent.e!['技能伤害']!, 'e')
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_2"),
  dmg: ({ talent }, dmg) => dmg(talent.e!['相邻目标伤害']!, 'e')
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_3"),
  dmg: ({ talent }, dmg) => dmg(talent.q!['技能伤害']!, 'q')
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_4"),
  check: ({ params }) => biteOn(params),
  dmg: ({ talent }, dmg) => dmg(talent.q!['咬痕额外伤害']!, 'q')
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_5"),
  params: { a2: true },
  dmg: ({ talent }, dmg) => dmg(talent.a2!['技能伤害']!, 'a2')
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_6"),
  params: { a2: true },
  dmg: ({ talent }, dmg) => dmg(talent.a2!['相邻目标伤害']!, 'a2')
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_7"),
  params: { a2: true },
  dmg: ({ talent }, dmg) => dmg(talent.a2!['额外伤害']!, 'a2')
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_8"),
  dmg: ({ talent }, dmg) => dmg(talent.t!['追加攻击伤害']!, 't')
}]

export const mainAttr = 'atk,cpct,cdmg'
export const defDmgIdx = 5
export const createdBy = $t("panel-damage-rules.characters.ellen.upstream_9")

export const buffs: Buff[] = [{
  title: $t("panel-damage-rules.characters.ellen.upstream_10"),
  check: ({ params }) => biteOn(params),
  data: {
    aEnemydmg: ({ talent }) => talent.e!['咬痕易伤']! * 100,
    a2Enemydmg: ({ talent }) => talent.e!['咬痕易伤']! * 100,
    a3Enemydmg: ({ talent }) => talent.e!['咬痕易伤']! * 100
  }
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_11"),
  tree: 1,
  data: {
    cdmg: ({ params }) => 64 * buffCount(params),
    dmg: ({ params }) => buffCount(params) >= 2 ? 48 : 0
  }
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_12"),
  cons: 1,
  check: ({ params }) => params.a2 === true,
  data: { kx: 20 }
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_13"),
  cons: 2,
  data: { a2Cdmg: 40 }
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_14"),
  cons: 4,
  data: { a2Ignore: 24 }
}, {
  title: $t("panel-damage-rules.characters.ellen.upstream_15"),
  cons: 6,
  check: ({ params }) => params.a2 === true,
  data: { kx: 20 }
}]
