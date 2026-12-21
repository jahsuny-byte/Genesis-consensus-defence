import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { getTileCellsOf } from '@/systems/tileGen';
import { SKILL_HASH_CONFIG } from '@/data/bannerRules';
import { computeTowerPowerShares } from '@/systems/power';

/** Puts a solar plant and a Lead-Acid battery on the first build tile, then up to n towers. */
function buildTile(engine: GameEngine, n: number) {
  engine.state.economy.fiat = 1e6;
  const tile = engine.state.tiles.find((t) => !t.isBase)!;
  const cells = getTileCellsOf(tile);
  engine.placePowerBuilding(cells.find((c) => engine.canPlacePowerAt(c))!, { kind: 'plant', plant: 'solar' });
  engine.placePowerBuilding(cells.find((c) => engine.canPlacePowerAt(c))!, { kind: 'battery', batteryLevel: 1 });
  const out = [];
  for (const c of cells) {
    if (out.length >= n) break;
    if (engine.canPlaceTowerAt(c)) { const t = engine.placeTower(c); if (t) out.push(t); }
  }
  return out;
}

describe('per-tile brownout', () => {
  it('a tile serves towers until its power runs out; the rest brown out', () => {
    const econ = { powerSource: 'solar' as const, storageLevel: 1, energy: 0, powerBuildings: [] };
    const towers = [1, 2, 3, 4, 5, 6].map((i) => ({ id: `t${i}`, q: i, r: 0, tileId: 'base', draw: 10 }));
    const s = computeTowerPowerShares(econ, towers, 'base');
    // Starter solar makes 45 with an empty battery: 4 towers powered, 1 at half, 1 off.
    expect([...s.values()].filter((v) => v === 1).length).toBe(4);
    expect([...s.values()].filter((v) => v === 0.5).length).toBe(1);
    // A tile with no plant or battery of its own gets nothing.
    expect(computeTowerPowerShares(econ, [{ id: 'x', q: 9, r: 9, tileId: 'other', draw: 10 }], 'base').get('x')).toBe(0);
  });

  it('a brownout lowers hash income and skills turn off newest first', () => {
    const engine = new GameEngine(11);
    const towers = buildTile(engine, 8);
    expect(towers.length).toBeGreaterThanOrEqual(6);
    // Find a tower that stays powered in the brownout, to hold the skills.
    engine.state.economy.energy = 0;
    engine.updatePowerShares();
    const holder = towers.find((t) => t.powerShare === 1)!;
    engine.state.economy.energy = 1000; // battery full: solar 45 + battery 60 powers every tower
    engine.updatePowerShares();
    expect(towers.every((t) => t.powerShare === 1)).toBe(true);
    const fullIncome = engine.getRigLoad().hash;

    // Three skills on one tower, turned on in order 1, 2, 3, costing 40 + 30 + 30.
    SKILL_HASH_CONFIG.costPerUnit = 10;
    holder.slots = [
      { kind: 'skill', entryId: 'chain_bounces', boostTotal: 4, lastPick: 1, activeSeq: 1 },
      { kind: 'skill', entryId: 'chain_jump_range', boostTotal: 3, lastPick: 2, activeSeq: 2 },
      { kind: 'skill', entryId: 'chain_fork_chance', boostTotal: 3, lastPick: 3, activeSeq: 3 },
    ] as never;
    engine.activateSkillsWithSpareHash();
    expect(holder.slots.every((s) => !s.inactive)).toBe(true);

    // Battery drained: only the solar plant (45) powers the tile, so some towers brown out.
    engine.state.economy.energy = 0;
    engine.updatePowerShares();
    const browned = towers.filter((t) => (t.powerShare ?? 1) < 1).length;
    const lowIncome = engine.getRigLoad().hash;
    expect(lowIncome).toBeLessThan(fullIncome);
    expect(holder.powerShare).toBe(1);

    engine.activateSkillsWithSpareHash();
    const off = holder.slots.map((s) => !!s.inactive);
    // Turn-off goes newest first: skill 3 before skill 2 before skill 1.
    const firstOff = off.indexOf(true);
    expect(firstOff).toBeGreaterThanOrEqual(0);
    for (let i = firstOff; i < off.length; i++) expect(off[i]).toBe(true);
    expect(off[0]).toBe(lowIncome < 40);
    SKILL_HASH_CONFIG.costPerUnit = 25;
  });

  it('a browned-out tower loses its banners and its skills cost no hash', () => {
    const engine = new GameEngine(11);
    const [t] = buildTile(engine, 1);
    t.slots = [{ kind: 'skill', entryId: 'chain_bounces', boostTotal: 2, lastPick: 1, activeSeq: 1 }] as never;
    t.powerShare = 0.5;
    expect(engine.getTowerSkillHashDraw(t)).toBe(0);
    expect(engine.getTowerHashRate(t)).toBeCloseTo(20 * 0.5, 1);
  });
});
