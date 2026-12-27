import { describe, expect, it } from 'vitest';
import { DIFFICULTY_PRESETS, getSkillsForTowerTypes } from '@/data/bannerRules';
import type { EnemyTypeId } from '@/data/enemies';
import { GameEngine } from '@/core/state';
import { SeededRng } from '@/core/rng';
import { getTileCellsOf } from '@/systems/tileGen';
import { createEnemyInstance, tickEnemies } from '@/systems/spawning';
import { applyMark, calculateMitigatedDamage, getDodge, getExtraDamage, isJammed, resolveTowerAttack, type CombatEnemy } from '@/systems/combat';
import { computeTowerStats } from '@/systems/targeting';
import { buildOfferCard, evaluateTowerSkill } from '@/systems/bannerSystem';

const D = DIFFICULTY_PRESETS.standard;
const cb = { onVfx: () => {}, onEnemyKilled: () => {}, onEnemyDamaged: () => {} };
const value = (id: Parameters<typeof evaluateTowerSkill>[0], n: number) => evaluateTowerSkill(id, n, D).effectiveValue;
const none = { vuln: 0, spook: 0, haste: 0, dodgeLoss: 0 };

function tower(slots: [string, number][] = [], type: 'long_range' | 'chain' = 'long_range') {
  const e = new GameEngine(1337);
  e.state.economy.fiat = 1e6;
  const t = e.placeTower(getTileCellsOf(e.state.tiles[1]).find((c) => e.canPlaceTowerAt(c))!, type)!;
  Object.assign(t, { x: 0, y: 0, powerShare: 1, slots: slots.map(([entryId, boostTotal]) => ({ entryId, kind: 'skill', boostTotal })) });
  const stats = { ...computeTowerStats(t), critChance: 0, accuracy: 1 };
  return { stats, hit: (c: CombatEnemy, all = [c]) => { const hp = c.hp; resolveTowerAttack(t, stats, c, all, new SeededRng(1), cb); return hp - c.hp; } };
}
function creep(type: EnemyTypeId = 'whale', x = 20): CombatEnemy {
  const c = createEnemyInstance(`${type}${x}`, type, 1, [{ x: 0, y: 0 }, { x: 9000, y: 0 }]);
  return Object.assign(c, { x, hp: 1e6, maxHp: 1e6, armor: 0, evasion: 0 });
}
function tick(list: CombatEnemy[], sec: number) {
  let spawned = 0;
  for (let i = 0; i < Math.round(sec * 60); i++) tickEnemies(list, 1 / 60, 1, { onVfx: () => {}, onEnemyLeaked: () => {}, onSpawnExtraEnemy: () => { spawned++; }, onDotKilled: () => {}, nextEnemyId: () => 'x' });
  return spawned;
}

