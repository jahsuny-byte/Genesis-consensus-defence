import { describe, expect, it } from 'vitest';
import { CHAIN_CONFIG } from '@/data/chain';
import {
  getCirculatingCoin, getHeightAtWave, getMaxCirculatingCoin, getMinedBtc, getNextHalvingWave,
  getPlayerIssuance, getWaveIssuance, splitIssuance,
} from '@/systems/chain';
import { createInitialConsensusState, settleRound } from '@/systems/consensus';
import { SeededRng } from '@/core/rng';
import { GameEngine } from '@/core/state';
import { Match } from '@/systems/match';

describe('coin supply from block height', () => {
  it('starts at Satoshi\'s last post with mined minus Satoshi coins circulating', () => {
    expect(getHeightAtWave(1)).toBe(97_230);
    expect(getMinedBtc(97_230)).toBe(97_230 * 50);
    expect(getCirculatingCoin(97_230)).toBeCloseTo((97_230 * 50 - CHAIN_CONFIG.satoshiBtc) / CHAIN_CONFIG.btcPerCoin, 6);
  });

  it('halves mid wave 4 and never exceeds 21M minus Satoshi', () => {
    expect(getNextHalvingWave(1)).toBe(5);
    expect(getWaveIssuance(5)).toBeCloseTo(getWaveIssuance(1) / 2, 6);
    expect(getWaveIssuance(4)).toBeLessThan(getWaveIssuance(1));
    expect(getWaveIssuance(4)).toBeGreaterThan(getWaveIssuance(5));
    expect(getCirculatingCoin(getHeightAtWave(5000))).toBeLessThanOrEqual(getMaxCirculatingCoin() + 1e-9);
  });

  it('a round pays out exactly the wave pot, split by reward weight', () => {
    expect(splitIssuance([1, 3], 8)).toEqual([2, 6]);
    expect(splitIssuance([0, 0], 8)).toEqual([0, 0]);
    const st = createInitialConsensusState(new SeededRng(1));
    const pot = getPlayerIssuance(1);
    const r = settleRound(st, [5, 9, 7, 3, 0, 8].map((s) => ({ signatures: s, leaks: 2 })), 0.85, new SeededRng(3), pot);
    const paid = r.pools.reduce((a, p) => a + p.signatureCoin + p.confirmationCoin, 0);
    expect(paid).toBeCloseTo(pot, 1);
  });

  it('kill bounties are fees from outside holders, so held coin never exceeds supply', () => {
    const player = new GameEngine(77);
    const match = new Match(player);
    for (let r = 0; r < 4; r++) {
      const f = player.state.frontier[0];
      if (!f || player.state.phase === 'game_over') break;
      player.revealFrontierTile(f.id);
      let g = 0;
      while (player.state.phase === 'wave_active' && g++ < 60 * 900) player.step(1 / 60);
      const held = [player, ...(match as any).bots.map((b: any) => b.engine)].reduce((a: number, e: GameEngine) => a + e.state.economy.coin, 0);
      expect(held).toBeLessThanOrEqual(getCirculatingCoin(getHeightAtWave(player.getSendWave())) + 0.05);
    }
  }, 60000);

  it('fees never run out: each takes a share of the outside float, so it never hits zero', () => {
    let float = 10;
    for (let k = 0; k < 5000; k++) float -= Math.min(0.25, float * CHAIN_CONFIG.maxFeeShareOfFloat);
    expect(float).toBeGreaterThan(0);
  });
});
