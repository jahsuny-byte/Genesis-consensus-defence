import { splitIssuance } from './chain';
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
  /** Pool holding 51% right now and for how many rounds in a row. */
  majorityStreak?: { poolId: number; rounds: number } | null;
  /** Part of the last wave's creeps the whole table signed (0-1). */
  lastSignedShare?: number;
  /** Rounds in a row the table signed too little (see networkFailSignedShare). */
  failStreak?: number;
}

export interface ConsensusWaveInput {
  /** Originals the player killed first this wave. */
  playerSignatures: number;
  /** Originals that leaked off the player's board this wave. */
  playerLeaks: number;
  /** Original transactions in the wave (same wave for every pool). */
  waveSize: number;
  /** Block reward in coin (subsidy after halvings). Used as a reward weight. */
  blockReward: number;
  /** New coin all pools split this wave. When set, rewards are scaled to this pot. */
  pot?: number;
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
  /** Pool that has held 51% long enough to win, if any. */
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
  return { pools, history: [], majorityStreak: null };
}

/**
 * Call once per round after its signatures are recorded. Tracks how long a pool has held
 * the majority and returns its id once it has held on long enough to win.
 */
function updateMajorityStreak(state: ConsensusState): number | null {
  const holder = state.pools.find((p) => getRollingShare(state, p.id) >= C.majorityShare);
  if (!holder) {
    state.majorityStreak = null;
    return null;
  }
  const prev = state.majorityStreak;
  const rounds = prev?.poolId === holder.id ? prev.rounds + 1 : 1;
  state.majorityStreak = { poolId: holder.id, rounds };
  return rounds >= C.majorityHoldWaves ? holder.id : null;
}

/** Call once per round with the table's signed share. True once the network has failed. */
export function updateNetworkFailure(state: ConsensusState, signedShare: number): boolean {
  state.lastSignedShare = signedShare;
  state.failStreak = signedShare < C.networkFailSignedShare ? (state.failStreak ?? 0) + 1 : 0;
  return state.failStreak >= C.networkFailWaves;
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

  // Solo: the bots' rewards are not simulated, so estimate every pool's weight as
  // a signature plus a full set of confirmations for each signed transaction.
  let potScale = 1;
  if (input.pot !== undefined) {
    let confPerSig = 0;
    for (let k = 1; k <= n - 1; k++) confPerSig += confirmationReward(input.blockReward, k, 1);
    const totalSigs = sigs.reduce((a, b) => a + b, 0);
    const totalWeight = totalSigs * (input.blockReward * C.signatureRewardMult + confPerSig);
    potScale = totalWeight > 0 ? input.pot / totalWeight : 0;
  }

  const playerShare = getRollingShare(state, 0);
  const majorityPoolId = updateMajorityStreak(state);

  return {
    signaturesByPool: sigs,
    totalSignatures: sigs.reduce((a, b) => a + b, 0),
    playerShare,
    playerConfirmations: confirmations,
    signatureCoin: Number((sigs[0] * input.blockReward * C.signatureRewardMult * potScale).toFixed(3)),
    confirmationCoin: Number((confirmationCoin * potScale).toFixed(3)),
    avgSignerBonus: confirmations > 0 ? Number((bonusSum / confirmations).toFixed(3)) : 1,
    majorityPoolId,
  };
}

export interface PoolRoundInput {
  /** Originals this pool killed first on its own board. */
  signatures: number;
  /** Originals that leaked off this pool's board. */
  leaks: number;
  /** Leftover hash this pool mined with, averaged over the wave. */
  hash?: number;
}

export interface PoolRoundResult {
  signatures: number;
  confirmations: number;
  signatureCoin: number;
  confirmationCoin: number;
  /** Coin mined by leftover hash. */
  hashCoin: number;
}

