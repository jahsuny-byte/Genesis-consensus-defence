import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { getTileCellsOf } from '@/systems/tileGen';
import { TOWER_TIER_CONFIG, getTowerEnergyDraw } from '@/data/towers';
import { getSlotsForTier } from '@/data/pools';

function place(engine: GameEngine) {
  for (const tile of engine.state.tiles) for (const c of getTileCellsOf(tile)) if (engine.canPlaceTowerAt(c)) return engine.placeTower(c)!;
  throw new Error('no cell');
}

describe('rig tiers', () => {
  it('slots are 1/2/2/3 and energy rises faster than damage', () => {
    expect([1, 2, 3, 4].map(getSlotsForTier)).toEqual([1, 2, 2, 3]);
    for (let t = 2; t <= 4; t++) {
      const e = getTowerEnergyDraw(t) / getTowerEnergyDraw(t - 1);
      const d = TOWER_TIER_CONFIG.damageMult[t] / TOWER_TIER_CONFIG.damageMult[t - 1];
      expect(e).toBeGreaterThan(d);
    }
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
    expect(engine.getTowerHashRate(t)).toBeCloseTo(hash1 * TOWER_TIER_CONFIG.damageMult[4], 0);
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
