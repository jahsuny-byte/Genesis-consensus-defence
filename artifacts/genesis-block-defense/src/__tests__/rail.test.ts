import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { SeededRng } from '@/core/rng';
import { getTileCellsOf } from '@/systems/tileGen';
import { createEnemyInstance, tickEnemies } from '@/systems/spawning';
import { applyKnockback, resolveTowerAttack, type CombatEnemy } from '@/systems/combat';
import { computeTowerStats } from '@/systems/targeting';
import { HEX_SIZE } from '@/core/hex';

const HEX = HEX_SIZE * Math.sqrt(3);
const cb = { onVfx: () => {}, onEnemyKilled: () => {}, onEnemyDamaged: () => {} };
const tick = { onVfx: () => {}, onEnemyLeaked: () => {}, onSpawnExtraEnemy: () => {}, onDotKilled: () => {}, nextEnemyId: () => 'x' };

function rail(slots: [string, number][]) {
  const e = new GameEngine(1337);
  e.state.economy.fiat = 1e6;
  const t = e.placeTower(getTileCellsOf(e.state.tiles[1]).find((c) => e.canPlaceTowerAt(c))!, 'penetration')!;
  t.x = 0;
  t.y = 0;
  t.powerShare = 1;
  t.slots = slots.map(([entryId, boostTotal]) => ({ entryId, kind: 'skill', boostTotal }));
  return t;
}
/** A line of creeps straight ahead of the tower. */
function line(n: number): CombatEnemy[] {
  return Array.from({ length: n }, (_, i) => {
    const c = createEnemyInstance(`c${i}`, 'whale', 1, [{ x: 0, y: 0 }, { x: 400, y: 0 }]);
    Object.assign(c, { x: 20 + i * 10, y: 0, hp: 1e6, maxHp: 1e6, armor: 0, evasion: 0 });
    return c;
  });
}
function shoot(slots: [string, number][], n = 10) {
  const t = rail(slots);
  const creeps = line(n);
  const stats = { ...computeTowerStats(t), critChance: 0, accuracy: 1 };
  resolveTowerAttack(t, stats, creeps[0], creeps, new SeededRng(1), cb);
  return creeps.map((c) => (1e6 - c.hp) / stats.damage);
}
const hitCount = (d: number[]) => d.filter((x) => x > 0).length;

describe('Drill banners', () => {
  it('pierces one creep for half damage, and more with banners', () => {
    const base = shoot([]);
    expect(hitCount(base)).toBe(2);
    expect(base[1]).toBeCloseTo(0.5, 3);
    expect(hitCount(shoot([['pierce_count', 6]]))).toBe(4);
    expect(hitCount(shoot([['pierce_count', 12]]))).toBe(6);
  });

  it('Hammer Drill takes 2 pierces away but blocks no banner', () => {
    expect(hitCount(shoot([['pierce_heavy_slug', 1]]))).toBe(1);
    expect(hitCount(shoot([['pierce_heavy_slug', 6], ['pierce_count', 6]]))).toBe(2);
    expect(hitCount(shoot([['pierce_heavy_slug', 6], ['pierce_count', 12]]))).toBe(4);
    const speed = (n: number) => computeTowerStats(rail([['pierce_heavy_slug', n]])).attackSpeed / computeTowerStats(rail([])).attackSpeed;
    expect(speed(1)).toBeCloseTo(0.88, 5);
    expect(speed(8)).toBeCloseTo(0.74, 5);
    expect(speed(20)).toBeCloseTo(0.74, 5);
  });

  it('knockback slides a creep back along its path, around corners, and has a cooldown', () => {
    const c = createEnemyInstance('k', 'whale', 1, [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }]);
    Object.assign(c, { x: 50, y: 10, waypointIdx: 2, distanceTraveled: 60 });
    applyKnockback(c, 1);
    for (let i = 0; i < 15; i++) tickEnemies([c], 1 / 60, 1, tick);
    expect(c.y).toBeCloseTo(0, 5);
    expect(c.x).toBeCloseTo(60 - HEX, 3);
    expect(c.waypointIdx).toBe(1);
    expect(c.distanceTraveled).toBeCloseTo(60 - HEX, 3);
    applyKnockback(c, 1);
    expect(c.pushPx).toBeLessThan(1e-6);
    c.pushImmuneSec = 0;
    applyKnockback(c, 50);
    for (let i = 0; i < 60; i++) tickEnemies([c], 1 / 60, 1, tick);
    expect(c.x).toBeCloseTo(0, 5);
    expect(c.distanceTraveled).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < 5; i++) { c.pushImmuneSec = 0; applyKnockback(c, 1); }
    expect(c.pushCount).toBe(3);
  });

  it('Breakthrough needs a wounded creep, Fault Line needs shred, Deep Bore needs repeat shots', () => {
    const t = rail([['pierce_execute', 6], ['pierce_marksman', 5]]);
    const [c] = line(1);
    const stats = { ...computeTowerStats(t), critChance: 0, accuracy: 1 };
    const hit = () => { const h = c.hp; resolveTowerAttack(t, stats, c, [c], new SeededRng(1), cb); return (h - c.hp) / stats.damage; };
    expect(hit()).toBeCloseTo(1, 2);
    expect(hit()).toBeCloseTo(1.1, 2);
    c.hp = 5e5;
    c.shotsBy = {};
    expect(hit()).toBeCloseTo(1 + (1.075 ** 6 - 1) / 2, 2);
    expect(shoot([['pierce_breach', 6]])[0]).toBeCloseTo(1, 3);
  });
});
