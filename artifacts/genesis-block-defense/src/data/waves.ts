import type { EnemyTypeId } from './enemies';

export interface WaveEnemyGroup {
  type: EnemyTypeId;
  countMultiplier?: number;
  spawnDelaySec?: number;
}

export interface WaveConfig {
  baseEnemyHp: number;
  hpGrowthPerWave: number; // exponential multiplier per wave, up to hpKneeWave
  /** HP growth per wave after hpKneeWave. */
  hpLateGrowthPerWave: number;
  /** Wave where HP growth switches from early to late. */
  hpKneeWave: number;
  countGrowthPerWave: number;
  baseMoveSpeedCellsPerSec: number;
  spawnIntervalSec: number;
  minPathLength: number;
  maxPathLength: number;
  pathLengthRewardBonusPerCell: number;
  /** First wave whose tiles get 2 entrances. */
  twoEntrancesFromWave: number;
}

export const WAVE_CONFIG: WaveConfig = {
  baseEnemyHp: 38,
  hpGrowthPerWave: 1.24,
  hpLateGrowthPerWave: 1.24,
  hpKneeWave: 10,
  countGrowthPerWave: 0.08,
  baseMoveSpeedCellsPerSec: 1.55,
  spawnIntervalSec: 0.65,
  minPathLength: 3,
  maxPathLength: 6,
  pathLengthRewardBonusPerCell: 0.08,
  twoEntrancesFromWave: 3,
};

export function getWaveBaselineHp(wave: number): number {
  const x = Math.max(0, wave - 1);
  const k = Math.max(0, WAVE_CONFIG.hpKneeWave - 1);
  return Math.round(
    WAVE_CONFIG.baseEnemyHp *
      Math.pow(WAVE_CONFIG.hpGrowthPerWave, Math.min(x, k)) *
      Math.pow(WAVE_CONFIG.hpLateGrowthPerWave, Math.max(0, x - k)),
  );
}

export function getWaveTargetPathLength(wave: number): number {
  // Per triangle tile: ~3 at wave 1, ~6 by wave 15
  const t = Math.min(1, Math.max(0, (wave - 1) / 14));
  return Math.round(
    WAVE_CONFIG.minPathLength +
      t * (WAVE_CONFIG.maxPathLength - WAVE_CONFIG.minPathLength),
  );
}

export function getWaveEntranceCount(wave: number): number {
  if (wave < WAVE_CONFIG.twoEntrancesFromWave) return 1;
  return 2; // a triangle has at most 2 outward sides
}

export function getPathLengthRewardMultiplier(pathLength: number): number {
  const extra = Math.max(0, pathLength - WAVE_CONFIG.minPathLength);
  return Number(
    (1 + extra * WAVE_CONFIG.pathLengthRewardBonusPerCell).toFixed(2),
  );
}

/**
 * Enemy compositions by wave number.
 * Early waves use only Drones and Couriers.
 * Waves 1-10 introduce at least 9 distinct enemy types including boss at wave 10.
 */
export function getWaveComposition(wave: number): WaveEnemyGroup[] {
  if (wave <= 1) {
    return [{ type: 'drone', countMultiplier: 0.9 }];
  }
  if (wave === 2) {
    return [
      { type: 'drone', countMultiplier: 0.8 },
      { type: 'courier', countMultiplier: 0.6 },
    ];
  }
  if (wave === 3) {
    return [
      { type: 'drone', countMultiplier: 0.7 },
      { type: 'courier', countMultiplier: 0.7 },
      { type: 'wash_trader', countMultiplier: 0.8 },
    ];
  }
  if (wave === 4) {
    return [
      { type: 'courier', countMultiplier: 0.7 },
      { type: 'bridge_hopper', countMultiplier: 0.9 },
      { type: 'rug_puller', countMultiplier: 0.8 },
    ];
  }
  if (wave === 5) {
    return [
      { type: 'drone', countMultiplier: 0.7 },
      { type: 'exploit_bot', countMultiplier: 0.9 },
      { type: 'hard_fork', countMultiplier: 0.8 },
      { type: 'market_maker', countMultiplier: 1.0 },
    ];
  }
  if (wave === 6) {
    return [
      { type: 'wash_trader', countMultiplier: 1.0 },
      { type: 'double_spender', countMultiplier: 1.0 },
      { type: 'regulator', countMultiplier: 0.7 },
    ];
  }
  if (wave === 7) {
    return [
      { type: 'bridge_hopper', countMultiplier: 1.0 },
      { type: 'exploit_bot', countMultiplier: 1.0 },
      { type: 'leech', countMultiplier: 1.0 },
    ];
  }
  if (wave === 8) {
    return [
      { type: 'rug_puller', countMultiplier: 1.0 },
      { type: 'hard_fork', countMultiplier: 1.0 },
      { type: 'market_maker', countMultiplier: 1.0 },
      { type: 'whale', countMultiplier: 1.0 },
    ];
  }
  if (wave === 9) {
    return [
      { type: 'wash_trader', countMultiplier: 1.1 },
      { type: 'regulator', countMultiplier: 1.0 },
      { type: 'double_spender', countMultiplier: 1.0 },
      { type: 'leech', countMultiplier: 1.0 },
    ];
  }
  if (wave % 10 === 0) {
    return [
      { type: 'drone', countMultiplier: 0.8 },
      { type: 'market_maker', countMultiplier: 1.0 },
      { type: 'regulator', countMultiplier: 0.7 },
      { type: 'attacker_51', countMultiplier: 1.0 },
    ];
  }
  // Endless waves 11+
  const cycle = wave % 4;
  if (cycle === 1) {
    return [
      { type: 'exploit_bot', countMultiplier: 1.2 },
      { type: 'hard_fork', countMultiplier: 1.1 },
      { type: 'whale', countMultiplier: 1.5 },
    ];
  }
  if (cycle === 2) {
    return [
      { type: 'wash_trader', countMultiplier: 1.2 },
      { type: 'rug_puller', countMultiplier: 1.1 },
      { type: 'regulator', countMultiplier: 1.2 },
      { type: 'leech', countMultiplier: 1.0 },
    ];
  }
  if (cycle === 3) {
    return [
      { type: 'bridge_hopper', countMultiplier: 1.2 },
      { type: 'double_spender', countMultiplier: 1.2 },
      { type: 'market_maker', countMultiplier: 1.5 },
    ];
  }
  return [
    { type: 'courier', countMultiplier: 1.2 },
    { type: 'hard_fork', countMultiplier: 1.2 },
    { type: 'whale', countMultiplier: 2.0 },
  ];
}
