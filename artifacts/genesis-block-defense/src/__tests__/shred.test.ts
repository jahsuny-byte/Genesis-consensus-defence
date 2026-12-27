import { describe, expect, it } from 'vitest';
import { DIFFICULTY_PRESETS, getSkillsForTowerTypes } from '@/data/bannerRules';
import { GameEngine } from '@/core/state';
import { SeededRng } from '@/core/rng';
import { HEX_SIZE } from '@/core/hex';
import { getTileCellsOf } from '@/systems/tileGen';
import { createEnemyInstance, tickEnemies } from '@/systems/spawning';
import { calculateMitigatedDamage, getCreepSlow, resolveTowerAttack, type CombatEnemy } from '@/systems/combat';
import { computeTowerStats } from '@/systems/targeting';
import { evaluateTowerSkill } from '@/systems/bannerSystem';

const HEX = HEX_SIZE * Math.sqrt(3);
const cb = { onVfx: () => {}, onEnemyKilled: () => {}, onEnemyDamaged: () => {} };
const tick = { onVfx: () => {}, onEnemyLeaked: () => {}, onSpawnExtraEnemy: () => {}, onDotKilled: () => {}, nextEnemyId: () => 'x' };
const value = (id: Parameters<typeof evaluateTowerSkill>[0], n: number, ctx = {}) => evaluateTowerSkill(id, n, DIFFICULTY_PRESETS.standard, ctx);

function shredder(slots: [string, number][] = []) {
  const e = new GameEngine(1337);
  e.state.economy.fiat = 1e6;
  const t = e.placeTower(getTileCellsOf(e.state.tiles[1]).find((c) => e.canPlaceTowerAt(c))!, 'armor_reduction')!;
  Object.assign(t, { x: 0, y: 0, powerShare: 1, slots: slots.map(([entryId, boostTotal]) => ({ entryId, kind: 'skill', boostTotal })) });
  const stats = { ...computeTowerStats(t), critChance: 0, accuracy: 1 };
  return { damage: stats.damage, hit: (c: CombatEnemy, all = [c], times = 1) => { for (let i = 0; i < times; i++) resolveTowerAttack(t, stats, c, all, new SeededRng(1), cb); } };
}
function creep(armor = 50, x = 20): CombatEnemy {
  const c = createEnemyInstance(`c${x}`, 'whale', 1, [{ x: 0, y: 0 }, { x: 9000, y: 0 }]);
  return Object.assign(c, { x, y: 0, hp: 1e6, maxHp: 1e6, armor, evasion: 0 });
}

describe('Shred banners', () => {
  it('has eight banners, each with a growth type', () => {
    const list = getSkillsForTowerTypes(['armor_reduction']);
    expect(list).toHaveLength(8);
    expect(list.every((s) => s.curve)).toBe(true);
  });

  it('strips 5 armor per hit, 5 times, and Deep Shred and Max Stacks raise that', () => {
    const strip = (slots: [string, number][]) => { const c = creep(); shredder(slots).hit(c, [c], 20); return c.armorShred!.stacks * c.armorShred!.stripPerStack; };
    expect(strip([])).toBe(25);
    expect(strip([['shred_strip_amount', 6]])).toBeCloseTo(25 * 1.1 ** 6, 5);
    expect(strip([['shred_max_stacks', 6]])).toBe(45);
    expect(strip([['shred_max_stacks', 12]])).toBe(65);
  });

  it('Exposed Core only adds damage at full stacks, and does not remove the armor', () => {
    const c = creep();
    const t = shredder([['shred_vuln_amp', 6]]);
    const loss = () => { const hp = c.hp; t.hit(c); return hp - c.hp; };
    t.hit(c, [c], 3);
    expect(loss()).toBeCloseTo((t.damage * 25) / (25 + 30), 4);
    expect(loss()).toBeCloseTo((t.damage * 1.12 * 25) / (25 + 25), 4);
  });

  it('Fracture Spray shreds creeps near the target only', () => {
    const c = creep(); const near = creep(50, 20 + HEX); const far = creep(50, 20 + 2 * HEX);
    shredder([['shred_splash_fracture', 6]]).hit(c, [c, near, far]);
    expect([c, near, far].map((e) => e.armorShred?.stacks ?? 0)).toEqual([1, 1, 0]);
    expect(near.hp).toBe(1e6);
  });

  it('Cripple slows for each stack and stops at 60%, while shred lasts', () => {
    const c = creep();
    const t = shredder([['shred_cripple_slow', 6]]);
    t.hit(c);
    expect(getCreepSlow(c)).toBeCloseTo(0.06, 5);
    t.hit(c, [c], 9);
    expect(getCreepSlow(c)).toBeCloseTo(0.3, 5);
    c.armorShred!.stacks = 13;
    expect(getCreepSlow(c)).toBeCloseTo(0.6, 5);
    for (let i = 0; i < 250; i++) tickEnemies([c], 1 / 60, 1, tick);
    expect(getCreepSlow(c)).toBe(0);
  });

  it('Corrosion removes armor for good but shred ends sooner, and Fracture Hold makes it last', () => {
    const c = creep();
    shredder([['shred_corrosion', 6]]).hit(c, [c], 2);
    expect(c.armor).toBeCloseTo(44, 5);
    expect(c.armorShred!.remainingSec).toBeCloseTo(4 * 0.52, 5);
    const d = creep();
    shredder([['shred_duration', 6]]).hit(d);
    expect(d.armorShred!.remainingSec).toBeCloseTo(value('shred_duration', 6).effectiveValue, 5);
    expect(value('shred_duration', 6).effectiveValue).toBeCloseTo(7.74, 2);
  });

  it('Splinter needs a creep with no armor left', () => {
    const t = shredder([['shred_splinter', 6]]);
    const loss = (armor: number) => { const c = creep(armor); t.hit(c); return 1e6 - c.hp; };
    expect(loss(5)).toBeCloseTo(t.damage * (1 + value('shred_splinter', 6).effectiveValue), 4);
    expect(loss(6)).toBeCloseTo(calculateMitigatedDamage(t.damage, 1), 4);
  });

  it('two Shred towers share stacks and keep the better value of each', () => {
    const c = creep();
    shredder([['shred_strip_amount', 6]]).hit(c);
    shredder([['shred_vuln_amp', 6]]).hit(c);
    expect(c.armorShred).toMatchObject({ stacks: 2, maxStacks: 5 });
    expect(c.armorShred!.stripPerStack).toBeCloseTo(5 * 1.1 ** 6, 5);
    expect(c.armorShred!.vuln).toBeCloseTo(0.12, 5);
  });
});
