import { describe, expect, it } from 'vitest';
import { SeededRng } from '@/core/rng';
import {
  confirmationReward,
  createInitialConsensusState,
  getRollingShare,
  settleConsensusWave,
  settleRound, updateNetworkFailure,
  signerBonus,
} from '@/systems/consensus';
import { GameEngine, serializeGameState } from '@/core/state';

describe('consensus: signatures, confirmations, signer bonus', () => {
  it('signer bonus is flat below 20%, gentle to 40%, steep to 51%', () => {
    expect(signerBonus(0.1)).toBe(1);
    expect(signerBonus(0.2)).toBe(1);
    expect(signerBonus(0.4)).toBeCloseTo(1.3, 5);
    expect(signerBonus(0.51)).toBeCloseTo(2.0, 5);
    expect(signerBonus(0.9)).toBeCloseTo(2.0, 5);
    expect(signerBonus(0.45) - signerBonus(0.4)).toBeGreaterThan(signerBonus(0.25) - signerBonus(0.2));
  });

  it('confirmation rewards decay with order', () => {
    const r1 = confirmationReward(1, 1, 1);
    const r2 = confirmationReward(1, 2, 1);
    const r5 = confirmationReward(1, 5, 1);
    expect(r1).toBeGreaterThan(r2);
    expect(r2).toBeGreaterThan(r5);
    expect(confirmationReward(1, 1, 2)).toBeCloseTo(r1 * 2, 6);
  });

  it('player signatures come from kills and leaks go to bots', () => {
    const st = createInitialConsensusState(new SeededRng(1));
    const res = settleConsensusWave(st, { playerSignatures: 10, playerLeaks: 4, waveSize: 14, blockReward: 1 }, new SeededRng(2));
    expect(res.signaturesByPool[0]).toBe(10);
    expect(res.totalSignatures).toBeGreaterThan(10);
    expect(res.signatureCoin).toBeCloseTo(10, 3);
    expect(getRollingShare(st, 0)).toBeCloseTo(10 / res.totalSignatures, 6);
  });

  it('51% must be held three rounds in a row, and losing it resets the count', () => {
    const st = createInitialConsensusState(new SeededRng(1));
    const rng = new SeededRng(2);
    const play = (sigs: number[]) => settleRound(st, sigs.map((signatures) => ({ signatures, leaks: 0 })), 1, rng).majorityPoolId;
    const lead = [0, 20, 1, 1, 1, 1];
    expect(play(lead)).toBeNull();
    expect(play(lead)).toBeNull();
    expect(st.majorityStreak).toEqual({ poolId: 1, rounds: 2 });
    expect(play([100, 0, 0, 0, 0, 0])).toBeNull();
    expect(st.majorityStreak).toEqual({ poolId: 0, rounds: 1 });
    expect(play([20, 20, 20, 20, 20, 20])).toBeNull();
    expect(st.majorityStreak).toBeNull();
    const big = [900, 0, 0, 0, 0, 0];
    expect([play(big), play(big), play(big)]).toEqual([null, null, 0]);
  });

  it('the network fails after three weak rounds in a row, and one good round resets the count', () => {
    const st = createInitialConsensusState(new SeededRng(1));
    const play = (signed: number) => updateNetworkFailure(st, signed);
    expect([play(0.1), play(0.1), play(0.8)]).toEqual([false, false, false]);
    expect(st.failStreak).toBe(0);
    expect([play(0.1), play(0.1), play(0.1)]).toEqual([false, false, true]);
  });

  it('is deterministic for the same seed', () => {
    const run = () => {
      const st = createInitialConsensusState(new SeededRng(7));
      const rng = new SeededRng(9);
      const out = [];
      for (let w = 0; w < 6; w++) out.push(settleConsensusWave(st, { playerSignatures: 8 + w, playerLeaks: w % 3, waveSize: 10 + w, blockReward: 0.85 }, rng));
      return JSON.stringify({ st, out });
    };
    expect(run()).toBe(run());
  });

  it('two engines with the same seed produce identical state', () => {
    const a = new GameEngine(1234);
    const b = new GameEngine(1234);
    expect(serializeGameState(a.state)).toBe(serializeGameState(b.state));
    expect(a.state.consensus.pools).toHaveLength(6);
  });
});

describe('leaks with no towers', () => {
  it('leaks do not damage the base, and bots sign the leaked transactions', () => {
    const eng = new GameEngine(42);
    const hp = eng.state.baseHp;
    const frontierId = eng.state.frontier[0].id;
    expect(eng.revealFrontierTile(frontierId)).toBe(true);
    const originals = eng.state.waveOriginals;
    expect(originals).toBeGreaterThan(0);
    let guard = 0;
    while (eng.state.phase === 'wave_active' && guard++ < 60 * 600) eng.stepTick(1);
    expect(eng.state.phase).not.toBe('wave_active');
    expect(eng.state.baseHp).toBe(hp);
    const sigs = eng.state.consensus.history.at(-1)!;
    expect(sigs[0]).toBe(0);
    const botTotal = sigs.slice(1).reduce((a, b) => a + b, 0);
    expect(botTotal).toBeGreaterThanOrEqual(originals);
  });
});
