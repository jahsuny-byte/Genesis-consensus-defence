import { describe, expect, it } from 'vitest';
import { advanceMarketRound, applySaleToPool, createInitialMarket, refreshReserves, getCycleFactor, getCyclePhase, getMarketDepth, quoteSale } from '@/systems/market';
import { MARKET_CONFIG } from '@/data/market';
import { getWaveCreepTypes } from '@/systems/spawning';
import { SeededRng } from '@/core/rng';
import { GameEngine } from '@/core/state';

describe('market', () => {
  it('bigger sales get a worse average price and drop the price more', () => {
    const m = createInitialMarket(40);
    refreshReserves(m, 50, 40);
    const small = quoteSale(m, 40, 1);
    const big = quoteSale(m, 40, 30);
    expect(big.avgPrice).toBeLessThan(small.avgPrice);
    expect(big.drop).toBeGreaterThan(small.drop);
    expect(big.priceAfter).toBeLessThan(40);
  });

  it('liquidity is the outside float: hoarding raises the price, selling adds depth and lowers it', () => {
    const m = createInitialMarket(10);
    expect(refreshReserves(m, 50, 10)).toBe(10);
    const fiat = m.fiatReserve;
    // Players hoard (fees drain the float): same fiat, less coin, higher price.
    expect(refreshReserves(m, 25, 10)).toBeCloseTo(20, 1);
    expect(getMarketDepth(m)).toBe(25);
    // A sale adds coin to the pool and takes fiat out.
    const q = quoteSale(m, 20, 5);
    applySaleToPool(m, 5, q.priceAfter);
    expect(getMarketDepth(m)).toBe(30);
    expect(m.fiatReserve).toBeLessThan(fiat);
    expect(m.fiatReserve / getMarketDepth(m)).toBeCloseTo(q.priceAfter, 2);
  });

  it('cycles between bull, peak, bear and accumulation', () => {
    const phases = new Set<string>();
    for (let w = 1; w <= MARKET_CONFIG.cyclePeriodWaves; w++) phases.add(getCyclePhase(w));
    expect(phases.size).toBeGreaterThanOrEqual(3);
    const f = Array.from({ length: 6 }, (_, i) => getCycleFactor(i + 1));
    expect(Math.max(...f)).toBeGreaterThan(1.2);
    expect(Math.min(...f)).toBeLessThan(0.8);
  });

  it('a crash raises FUD and FUD slows adoption', () => {
    const calm = createInitialMarket(40);
    const crash = createInitialMarket(40);
    crash.roundLowPrice = 20;
    const rng = new SeededRng(1);
    advanceMarketRound(calm, 40, 2, { signaturesPerBoard: 10, leakShare: 0, avgConviction: 0 }, rng);
    advanceMarketRound(crash, 20, 2, { signaturesPerBoard: 10, leakShare: 0, avgConviction: 0 }, new SeededRng(1));
    expect(crash.fud).toBeGreaterThan(calm.fud);
    expect(crash.adoption).toBeLessThan(calm.adoption);
  });

  it('low adoption means smaller waves', () => {
    expect(getWaveCreepTypes(5, 0.35).length).toBeLessThan(getWaveCreepTypes(5, 1).length);
    const eng = new GameEngine(3);
    eng.revealFrontierTile(eng.state.frontier[0].id);
    expect(eng.state.waveOriginals).toBe(getWaveCreepTypes(1, MARKET_CONFIG.startAdoption).length);
  });
});
