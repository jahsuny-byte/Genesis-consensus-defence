import { CONSENSUS_CONFIG as C } from '@/data/consensus';
import type { SeededRng } from '@/core/rng';

export interface PoolState {
  id: number;
  name: string;
  color: string;
  isPlayer: boolean;
  /** Bot only: baseline fraction of its own wave it signs. */
  skill: number;
  totalSignatures: number;
  totalConfirmations: number;
}

export interface ConsensusState {
  pools: PoolState[];
  /** Signatures per pool for recent waves, newest last. history[w][poolId]. */
  history: number[][];
}

export interface ConsensusWaveInput {
  /** Originals the player killed first this wave. */
  playerSignatures: number;
  /** Originals that leaked off the player's board this wave. */
  playerLeaks: number;
  /** Original transactions in the wave (same wave for every pool). */
  waveSize: number;
  /** Block reward in coin (subsidy after halvings). */
  blockReward: number;
}

export interface ConsensusWaveResult {
  signaturesByPool: number[];
  totalSignatures: number;
  playerShare: number; // rolling window
  playerConfirmations: number;
  signatureCoin: number;
  confirmationCoin: number;
  /** Average signer bonus on confirmations the player collected. */
  avgSignerBonus: number;
  majorityPoolId: number | null;
}

export function createInitialConsensusState(rng: SeededRng): ConsensusState {
  const pools: PoolState[] = [];
  for (let i = 0; i < C.poolCount; i++) {
    pools.push({
      id: i,
      name: C.poolNames[i] ?? `Pool ${i}`,
      color: C.poolColors[i] ?? '#888888',
      isPlayer: i === 0,
      skill: i === 0 ? 0 : C.botSkillMin + rng.next() * (C.botSkillMax - C.botSkillMin),
      totalSignatures: 0,
      totalConfirmations: 0,
    });
  }
  return { pools, history: [] };
}

/** Rolling share of signatures for a pool over the last N waves. */
export function getRollingShare(state: ConsensusState, poolId: number): number {
  const window = state.history.slice(-C.shareWindowWaves);
  let mine = 0;
  let total = 0;
  for (const wave of window) {
    mine += wave[poolId] ?? 0;
    for (const n of wave) total += n;
  }
  return total > 0 ? mine / total : 1 / C.poolCount;
}

/**
 * Catch-up multiplier on confirmation rewards, based on the signer's share.
 * Flat to 20%, gentle ramp to x1.3 at 40%, steep ramp to x2.0 at 51%, capped.
 */
export function signerBonus(share: number): number {
  if (share <= C.bonusBandLow) return 1;
  if (share <= C.bonusBandHigh) {
    const t = (share - C.bonusBandLow) / (C.bonusBandHigh - C.bonusBandLow);
    return 1 + t * (C.bonusAtBandHigh - 1);
  }
  const t = Math.min(1, (share - C.bonusBandHigh) / (C.majorityShare - C.bonusBandHigh));
  return C.bonusAtBandHigh + t * (C.bonusAtMajority - C.bonusAtBandHigh);
}

/** Reward for the Nth confirmer (order starts at 1). */
export function confirmationReward(blockReward: number, order: number, bonus: number): number {
  return blockReward * C.confirmationBaseMult * Math.pow(C.confirmationDecay, Math.max(0, order - 1)) * bonus;
}

/**
 * Settles one wave of signatures and confirmations.
 * Player signatures and leaks come from real kills. The five bot pools are simulated
 * until multiplayer: each signs part of its own wave, and leaked player originals are
 * signed by bots. Every bot signature reaches the player as a confirmation; the player's
 * confirmation order depends on how reliably they killed this wave.
 */
export function settleConsensusWave(
  state: ConsensusState,
  input: ConsensusWaveInput,
  rng: SeededRng,
): ConsensusWaveResult {
  const n = state.pools.length;
  const sigs = new Array<number>(n).fill(0);
  sigs[0] = Math.max(0, input.playerSignatures);

  // Shares at signing time (before this wave is added).
  const sharesAtSign = state.pools.map((p) => getRollingShare(state, p.id));

  for (let i = 1; i < n; i++) {
    const perf = Math.max(0, Math.min(1, state.pools[i].skill + (rng.next() * 2 - 1) * C.botJitter));
    sigs[i] += Math.round(input.waveSize * perf);
  }
  // Player leaks re-enter every board; a bot signs each one.
  for (let k = 0; k < input.playerLeaks; k++) {
    sigs[1 + Math.floor(rng.next() * (n - 1))] += 1;
  }

  // Player confirms bot-signed transactions.
  const attempted = input.playerSignatures + input.playerLeaks;
  const reliability = attempted > 0 ? input.playerSignatures / attempted : 0.5;
  let confirmationCoin = 0;
  let confirmations = 0;
  let bonusSum = 0;
  for (let i = 1; i < n; i++) {
    const bonus = signerBonus(sharesAtSign[i]);
    for (let k = 0; k < sigs[i]; k++) {
      if (rng.next() > reliability) continue; // player leaked this confirmation
      // Order among the 5 non-signers: better reliability -> earlier.
      const order = 1 + Math.min(n - 2, Math.floor(rng.next() * (n - 1) * (1 - reliability * 0.7)));
      confirmationCoin += confirmationReward(input.blockReward, order, bonus);
      confirmations += 1;
      bonusSum += bonus;
    }
  }

  state.history.push(sigs);
  if (state.history.length > C.shareWindowWaves * 4) state.history.shift();
  sigs.forEach((s, i) => (state.pools[i].totalSignatures += s));
  state.pools[0].totalConfirmations += confirmations;

  const playerShare = getRollingShare(state, 0);
  let majorityPoolId: number | null = null;
  state.pools.forEach((p) => {
    if (getRollingShare(state, p.id) >= C.majorityShare) majorityPoolId = p.id;
  });

  return {
    signaturesByPool: sigs,
    totalSignatures: sigs.reduce((a, b) => a + b, 0),
    playerShare,
    playerConfirmations: confirmations,
    signatureCoin: Number((sigs[0] * input.blockReward * C.signatureRewardMult).toFixed(3)),
    confirmationCoin: Number(confirmationCoin.toFixed(3)),
    avgSignerBonus: confirmations > 0 ? Number((bonusSum / confirmations).toFixed(3)) : 1,
    majorityPoolId,
  };
}
