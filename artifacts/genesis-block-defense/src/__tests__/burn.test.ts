import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { SeededRng } from '@/core/rng';
import { HEX_SIZE } from '@/core/hex';
import { getTileCellsOf } from '@/systems/tileGen';
import { createEnemyInstance, tickEnemies } from '@/systems/spawning';
import { BURN_CONFIG, burnDamagePerSec, resolveTowerAttack, spreadBurns, type ActiveDot, type CombatEnemy } from '@/systems/combat';
import { computeTowerStats } from '@/systems/targeting';

const HEX = HEX_SIZE * Math.sqrt(3);
const cb = { onVfx: () => {}, onEnemyKilled: () => {}, onEnemyDamaged: () => {} };
const tick = { onVfx: () => {}, onEnemyLeaked: () => {}, onSpawnExtraEnemy: () => {}, onDotKilled: () => {}, nextEnemyId: () => 'x' };

function creep(id: string, x = 10, armor = 0): CombatEnemy {
  const c = createEnemyInstance(id, 'whale', 1, [{ x: 0, y: 0 }, { x: 9000, y: 0 }]);
  Object.assign(c, { x, y: 0, hp: 1e6, maxHp: 1e6, armor, evasion: 0 });
  return c;
}
function burnTower(slots: [string, number][], id = 't') {
  const e = new GameEngine(1337);
  e.state.economy.fiat = 1e6;
  const t = e.placeTower(getTileCellsOf(e.state.tiles[1]).find((c) => e.canPlaceTowerAt(c))!, 'dot')!;
  Object.assign(t, { id, x: 0, y: 0, powerShare: 1, slots: slots.map(([entryId, boostTotal]) => ({ entryId, kind: 'skill', boostTotal })) });
  const stats = { ...computeTowerStats(t), critChance: 0, accuracy: 1 };
  const rng = new SeededRng(1);
  return { damage: stats.damage, hit: (c: CombatEnemy) => resolveTowerAttack(t, stats, c, [c], rng, cb) };
}
const burn = (id: string, dps: number, spreadHex = 0, more: Partial<ActiveDot> = {}): ActiveDot => ({ id, damagePerSec: dps, remainingSec: 3, spreadRadiusPx: spreadHex * HEX, sourceTowerId: 't', ...more });
/** HP lost while the burns run for `sec` seconds. */
function burnFor(c: CombatEnemy, sec: number) {
  const hp = c.hp;
  for (let i = 0; i < Math.round(sec * 60); i++) tickEnemies([c], 1 / 60, 1, tick);
  return hp - c.hp;
}

describe('Burn', () => {
  it('armor counts at half strength per second, not on every tick', () => {
    const c = creep('a', 10, 10);
    c.dots = [burn('b', 60)];
    expect(burnFor(c, 3)).toBeCloseTo(60 * (25 / 30) * 3, 0);
  });

  it('a hit burns for 40% per second and a second hit only renews it', () => {
    const t = burnTower([]);
    const c = creep('a');
    t.hit(c);
    t.hit(c);
    expect(c.dots).toHaveLength(1);
    expect(c.dots[0].damagePerSec).toBeCloseTo(t.damage * 0.4, 3);
    expect(c.dots[0].spreadRadiusPx).toBe(0);
  });

  it('Extra Burn Stacks adds a 2nd burn at 6 boosts and a 3rd at 12', () => {
    for (const [n, count] of [[6, 2], [12, 3]]) {
      const t = burnTower([['dot_stack_cap', n]]);
      const c = creep('a');
      for (let i = 0; i < 6; i++) t.hit(c);
      expect(c.dots).toHaveLength(count);
    }
  });

  it('Acidic Hash lowers armor for hits from every tower', () => {
    const acid = burnTower([['dot_armor_pierce', 12]]);
    const plain = burnTower([]);
    const c = creep('a', 10, 50);
    const loss = () => { const hp = c.hp; plain.hit(c); return hp - c.hp; };
    const before = loss();
    acid.hit(c);
    const left = 50 - 20 * (1 - 0.88 ** 12);
    expect(loss() / before).toBeCloseTo(75 / (left + 25), 3);
  });

  it('each Burn tower has its own burn on a creep', () => {
    const one = burnTower([]);
    const two = burnTower([], 'other');
    const c = creep('a');
    one.hit(c);
    two.hit(c);
    one.hit(c);
    expect(c.dots).toHaveLength(2);
  });

  it('Contagion stacks on the burn a creep already has, but the same burn never stacks twice', () => {
    const dead = creep('dead');
    const near = creep('near', 10 + HEX);
    const far = creep('far', 10 + 3 * HEX);
    dead.dots = [burn('dead:0', 10, 1.6)];
    near.dots = [burn('near:0', 30)];
    dead.alive = false;
    spreadBurns(dead, [dead, near, far]);
    spreadBurns(dead, [dead, near, far]);
    expect(near.dots.map((b) => b.damagePerSec)).toEqual([30, 10]);
    expect(far.dots).toHaveLength(0);
    expect(burnFor(near, 1)).toBeCloseTo(40, 0);
  });

  it('a creep catches at most 5 burns and keeps the strongest', () => {
    const near = creep('near');
    for (let i = 1; i <= 8; i++) {
      const d = creep(`d${i}`);
      d.dots = [burn(`d${i}:0`, i, 1.6)];
      spreadBurns(d, [near]);
    }
    expect(near.dots).toHaveLength(BURN_CONFIG.maxCaught);
    expect(Math.min(...near.dots.map((b) => b.damagePerSec))).toBe(4);
  });

  it('Extra Burn Stacks lets a creep catch 1 more burn per boost', () => {
    const t = burnTower([['dot_stack_cap', 2]]);
    const near = creep('near');
    t.hit(near);
    for (let i = 1; i <= 12; i++) {
      const d = creep(`d${i}`);
      d.dots = [burn(`d${i}:0`, i, 1.6)];
      spreadBurns(d, [near]);
    }
    expect(near.dots.filter((b) => b.caught)).toHaveLength(BURN_CONFIG.maxCaught + 2);
  });

  it('Smolder grows while it burns, and Flash Fire burns harder but ends sooner', () => {
    expect(burnDamagePerSec(burn('b', 10, 0, { growth: 0.1, ageSec: 3 }))).toBeCloseTo(13, 5);
    expect(burnDamagePerSec(burn('b', 10, 0, { growth: 0.1, ageSec: 99 }))).toBeCloseTo(16, 5);
    const t = burnTower([['dot_flash_fire', 5]]);
    const c = creep('a');
    t.hit(c);
    expect(c.dots[0].damagePerSec).toBeCloseTo(t.damage * 0.4 * 1.75, 3);
    expect(c.dots[0].remainingSec).toBeCloseTo(3 * 0.7, 3);
  });

  it('a creep killed by its burn still passes it on', () => {
    const c = creep('a');
    c.hp = 0.01;
    c.dots = [burn('a:0', 60, 1.6, { remainingSec: 0.001 })];
    tickEnemies([c], 1 / 60, 1, tick);
    expect(c.alive).toBe(false);
    expect(c.dots).toHaveLength(1);
  });
});
