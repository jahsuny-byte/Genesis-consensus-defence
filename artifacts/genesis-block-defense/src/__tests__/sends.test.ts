import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { Match } from '@/systems/match';
import { getCreepToughness, getSendableTypes, planSend } from '@/systems/sends';
import { SEND_CONFIG } from '@/data/sends';

describe('creep sends', () => {
  it('small sales send the weakest type, big dumps the toughest', () => {
    const wave = 8;
    const ranked = getSendableTypes(wave);
    expect(ranked.length).toBeGreaterThan(1);
    for (let i = 1; i < ranked.length; i++) {
      expect(getCreepToughness(ranked[i])).toBeGreaterThanOrEqual(getCreepToughness(ranked[i - 1]));
    }
    const calm = planSend(wave, 1, 0.001, 0);
    expect(calm.types.every((t) => t === ranked[0])).toBe(true);
    const dump = planSend(wave, 20, SEND_CONFIG.volatilityForToughest, 0);
    expect(dump.types.every((t) => t === ranked[ranked.length - 1])).toBe(true);
    expect(dump.types.length).toBeGreaterThan(calm.types.length);
  });

  it('splitting a dump still builds volatility', () => {
    const a = planSend(8, 1, 0.08, 0);
    const b = planSend(8, 1, 0.08, a.volatility);
    const c = planSend(8, 1, 0.08, b.volatility);
    expect(c.severity).toBeGreaterThan(a.severity);
  });

  it('a sale shares the price and sends creeps to every board but the seller', () => {
    const player = new GameEngine(31);
    const match = new Match(player);
    player.state.economy.coin = 30;
    player.sellCoinAmount(20);
    const price = player.state.economy.coinPrice;
    for (const b of match.bots) expect(b.engine.state.economy.coinPrice).toBe(price);
    // Between waves: delivered when the next wave starts.
    player.revealFrontierTile(player.state.frontier[0].id);
    expect(player.state.respawnQueue.length).toBe(0);
    for (const b of match.bots) {
      const sends = b.engine.state.respawnQueue.filter((s) => s.fromPool === 0);
      expect(sends.length).toBe(Math.round(20 * SEND_CONFIG.creepsPerCoin));
      expect(sends.every((s) => s.visitedPools?.includes(0))).toBe(true);
    }
  });

  it('bot sales reach the player and never the seller', () => {
    const player = new GameEngine(32);
    const match = new Match(player);
    player.revealFrontierTile(player.state.frontier[0].id);
    const bot = match.bots[0].engine;
    bot.state.economy.coin = 5;
    bot.sellCoinAmount(2);
    expect(player.state.respawnQueue.some((s) => s.fromPool === 1)).toBe(true);
    expect(bot.state.respawnQueue.some((s) => s.fromPool === 1)).toBe(false);
  });
});
