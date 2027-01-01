import { expect, test } from 'bun:test';
import * as ellen from './characters/ellen.ts';
import * as astra from './characters/astra-yao.ts';
import destruction from './weapons/destruction.ts';
import harmony from './weapons/harmony.ts';
import { hasPersonalDamage } from '../panel-damage.ts';
import staticRules from "../panel-theme/static-panel-rules.json";
import { usefulAttr } from '../panel-theme/relic-weights.ts';
import type { Variables, Buff, StaticIndex, DynamicIndex } from './types.ts';
const ctx = (params: Variables['params'] = {}, cons = 0): Variables => ({ params, cons, talent: { t: { '切分音上限': 15 }, e: { '攻击力提高百分比': .2, '攻击力提高固定值': 100 } }, attr: { atk: 2500 } as unknown as Variables['attr'], calc: value => Number(value), trees: {}, artis: {}, weapon: { affix: 1 }, refine: 1, level: 80, characterName: '', element: '' });
const effect = (buff: Buff, key: string, v: Variables) => {
 const item = buff.data![key]; return typeof item === 'function' ? item(v) : item;
};
test('new character consumers register without changing Blade weight fixes', () => {
 expect(hasPersonalDamage('1514')).toBe(true); expect(hasPersonalDamage('1515')).toBe(true);
 expect(usefulAttr['千冶•刃'].recharge).toBe(100); expect(usefulAttr['耀嘉音'].recharge).toBe(100);
});
test('Ellen clamps support count and gates enhanced basic resistance buffs', () => {
 expect(effect(ellen.buffs[1]!, 'cdmg', ctx({ buffCount: 100 }))).toBe(128);
 expect(effect(ellen.buffs[1]!, 'dmg', ctx({ buffCount: -1 }))).toBe(0);
 expect(ellen.buffs[2]!.check!(ctx({ a2: false }, 6))).toBe(false);
 expect(ellen.buffs[2]!.check!(ctx({ a2: true }, 6))).toBe(true);
 expect(ellen.details[4]!.check!(ctx({ bite: false }))).toBe(false);
});
test('Astra uses talent cutnote cap and returns support attack without double counting', () => {
 expect(effect(astra.buffs[2]!, 'aDmg', { ...ctx({ cutnote: 99 }), talent: { t: { '切分音上限': 15, '普攻伤害提高': .05 } } })).toBe(75);
 const v = ctx({}, 2); v.attr = { atk: ((2000 * 1.2) + 100) * 1.12 } as unknown as Variables['attr'];
 const value = astra.details[4]!.dmg(v, (() => {}) as never);
 expect(value).toMatchObject({ metric: 'support' }); expect(Number((value as {avg:number}).avg)).toBeCloseTo(800);
});
test('new cone buffs preserve independent food and ice-drink switches', () => {
 const st: StaticIndex = (idx, key) => ({ isStatic: true, idx, key });
 const dy: DynamicIndex = (title, key, idx) => ({ title, key, idx }) as any;
 const weapons = destruction(st, dy)['雨天请勿排班']!;
 if (!Array.isArray(weapons)) throw new Error('Expected multiple cone effects');
 const rows = weapons.map(row => typeof row === 'function' ? row({3:20,4:12,5:18}) : row) as Buff[];
 expect(rows[2]!.check!(ctx({rainFood:false}))).toBe(false);
 expect(rows[3]!.data).toEqual({aIgnore:12,qIgnore:12});
 expect(rows[4]!.check!(ctx({rainGoodMood:false}))).toBe(false);
 expect(harmony(st,dy)['闪亮如她']).toHaveLength(2);
 expect(staticRules.cones['23066']).toEqual([{key:'cdmg',idx:'1'},{key:'recharge',idx:'2'}]);
 expect(staticRules.cones['23067']).toEqual([{key:'atkPct',idx:'1'}]);
});
