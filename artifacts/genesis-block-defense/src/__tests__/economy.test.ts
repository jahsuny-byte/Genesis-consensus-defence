import { describe, expect, it } from 'vitest';
import {
  calculateBlockShare,
  createInitialEconomyState,
  sellCoin,
  settleWaveEconomy,
} from '@/systems/economy';
import { GameEngine } from '@/core/state';

describe('economy, block share, coin market, and state serialization', () => {
  it('computes block share accurately and makes >50% rare at starter hash', () => {
    const early = calculateBlockShare(65, 1);
    expect(early.share).toBeLessThan(0.5);
    expect(early.exceededMajority).toBe(false);
    expect(early.blocksFound + early.rivalBlocks).toBe(early.blocksPool);

    const dominant = calculateBlockShare(400, 1);
    expect(dominant.share).toBeGreaterThan(0.5);
    expect(dominant.exceededMajority).toBe(true);
    expect(dominant.blocksFound).toBeGreaterThan(dominant.blocksPool / 2);
  });

  it('selling coin drops price and holding coin raises price over waves', () => {
    const econ = createInitialEconomyState();
    const initialPrice = econ.coinPrice;

    // Holding coin across a wave increases price via conviction
    settleWaveEconomy(econ, 1, 1);
    expect(econ.coinPrice).toBeGreaterThan(initialPrice);

    // Selling coin drops market price and yields fiat
    const beforeSell = econ.coinPrice;
    const fiatBefore = econ.fiat;
    const res = sellCoin(econ, 3);
    expect(res.sold).toBeCloseTo(3, 3);
    expect(econ.fiat).toBeGreaterThan(fiatBefore);
    expect(econ.coinPrice).toBeLessThan(beforeSell);
  });

  it('serializes and deserializes full GameEngine state cleanly to JSON', () => {
    const engine = new GameEngine(777);
    const json = engine.toJSON();
    const restored = new GameEngine(1);
    restored.loadFromJSON(json);

    expect(restored.state.seed).toBe(777);
    expect(restored.state.tiles.length).toBe(3); // base + 2 starting tiles
    expect(restored.state.frontier.length).toBe(1); // 1 frontier matching single spawn side
    expect(restored.state.economy.hash).toBe(engine.state.economy.hash);
  });
});
