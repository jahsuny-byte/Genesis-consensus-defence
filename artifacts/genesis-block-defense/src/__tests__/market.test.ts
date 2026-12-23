import { describe, expect, it } from 'vitest';
import { advanceMarketRound, applySaleToPool, createInitialMarket, refreshReserves, getCycleFactor, getCyclePhase, getFairGrowthRate, getMarketDepth, getTargetPrice, quoteSale } from '@/systems/market';
import { MARKET_CONFIG } from '@/data/market';
import { getWaveCreepTypes } from '@/systems/spawning';
import { getWaveCountMult } from '@/data/waves';
import { SeededRng } from '@/core/rng';
import { GameEngine, deserializeGameState, serializeGameState } from '@/core/state';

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

  it('signatures raise fair value; a round with none leaves it flat', () => {
    const busy = createInitialMarket(10);
    const idle = createInitialMarket(10);
    advanceMarketRound(busy, 10, 2, { signedShare: 1, leakShare: 0 }, new SeededRng(1));
    advanceMarketRound(idle, 10, 2, { signedShare: 0, leakShare: 0 }, new SeededRng(1));
    expect(busy.fairValue).toBeCloseTo(MARKET_CONFIG.basePrice * (1 + MARKET_CONFIG.growthStart), 6);
    expect(idle.fairValue).toBe(MARKET_CONFIG.basePrice);
  });

  it('fair value growth tapers but never stops', () => {
    expect(getFairGrowthRate(1)).toBeCloseTo(MARKET_CONFIG.growthStart, 6);
    expect(getFairGrowthRate(8)).toBeLessThan(getFairGrowthRate(4));
    expect(getFairGrowthRate(200)).toBeGreaterThanOrEqual(MARKET_CONFIG.growthMature);
  });

  it('a crash recovers toward fair value, and leaks lower the price for a round', () => {
    const run = (startPrice: number, leakShare: number) => {
      const m = createInitialMarket(10);
      refreshReserves(m, 50, 10);
      m.fiatReserve = startPrice * 50;
      return { m, price: advanceMarketRound(m, startPrice, 2, { signedShare: 0, leakShare }, new SeededRng(1)) };
    };
    const fair = run(10, 0);
    const target = getTargetPrice(fair.m, 2);
    const crashed = run(target / 2, 0);
    expect(crashed.price).toBeGreaterThan(target / 2);
    expect(crashed.price).toBeLessThan(target);
    const leaky = run(10, 1);
    expect(leaky.price).toBeLessThan(fair.price);
    expect(leaky.m.fairValue).toBe(fair.m.fairValue);
  });

  it('an old save with adoption and FUD loads with a usable fair value', () => {
    const save = JSON.parse(serializeGameState(new GameEngine(3).state));
    delete save.economy.market.fairValue;
    Object.assign(save.economy.market, { adoption: 0.8, fud: 0.2 });
    save.economy.coinPrice = 42;
    expect(deserializeGameState(JSON.stringify(save)).economy.market.fairValue).toBe(42);
  });

  it('early waves are smaller, by wave number alone', () => {
    expect(getWaveCountMult(1)).toBeLessThan(0.5);
    expect(getWaveCountMult(5)).toBeGreaterThan(getWaveCountMult(1));
    expect(getWaveCountMult(100)).toBe(1);
    const eng = new GameEngine(3);
    eng.revealFrontierTile(eng.state.frontier[0].id);
    expect(eng.state.waveOriginals).toBe(getWaveCreepTypes(1, getWaveCountMult(1)).length);
  });
});
