import { getPickHashCheck, getTowerSkillHashDraw } from '@/systems/bannerSystem';
import { SKILL_HASH_CONFIG } from '@/data/bannerRules';
import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { getTileCellsOf } from '@/systems/tileGen';
import { getTierStatPoints } from '@/data/towers';
import { getSlotsForTier } from '@/data/pools';
import { compoundStatValue } from '@/systems/bannerSystem';

/** Places a tower on the first build tile, with a solar plant there so the tile has power. */
function place(engine: GameEngine) {
  engine.state.economy.fiat += 1000;
  for (const tile of engine.state.tiles) {
    if (tile.isBase) continue;
    const cells = getTileCellsOf(tile);
    if (!(engine.state.economy.powerBuildings ?? []).some((b) => b.tileId === tile.id)) {
      const pc = cells.find((c) => engine.canPlacePowerAt(c));
      if (pc) engine.placePowerBuilding(pc, { kind: 'plant', plant: 'solar' });
    }
    for (const c of cells) if (engine.canPlaceTowerAt(c)) { const t = engine.placeTower(c)!; engine.updatePowerShares(); return t; }
  }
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
    expect(hash1).toBe(20);
    // One solar plant (5) can't meet an ASIC's draw (9), so it browns out and mines 5/9.
    expect(t.powerShare).toBeCloseTo(5 / 9, 3);
    expect(engine.getTowerHashRate(t)).toBeCloseTo(500 * 5 / 9, 1);
    t.powerShare = 1;
    expect(engine.getTowerHashRate(t)).toBe(500);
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
  it('starts at 1 and compounds against the current value; skill hash cost is divided by it, energy is not', () => {
    expect(compoundStatValue(1, 5, 0.1)).toBeCloseTo(1.5, 4);
    expect(compoundStatValue(1.5, 1, 0.1)).toBeCloseTo(1.65, 4);
    const engine = new GameEngine(7);
    const t = place(engine);
    const base = engine.getTowerEnergyUse(t);
    t.slots = [{ kind: 'stat', entryId: 'hash_efficiency', boostTotal: 6, value: 1.65 } as never];
    expect(engine.getTowerEnergyUse(t)).toBe(base);
    t.slots = [
      { kind: 'skill', entryId: 'chain_bounces', boostTotal: 2 } as never,
      { kind: 'stat', entryId: 'hash_efficiency', boostTotal: 5, value: 1.5 } as never,
    ];
    expect(engine.getTowerSkillHashDraw(t)).toBeCloseTo((2 * SKILL_HASH_CONFIG.costPerUnit) / 1.5, 1);
  });
});

describe('skill activation by spare hash', () => {
  const card = (total: number, delta: number) => ({ entryId: 'chain_bounces', entryKind: 'skill', resultingTotal: total, boostDelta: delta } as never);
  it('turns on only if the extra hash fits in the spare hash', () => {
    const per = SKILL_HASH_CONFIG.costPerUnit;
    expect(getPickHashCheck(card(1, 1), [], per).activates).toBe(true);
    expect(getPickHashCheck(card(1, 1), [], per - 1).activates).toBe(false);
  });
  it('an inactive skill costs no hash', () => {
    const slots = [{ kind: 'skill', entryId: 'chain_bounces', boostTotal: 3, inactive: true }] as never;
    expect(getTowerSkillHashDraw(slots)).toBe(0);
  });
});

describe('auto turn-on', () => {
  it('a skill that is off turns on once spare hash covers it', () => {
    const engine = new GameEngine(7);
    const t = place(engine);
    t.slots = [{ kind: 'skill', entryId: 'chain_bounces', boostTotal: 1, inactive: true, lastPick: 1 } as never];
    const spare = engine.getSpareHash();
    SKILL_HASH_CONFIG.costPerUnit = spare + 1;
    engine.activateSkillsWithSpareHash();
    expect(t.slots[0].inactive).toBe(true);
    SKILL_HASH_CONFIG.costPerUnit = Math.max(0, spare);
    engine.activateSkillsWithSpareHash();
    expect(t.slots[0].inactive).toBe(false);
    SKILL_HASH_CONFIG.costPerUnit = 25;
  });
});

describe('turn-off order, modes and hash production', () => {
  const setup = () => {
    const engine = new GameEngine(7);
    const t = place(engine);
    const income = engine.getRigLoad().hash;
    SKILL_HASH_CONFIG.costPerUnit = income / 2;
    t.slots = [
      { kind: 'skill', entryId: 'chain_bounces', boostTotal: 1, lastPick: 1, activeSeq: 1 },
      { kind: 'skill', entryId: 'chain_jump_range', boostTotal: 1, lastPick: 2, activeSeq: 2 },
    ] as never;
    return { engine, t, income };
  };
  it('turns off the newest active skill first when hash runs short', () => {
    const { engine, t, income } = setup();
    SKILL_HASH_CONFIG.costPerUnit = income * 0.6;
    engine.activateSkillsWithSpareHash();
    expect(t.slots[0].inactive).toBeFalsy();
    expect(t.slots[1].inactive).toBe(true);
    SKILL_HASH_CONFIG.costPerUnit = 25;
  });
  it('always on goes first and always off stays off', () => {
    const { engine, t, income } = setup();
    SKILL_HASH_CONFIG.costPerUnit = income * 0.6;
    t.slots[1].mode = 'always_on';
    engine.activateSkillsWithSpareHash();
    expect(t.slots[1].inactive).toBeFalsy();
    expect(t.slots[0].inactive).toBe(true);
    t.slots[1].mode = 'always_off';
    engine.activateSkillsWithSpareHash();
    expect(t.slots[1].inactive).toBe(true);
    expect(t.slots[0].inactive).toBe(false);
    SKILL_HASH_CONFIG.costPerUnit = 25;
  });
  it('Hash Production multiplies the hash a tower mines', () => {
    const engine = new GameEngine(7);
    const t = place(engine);
    const base = engine.getTowerHashRate(t);
    t.slots = [{ kind: 'stat', entryId: 'hash_production', boostTotal: 5, value: 1.5 } as never];
    expect(engine.getTowerHashRate(t)).toBeCloseTo(base * 1.5, 1);
  });
});
