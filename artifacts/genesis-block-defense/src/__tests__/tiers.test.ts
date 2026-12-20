import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { getTileCellsOf } from '@/systems/tileGen';
import { getTierStatPoints, getTowerTypeStats } from '@/data/towers';
import { getSlotsForTier } from '@/data/pools';

function place(engine: GameEngine) {
  for (const tile of engine.state.tiles) for (const c of getTileCellsOf(tile)) if (engine.canPlaceTowerAt(c)) return engine.placeTower(c)!;
  throw new Error('no cell');
}

describe('rig tiers', () => {
  it('slots are 1/2/2/3 and each tier adds 5 stat points', () => {
    expect([1, 2, 3, 4].map(getSlotsForTier)).toEqual([1, 2, 2, 3]);
    expect([1, 2, 3, 4].map(getTierStatPoints)).toEqual([0, 5, 10, 15]);
  });

  it('upgrading costs fiat, raises rated hash, and grants a banner of the tier rarity', () => {
    const engine = new GameEngine(5);
    engine.state.economy.fiat = 10000;
    const t = place(engine);
    expect(t.tier ?? 1).toBe(1);
    const hash1 = engine.getTowerHashRate(t);
    const seen: string[] = [];
    for (let tier = 2; tier <= 4; tier++) {
      const fiat = engine.state.economy.fiat;
      const cost = engine.getTierUpgradeCost(t)!;
      expect(engine.upgradeTowerTier(t.id)).toBe(true);
      expect(t.tier).toBe(tier);
      expect(engine.state.economy.fiat).toBeCloseTo(fiat - cost, 2);
      const tok = t.assignedBanners[t.assignedBanners.length - 1];
      if (tok) seen.push(tok.rarity);
    }
    expect(engine.getTierUpgradeCost(t)).toBeNull();
    const b = getTowerTypeStats(t.towerType);
    const ratio = ((b.damage + 15) * (b.attackSpeed + 15)) / (b.damage * b.attackSpeed);
    expect(engine.getTowerHashRate(t)).toBeCloseTo(hash1 * ratio, 0);
    expect(seen).toEqual(['common', 'rare', 'epic']);
  });

  it('banners do not change rated hash', () => {
    const engine = new GameEngine(6);
    engine.state.economy.fiat = 10000;
    const t = place(engine);
    const before = engine.getTowerHashRate(t);
    t.slots.push({ entryId: 'damage', kind: 'stat', boostTotal: 5, picks: 1, lastPick: 1 } as never);
    expect(engine.getTowerHashRate(t)).toBe(before);
  });
});

describe('hash efficiency', () => {
  it('cuts tower energy upkeep by 10% per boost unit, max 60%', () => {
    const engine = new GameEngine(7);
    const t = place(engine);
    const base = engine.getTowerEnergyUse(t);
    t.slots = [{ kind: 'stat', entryId: 'hash_efficiency', boostTotal: 2 } as never];
    expect(engine.getTowerEnergyUse(t)).toBeCloseTo(base * 0.8, 1);
    t.slots = [{ kind: 'stat', entryId: 'hash_efficiency', boostTotal: 10 } as never];
    expect(engine.getTowerEnergyUse(t)).toBeCloseTo(base * 0.4, 1);
  });
});
