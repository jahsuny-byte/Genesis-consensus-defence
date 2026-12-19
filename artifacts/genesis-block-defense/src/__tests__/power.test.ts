import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { hexKey } from '@/core/hex';
import { getTileCellsOf } from '@/systems/tileGen';
import { getPowerTotals, powerBuildCost } from '@/systems/power';
import { POWER_SOURCES } from '@/data/economy';

describe('power buildings', () => {
  it('places a plant on a cell, adds output, blocks the cell, and refunds 80% on demolish', () => {
    const e = new GameEngine(77);
    e.state.economy.fiat = 1000;
    const tile = e.state.tiles[1];
    const cell = getTileCellsOf(tile).find((c) => e.canPlacePowerAt(c))!;
    const before = getPowerTotals(e.state.economy).production;
    e.setPowerPlacement({ kind: 'plant', plant: 'wind' });
    const b = e.placePowerBuilding(cell)!;
    expect(b).not.toBeNull();
    expect(b.tileId).toBe(tile.id);
    expect(e.state.powerPlacement).toBeNull();
    const cost = powerBuildCost({ kind: 'plant', plant: 'wind' });
    expect(e.state.economy.fiat).toBeCloseTo(1000 - cost, 2);
    expect(getPowerTotals(e.state.economy).production).toBe(before + POWER_SOURCES.wind.production);
    expect(e.canPlaceTowerAt(cell)).toBe(false);
    expect(e.state.tiles[1].paths.every((p) => p.every((c) => hexKey(c) !== hexKey(cell)))).toBe(true);
    e.demolishPowerBuilding(b.id);
    expect(e.state.economy.fiat).toBeCloseTo(1000 - cost * 0.2, 2);
    expect(e.canPlaceTowerAt(cell)).toBe(true);
  });

  it('batteries add storage and discharge', () => {
    const e = new GameEngine(78);
    e.state.economy.fiat = 1000;
    const cell = getTileCellsOf(e.state.tiles[1]).find((c) => e.canPlacePowerAt(c))!;
    const before = getPowerTotals(e.state.economy);
    e.placePowerBuilding(cell, { kind: 'battery', batteryLevel: 2 });
    const after = getPowerTotals(e.state.economy);
    expect(after.capacity).toBeGreaterThan(before.capacity);
    expect(after.maxDischarge).toBeGreaterThan(before.maxDischarge);
  });
});