export interface RoundResult {
  pools: PoolRoundResult[];
  totalSignatures: number;
  shares: number[]; // rolling, after this round
  /** Pool that has held 51% long enough to win, if any. */
  majorityPoolId: number | null;
}

/**
 * Settles a round where all six boards really played the wave.
 * - Each board's own first kills are its signatures.
 * - A leaked original re-enters the other boards; it is signed by one of them,
 *   weighted by how reliably each board killed this round.
 * - Every signature reaches the other five boards as a confirmation. A board
 *   confirms with probability equal to its reliability; confirmation order is
 *   ranked by reliability, and rewards decay by order and scale with signer bonus.
 * - Part of the pot (hashPotShare) pays leftover hash instead, split by each pool's hash.
 *   It never counts toward mining share.
 */
export function settleRound(
  state: ConsensusState,
  inputs: PoolRoundInput[],
  blockReward: number,
  rng: SeededRng,
  /** New coin all pools split this round. When set, rewards are scaled to this pot. */
  pot?: number,
): RoundResult {
  const n = state.pools.length;
  const reliability = inputs.map((p) => {
    const t = p.signatures + p.leaks;
    return t > 0 ? p.signatures / t : 0;
  });
  const sigs = inputs.map((p) => Math.max(0, p.signatures));
  const sharesAtSign = state.pools.map((p) => getRollingShare(state, p.id));

  // Leaked transactions respawn on other boards during the wave (see Match.routeLeak),
  // so a pool's signatures already include the leaks it picked up and signed.

  const results: PoolRoundResult[] = sigs.map((s) => ({
    signatures: s,
    confirmations: 0,
    signatureCoin: Number((s * blockReward * C.signatureRewardMult).toFixed(3)),
    confirmationCoin: 0,
    hashCoin: 0,
  }));

  // Confirmations of each signer's transactions by the other boards.
  for (let i = 0; i < n; i++) {
    const bonus = signerBonus(sharesAtSign[i]);
    for (let k = 0; k < sigs[i]; k++) {
      const confirmers: { j: number; speed: number }[] = [];
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        if (rng.next() < reliability[j]) confirmers.push({ j, speed: reliability[j] * (0.6 + rng.next() * 0.8) });
      }
      confirmers.sort((a, b) => b.speed - a.speed);
      confirmers.forEach((c, idx) => {
        results[c.j].confirmations += 1;
        results[c.j].confirmationCoin += confirmationReward(blockReward, idx + 1, bonus);
      });
    }
  }
  if (pot !== undefined) {
    const hashes = inputs.map((p) => Math.max(0, p.hash ?? 0));
    // With no leftover hash at the table, the whole pot pays kills.
    const hashPot = hashes.some((h) => h > 0) ? pot * C.hashPotShare : 0;
    splitIssuance(hashes, hashPot).forEach((c, i) => (results[i].hashCoin = Number(c.toFixed(3))));
    const paid = splitIssuance(results.map((r) => r.signatureCoin + r.confirmationCoin), pot - hashPot);
    results.forEach((r, i) => {
      const raw = r.signatureCoin + r.confirmationCoin;
      const k = raw > 0 ? paid[i] / raw : 0;
      r.signatureCoin = Number((r.signatureCoin * k).toFixed(3));
      r.confirmationCoin *= k;
    });
  }
  results.forEach((r) => (r.confirmationCoin = Number(r.confirmationCoin.toFixed(3))));

  state.history.push(sigs);
  if (state.history.length > C.shareWindowWaves * 4) state.history.shift();
  sigs.forEach((s, i) => (state.pools[i].totalSignatures += s));
  results.forEach((r, i) => (state.pools[i].totalConfirmations += r.confirmations));

  const shares = state.pools.map((p) => getRollingShare(state, p.id));
  const majorityPoolId = updateMajorityStreak(state);
  return {
    pools: results,
    totalSignatures: sigs.reduce((a, b) => a + b, 0),
    shares,
    majorityPoolId,
  };
}
