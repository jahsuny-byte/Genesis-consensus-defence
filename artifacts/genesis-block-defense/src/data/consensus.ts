/**
 * Consensus (signature / confirmation) tuning. All values are placeholders to tune.
 *
 * Signature: the first kill of a transaction (creep). The signer's pool gets the share.
 * Confirmation: a later kill of a respawned copy on another board. Rewards decay by order.
 */
export const CONSENSUS_CONFIG = {
  /** Number of pools at the table, including the player. */
  poolCount: 6,
  /** Pool colors; index 0 is the player. */
  poolColors: ['#B5603A', '#2F4A7A', '#3F7F6B', '#9B2D30', '#5E3A6B', '#C2933A'],
  poolNames: ['You', 'Azure', 'Verdant', 'Crimson', 'Violet', 'Gold'],
  /** Bot pool strength: fraction of their own wave they sign. */
  botSkillMin: 0.55,
  botSkillMax: 0.85,
  /** Per-wave random swing applied to bot performance (+/-). */
  botJitter: 0.12,
  /** Part of each wave's coin pot paid to leftover hash (hash skills did not use). The rest pays kills. */
  hashPotShare: 0.4,
  /** Rolling share window, in waves. Smooths the signer bonus. */
  shareWindowWaves: 5,
  /** Signature reward = block reward * this. */
  signatureRewardMult: 1.0,
  /** First confirmation pays block reward * this, before decay and bonus. */
  confirmationBaseMult: 0.35,
  /** Each later confirmer gets this fraction of the previous one. */
  confirmationDecay: 0.6,
  /** Signer-share bonus curve (see signerBonus). */
  bonusBandLow: 0.2,
  bonusBandHigh: 0.4,
  bonusAtBandHigh: 1.3,
  bonusAtMajority: 2.0,
  majorityShare: 0.51,
  /** Rounds in a row a pool must hold the majority share to win. */
  majorityHoldWaves: 3,
  /**
   * Network failure: when the table signs less than this part of a wave's creeps for
   * networkFailWaves rounds in a row, the match ends and the most signatures wins. Placeholder.
   */
  networkFailSignedShare: 0.25,
  networkFailWaves: 3,
  /** Times a leaked, unsigned transaction respawns on another board before it is dropped. */
  leakRespawnPasses: 1,
  /** Seconds a leaked transaction waits in the mempool before respawning. */
  leakRespawnDelaySec: 0.6,
};