describe('Relay banners', () => {
  it('has eight banners, each with a growth type', () => {
    const list = getSkillsForTowerTypes(['long_range']);
    expect(list).toHaveLength(8);
    expect(list.every((s) => s.curve)).toBe(true);
  });

  it('marks for 2 seconds with no effect, and Long Signal makes it last', () => {
    const c = creep();
    const plain = tower();
    expect(plain.hit(c)).toBeCloseTo(plain.stats.damage, 5);
    expect(plain.hit(c)).toBeCloseTo(plain.stats.damage, 5);
    tick([c], 1.9);
    expect(c.mark).toBeTruthy();
    tick([c], 0.2);
    expect(c.mark).toBeFalsy();
    tower([['relay_long_signal', 6]]).hit(c);
    expect(c.mark!.remainingSec).toBeCloseTo(value('relay_long_signal', 6), 5);
  });

  it('Target Mark and Spook add up for every tower, and stop at +100% with Exposed Core', () => {
    const c = creep();
    const arc = tower([], 'chain');
    const before = arc.hit(c);
    tower([['relay_mark', 6]]).hit(c);
    tower([['relay_spook', 6]]).hit(c);
    expect(arc.hit(c) / before).toBeCloseTo(1 + value('relay_mark', 6) + 0.48, 5);
    applyMark(c, { ...none, remainingSec: 2, vuln: 0.4, spook: 0.64 });
    c.armorShred = { stacks: 5, maxStacks: 5, stripPerStack: 5, remainingSec: 4, vuln: 0.6, slowPerStack: 0 };
    expect(calculateMitigatedDamage(10, 0, false, c.armorShred, 0, getExtraDamage(c))).toBeCloseTo(20, 5);
  });

  it('the mark also raises burn damage', () => {
    const burnLoss = (marked: boolean) => {
      const c = creep();
      c.dots = [{ id: 'b', damagePerSec: 60, remainingSec: 9, spreadRadiusPx: 0, sourceTowerId: 't' }];
      if (marked) applyMark(c, { ...none, remainingSec: 9, vuln: 0.4 });
      tick([c], 1);
      return 1e6 - c.hp;
    };
    expect(burnLoss(true) / burnLoss(false)).toBeCloseTo(1.4, 3);
  });

  it('Spook makes marked creeps walk faster', () => {
    const [a, b] = [creep(), creep()];
    tower([['relay_spook', 6]]).hit(b);
    tick([a, b], 1);
    expect(b.distanceTraveled / a.distanceTraveled).toBeCloseTo(1.24, 3);
  });

  it('Opening Shot only raises the first hit on each creep', () => {
    const t = tower([['relay_opening', 6]]);
    const [a, b] = [creep(), creep()];
    expect(t.hit(a)).toBeCloseTo(t.stats.damage * 1.08 ** 6, 3);
    expect(t.hit(a)).toBeCloseTo(t.stats.damage, 3);
    expect(t.hit(b)).toBeCloseTo(t.stats.damage * 1.08 ** 6, 3);
  });

  it('Split Signal shots neither get nor use up the Opening Shot bonus', () => {
    const t = tower([['relay_opening', 6], ['relay_split_signal', 6]]);
    const [a, b] = [creep('whale', 20), creep('whale', 30)];
    t.hit(a, [a, b]);
    expect(1e6 - b.hp).toBeCloseTo(t.stats.damage * 0.3, 3);
    expect(t.hit(b, [b])).toBeCloseTo(t.stats.damage * 1.08 ** 6, 3);
  });

  it('Tracer lowers dodge while marked', () => {
    const c = Object.assign(creep(), { evasion: 0.5 });
    expect(getDodge(c)).toBe(0.5);
    tower([['relay_tracer', 6]]).hit(c);
    expect(getDodge(c)).toBeCloseTo(0.26, 5);
  });

  it('Cross-Check counts each different effect on the creep', () => {
    const t = tower([['relay_cross_check', 6]]);
    const c = creep();
    expect(t.hit(c)).toBeCloseTo(t.stats.damage, 3);
    c.slows = [{ amount: 0.2, remainingSec: 1 }];
    c.dots = [{ id: 'b', damagePerSec: 1, remainingSec: 9, spreadRadiusPx: 0, sourceTowerId: 't' }];
    expect(t.hit(c)).toBeCloseTo(t.stats.damage * 1.36, 3);
  });

  it('Split Signal hits and marks two more creeps for 30% damage at 6 boosts', () => {
    const t = tower([['relay_split_signal', 6]]);
    const list = [20, 30, 40, 50].map((x) => Object.assign(creep('whale', x), { distanceTraveled: x }));
    t.hit(list[0], list);
    expect(list.map((c) => Math.round(((1e6 - c.hp) / t.stats.damage) * 100))).toEqual([100, 0, 30, 30]);
    expect(list.map((c) => !!c.mark)).toEqual([true, false, true, true]);
  });

  it('Jammer stops at 75% of the time between two shots, then the creep is immune for 3 seconds', () => {
    const t = tower([['relay_jammer', 12]]);
    const c = creep('rug_puller');
    t.hit(c);
    expect(c.jamSec!).toBeCloseTo(Math.min(1.2, 0.75 / t.stats.attackSpeed), 5);
    tick([c], 1.3);
    t.hit(c);
    expect(isJammed(c)).toBe(false);
    tick([c], 3);
    t.hit(c);
    expect(isJammed(c)).toBe(true);
    const boss = creep('attacker_51');
    t.hit(boss);
    expect(isJammed(boss)).toBe(false);
  });

  it('Jammer holds back teleporting, copying and healing', () => {
    const jam = (c: CombatEnemy) => Object.assign(c, { jamSec: 1 });
    const rug = jam(Object.assign(creep('rug_puller'), { hp: 100 }));
    rug.path = [0, 100, 200, 300, 9000].map((x) => ({ x, y: 0 }));
    tick([rug], 0.5);
    expect(rug.hasTeleported).toBe(false);
    tick([rug], 0.6);
    expect(rug.hasTeleported).toBe(true);
    const twin = jam(Object.assign(creep('double_spender'), { distanceTraveled: 8000 }));
    expect(tick([twin], 0.5)).toBe(0);
    expect(tick([twin], 0.6)).toBe(1);
    const healer = jam(creep('market_maker'));
    const hurt = Object.assign(creep(), { hp: 5e5 });
    tick([healer, hurt], 0.5);
    expect(hurt.hp).toBe(5e5);
    tick([healer, hurt], 0.6);
    expect(hurt.hp).toBeGreaterThan(5e5);
  });

  it('a Hard Fork killed while jammed does not split', () => {
    const copies = (jamSec: number) => {
      const e = new GameEngine(1337) as unknown as { state: GameEngine['state']; handleEnemyDeath: (c: CombatEnemy, k: null, b: number) => void };
      e.handleEnemyDeath(Object.assign(creep('hard_fork'), { alive: false, jamSec }), null, 1);
      return e.state.enemies.length;
    };
    expect([copies(0), copies(1)]).toEqual([2, 0]);
  });

  it('Spook shows its downside as faster, not as a minus', () => {
    expect(buildOfferCard('relay_spook', 'skill', 'new_slot', 0, 0, 'rare', D, 1, []).drawbackText).toBe('creeps walk 8% faster');
  });
});
