import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { SeededRng } from '@/core/rng';
import { POWER_SOURCES } from '@/data/economy';
import { MARKET_CONFIG } from '@/data/market';
import { getPowerTotals, getWavePollution } from '@/systems/power';
import { getTileCellsOf } from '@/systems/tileGen';
import { advanceMarketRound, createInitialMarket, refreshReserves } from '@/systems/market';

function withPlant(plant: 'coal' | 'gas' | 'solar') {
  const e = new GameEngine(77);
  e.state.economy.fiat = 5000;
  const cell = getTileCellsOf(e.state.tiles[1]).find((c) => e.canPlacePowerAt(c))!;
  return { e, b: e.placePowerBuilding(cell, { kind: 'plant', plant })! };
}
function playWave(e: GameEngine) {
  e.revealFrontierTile(e.state.frontier[0].id);
  let n = 0;
  while (e.state.phase === 'wave_active' && n++ < 60 * 900) e.stepTick(1);
}

describe('plant switch', () => {
  it('coal stops at once and needs a full wave to restart', () => {
    const { e, b } = withPlant('coal');
    const on = getPowerTotals(e.state.economy);
    e.togglePlant(b.id);
    const off = getPowerTotals(e.state.economy);
    expect(on.production - off.production).toBe(POWER_SOURCES.coal.production);
    expect(on.pollution - off.pollution).toBe(POWER_SOURCES.coal.pollutionPerWave);
    e.togglePlant(b.id);
    expect(b.off).toBe(true);
    playWave(e);
    expect(e.state.economy.powerBuildings[0].off).toBe(false);
    expect(getPowerTotals(e.state.economy).production).toBe(on.production);
  });

  it('gas switches instantly; solar has no switch', () => {
    const gas = withPlant('gas');
    gas.e.togglePlant(gas.b.id);
    gas.e.togglePlant(gas.b.id);
    expect(gas.b.off).toBe(false);
    const solar = withPlant('solar');
    solar.e.togglePlant(solar.b.id);
    expect(solar.b.off).toBeFalsy();
  });

  it('switching off or demolishing mid-wave does not hide the smog already made', () => {
    const { e, b } = withPlant('coal');
    e.revealFrontierTile(e.state.frontier[0].id);
    const full = getWavePollution(e.state.economy);
    e.togglePlant(b.id);
    expect(getWavePollution(e.state.economy)).toBe(full);
    e.demolishPowerBuilding(b.id);
    expect(getWavePollution(e.state.economy)).toBe(full);
  });
});

describe('smog and price', () => {
  const run = (smog: (w: number) => number, waves: number) => {
    const m = createInitialMarket(10);
    let price = refreshReserves(m, 50, 10);
    const rng = new SeededRng(4);
    const out: number[] = [];
    for (let w = 1; w <= waves; w++) {
      m.pollutionHistory = [...(m.pollutionHistory ?? []), smog(w)];
      price = advanceMarketRound(m, price, w + 1, { signedShare: 0.5, leakShare: 0 }, rng);
      out.push(price);
    }
    return { out, fair: m.fairValue };
  };

  it('heavy smog dips the price, then it recovers fully; clean air costs nothing', () => {
    const clean = run(() => MARKET_CONFIG.smogSafeAqi, 18);
    const coal = run((w) => (w >= 5 && w <= 10 ? 106 : 16), 18);
    const ratio = coal.out.map((p, i) => p / clean.out[i]);
    expect(run(() => 0, 18).out).toEqual(clean.out);
    expect(Math.min(...ratio)).toBeLessThan(0.9);
    expect(Math.min(...ratio)).toBeGreaterThan(1 - MARKET_CONFIG.smogMax);
    expect(ratio.at(-1)!).toBeGreaterThan(0.97);
    expect(coal.fair).toBe(clean.fair);
  });
});
