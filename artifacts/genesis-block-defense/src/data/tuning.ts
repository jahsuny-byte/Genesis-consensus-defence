/**
 * Global tuning multipliers that have no single config value of their own.
 * Edited live by the Tuning page; 1.0 = unchanged.
 */
export const TUNING = {
  /** Multiplies every creep type's count per wave. */
  creepCount: 1,
  /** Multiplies every creep type's armor. */
  creepArmor: 1,
  /** Multiplies every creep type's evasion (still capped in combat). */
  creepEvasion: 1,
  /** Multiplies coin bounty per kill. */
  bounty: 1,
  /** Multiplies EXP per kill. */
  exp: 1,
  /** Multiplies every tower type's base hash cost. */
  towerCost: 1,
  /** Multiplies how many waves apart banner level-ups are (applied to the thresholds). */
  bannerLevelScale: 1,
  /** 1 = every wave is the test wave (see testWave.ts). For testing towers and banners. */
  testWave: 0,
};

/** Bot tuning. Personalities are rolled when a match starts. */
export const BOT_CONFIG = {
  towersPerRoundMin: 1,
  towersPerRoundMax: 2,
  /** Bots size each sale so it drops the price at most this much (they read market depth). */
  maxSaleDrop: 0.1,
  /** ...or this much when they are short of fiat. */
  maxSaleDropShort: 0.2,
  /** Bots stop selling once the round's total price drop (everyone's sales) reaches this. */
  maxRoundDrop: 0.15,
};
