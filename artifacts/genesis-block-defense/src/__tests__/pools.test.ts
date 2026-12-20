import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { hexDistance, hexKey } from '@/core/hex';
import { getTileCellsOf } from '@/systems/tileGen';
import { computeTowerStats } from '@/systems/targeting';
import { MERGE_CONFIG, getPoolAura, getPoolName, getSlotsForTier } from '@/data/pools';
import type { AttackModifierId } from '@/data/modifiers';

function freeCells(engine: GameEngine) {
  const out = [];
  for (const tile of engine.state.tiles) {
    for (const c of getTileCellsOf(tile)) if (engine.canPlaceTowerAt(c)) out.push(c);
  }
  return out;
}

/** Places two rigs on adjacent free cells. */
function placePair(engine: GameEngine, a: AttackModifierId, b: AttackModifierId) {
  const cells = freeCells(engine);
  for (const c1 of cells) {
    const c2 = cells.find((c) => hexKey(c) !== hexKey(c1) && hexDistance(c, c1) === 1);
    if (!c2) continue;
    engine.state.economy.hash = 99999;
    engine.setSelectedBuildType(a);
    const t1 = engine.placeTower(c1)!;
    engine.setSelectedBuildType(b);
    const t2 = engine.placeTower(c2)!;
    return [t1, t2];
  }
  throw new Error('no adjacent cells');
}

// Paused: merging is retired (rig tiers replace it).
describe.skip('Pools', () => {
  it('names pools and gives tier slots 3/4/5', () => {
    expect(getSlotsForTier(1)).toBe(3);
    expect(getSlotsForTier(2)).toBe(4);
    expect(getSlotsForTier(3)).toBe(5);
    expect(getPoolName(['splash', 'splash'])).toBe('Thermal Pool');
    expect(getPoolAura(['splash', 'splash'])).toBe('pure');
    expect(getPoolAura(['chain', 'splash'])).toBe('latency');
    expect(getPoolAura(['splash', 'chain'])).toBe('latency');
  });

  it('blocks merges below the level, out of range, or without hash', () => {
    const engine = new GameEngine(11);
    const [a, b] = placePair(engine, 'chain', 'splash');
    expect(engine.getMergeBlocker(a, b)).toMatch(/level/);
    a.level = b.level = MERGE_CONFIG.minLevel;
    expect(engine.getMergeBlocker(a, b)).toBeNull();
    engine.state.economy.hash = 0;
    expect(engine.getMergeBlocker(a, b)).toMatch(/hash/);
  });

  it('keeps the 4 most picked banners, ties to the most recent, reset to level 1', () => {
    const engine = new GameEngine(12);
    const [a, b] = placePair(engine, 'chain', 'splash');
    a.level = b.level = MERGE_CONFIG.minLevel;
    a.slots = [
      { entryId: 'damage', kind: 'stat', boostTotal: 3, picks: 3, lastPick: 1 },
      { entryId: 'range', kind: 'stat', boostTotal: 1, picks: 1, lastPick: 2 },
      { entryId: 'crit', kind: 'stat', boostTotal: 1, picks: 1, lastPick: 9 },
    ];
    b.slots = [
      { entryId: 'damage', kind: 'stat', boostTotal: 1, picks: 1, lastPick: 3 },
      { entryId: 'accuracy', kind: 'stat', boostTotal: 2, picks: 2, lastPick: 4 },
      { entryId: 'corruption', kind: 'stat', boostTotal: 1, picks: 1, lastPick: 7 },
    ];
    engine.state.economy.hash = 99999;
    const pool = engine.mergeTowers(a.id, b.id)!;
    expect(pool).toBeTruthy();
    expect(pool.tier).toBe(2);
    expect(pool.level).toBe(1);
    expect(engine.state.towers.find((t) => t.id === b.id)).toBeUndefined();
    // damage 4 picks, accuracy 2, then ties at 1: crit (9) beats corruption (7) beats range (2).
    expect(pool.slots.map((s) => s.entryId)).toEqual(['damage', 'accuracy', 'crit', 'corruption']);
    expect(pool.slots.every((s) => s.picks === 1)).toBe(true);
    expect(engine.getTowerDisplayName(pool)).toBe('Latency Pool');
  });

  it('pool stats beat a rig of the same level', () => {
    const engine = new GameEngine(13);
    const [a, b] = placePair(engine, 'splash', 'splash');
    const rig = computeTowerStats(a, false, engine.state.difficultyConfig);
    a.level = b.level = MERGE_CONFIG.minLevel;
    engine.state.economy.hash = 99999;
    const pool = engine.mergeTowers(a.id, b.id)!;
    a.slots = [];
    const ps = computeTowerStats(pool, false, engine.state.difficultyConfig);
    expect(ps.damage * ps.attackSpeed).toBeGreaterThan(rig.damage * rig.attackSpeed);
  });

  it('relay rig hits harder, slower, and further', () => {
    const engine = new GameEngine(14);
    const [arc, relay] = placePair(engine, 'chain', 'long_range');
    const s1 = computeTowerStats(arc, false, engine.state.difficultyConfig);
    const s2 = computeTowerStats(relay, false, engine.state.difficultyConfig);
    expect(s2.damage).toBeGreaterThan(s1.damage);
    expect(s2.attackSpeed).toBeLessThan(s1.attackSpeed);
    expect(s2.rangeHex).toBeGreaterThan(s1.rangeHex);
  });
});
