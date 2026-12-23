import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { SeededRng } from '@/core/rng';
import { createInitialConsensusState, settleRound } from '@/systems/consensus';
import { CONSENSUS_CONFIG } from '@/data/consensus';
import { getTileCellsOf } from '@/systems/tileGen';
import { getWavePollution, plantUpgradeCost, powerSpec } from '@/systems/power';

const settle = (hashes: number[]) =>
  settleRound(createInitialConsensusState(new SeededRng(1)), hashes.map((hash) => ({ signatures: 10, leaks: 0, hash })), 1, new SeededRng(2), 50);

function board() {
  const e = new GameEngine(77);
  e.state.economy.fiat = 1e5;
  const cells = getTileCellsOf(e.state.tiles[1]);
  const free = () => cells.find((c) => e.canPlacePowerAt(c))!;
  return { e, free };
}

describe('leftover hash mines coin', () => {
  it('splits its part of the pot by hash, and never changes mining share', () => {
    const r = settle([100, 300, 0, 0, 0, 0]);
    const pot = 50 * CONSENSUS_CONFIG.hashPotShare;
    expect(r.pools[0].hashCoin).toBeCloseTo(pot / 4, 2);
    expect(r.pools[1].hashCoin).toBeCloseTo((pot * 3) / 4, 2);
    const total = r.pools.reduce((n, p) => n + p.signatureCoin + p.confirmationCoin + p.hashCoin, 0);
    expect(total).toBeCloseTo(50, 1);
    expect(r.pools.map((p) => p.signatures)).toEqual(settle([0, 0, 0, 0, 0, 0]).pools.map((p) => p.signatures));
  });

  it('pays the whole pot to kills when nobody has leftover hash', () => {
    const r = settle([0, 0, 0, 0, 0, 0]);
    expect(r.pools.reduce((n, p) => n + p.signatureCoin + p.confirmationCoin, 0)).toBeCloseTo(50, 1);
  });

  it('a skill switched off mid-wave only mines for the rest of the wave', () => {
    const { e, free } = board();
    e.placePowerBuilding(free(), { kind: 'plant', plant: 'solar' });
    const t = e.placeTower(free())!;
    const all = e.getSpareHash();
    e.revealFrontierTile(e.state.frontier[0].id);
    t.slots = [{ kind: 'skill', entryId: 'chain_bounces', boostTotal: 0.5, lastPick: 1, activeSeq: 1 }] as never;
    e.stepTick(60);
    const withSkill = e.getWaveMiningHash();
    expect(withSkill).toBeLessThan(all);
    e.setSkillMode(t.id, 0, 'always_off');
    e.stepTick(60);
    expect(e.getWaveMiningHash()).toBeGreaterThan(withSkill);
    expect(e.getWaveMiningHash()).toBeLessThan(all);
  });
});

describe('battery overclock', () => {
  it('empties the battery and boosts its own tile for one wave', () => {
    const { e, free } = board();
    e.placePowerBuilding(free(), { kind: 'plant', plant: 'wind' });
    const b = e.placePowerBuilding(free(), { kind: 'battery', batteryLevel: 1 })!;
    const t = e.placeTower(free())!;
    e.state.economy.energy = 4;
    expect(e.overclockBattery(b.id)).toBe(false);
    e.state.economy.energy = 10;
    const speed = e.getTowerStats(t).attackSpeed;
    const hash = e.getTowerHashRate(t);
    expect(e.overclockBattery(b.id)).toBe(true);
    expect(e.state.economy.energy).toBe(2);
    expect(e.getTowerStats(t).attackSpeed).toBeCloseTo(speed * 1.25, 5);
    expect(e.getTowerHashRate(t)).toBeCloseTo(hash * 1.25, 1);
    e.revealFrontierTile(e.state.frontier[0].id);
    expect(e.getTowerHashRate(t)).toBeCloseTo(hash * 1.25, 1);
    let n = 0;
    while (e.state.phase === 'wave_active' && n++ < 60 * 900) e.stepTick(1);
    expect(e.getTowerHashRate(t)).toBeCloseTo(hash, 1);
  });
});

describe('plant upgrades', () => {
  it('takes one permanent upgrade, and only an option that plant offers', () => {
    const { e, free } = board();
    const b = e.placePowerBuilding(free(), { kind: 'plant', plant: 'coal' })!;
    const fiat = e.state.economy.fiat;
    expect(e.upgradePlant(b.id, 'storage')).toBe(false);
    expect(e.upgradePlant(b.id, 'filter')).toBe(true);
    expect(e.state.economy.fiat).toBe(fiat - plantUpgradeCost('coal'));
    expect(powerSpec(b)).toMatchObject({ production: 17, pollution: 9 });
    expect(e.upgradePlant(b.id, 'output')).toBe(false);
  });

  it('a filter bought mid-wave does not hide smog already made', () => {
    const { e, free } = board();
    const b = e.placePowerBuilding(free(), { kind: 'plant', plant: 'coal' })!;
    e.revealFrontierTile(e.state.frontier[0].id);
    const before = getWavePollution(e.state.economy);
    e.upgradePlant(b.id, 'filter');
    expect(getWavePollution(e.state.economy)).toBe(before);
  });
});
