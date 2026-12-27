import { COMBAT_CONFIG } from '@/data/simulation';
import { ENEMY_DEFINITIONS, type EnemyTypeId } from '@/data/enemies';
import { SEND_CONFIG } from '@/data/sends';
import type { SeededRng } from '@/core/rng';
import { getWaveCreepTypes } from './spawning';

/** Rough toughness of one creep: HP, then armor and evasion on top. */
export function getCreepToughness(type: EnemyTypeId): number {
  const d = ENEMY_DEFINITIONS[type];
  return (d.hpMultiplier * (1 + d.armor / COMBAT_CONFIG.armorHalfPoint)) / Math.max(0.05, 1 - d.evasion);
}

/** The wave's creep types, weakest first (bosses left out if configured). */
export function getSendableTypes(wave: number): EnemyTypeId[] {
  const types = Array.from(new Set(getWaveCreepTypes(Math.max(1, wave))));
  const allowed = types.filter((t) => !(SEND_CONFIG.excludeBosses && ENEMY_DEFINITIONS[t].flags.boss));
  const list = allowed.length > 0 ? allowed : types;
  return list.sort((a, b) => getCreepToughness(a) - getCreepToughness(b));
}

export interface SendPlan {
  /** Volatility after this sale (0..). */
  volatility: number;
  /** 0 = weakest type of the wave, 1 = toughest. */
  severity: number;
  types: EnemyTypeId[];
}

/** Count of creeps for a sale size. */
export function getSendCount(coinSold: number): number {
  if (coinSold <= 0.0001) return 0;
  return Math.max(1, Math.min(SEND_CONFIG.maxCreepsPerSale, Math.round(coinSold * SEND_CONFIG.creepsPerCoin)));
}

/**
 * Plans the creeps one sale sends. `priceDrop` is this sale's price drop as a
 * fraction; `priorVolatility` is what the seller already built up this round.
 */
export function planSend(wave: number, coinSold: number, priceDrop: number, priorVolatility: number, rng?: SeededRng): SendPlan {
  const volatility = Math.max(0, priorVolatility) + Math.max(0, priceDrop);
  const severity = Math.min(1, volatility / Math.max(0.001, SEND_CONFIG.volatilityForToughest));
  const ranked = getSendableTypes(wave);
  const count = getSendCount(coinSold);
  const centre = Math.round(severity * (ranked.length - 1));
  const types: EnemyTypeId[] = [];
  for (let i = 0; i < count; i++) {
    const jitter = rng && SEND_CONFIG.rankSpread > 0 ? rng.int(-SEND_CONFIG.rankSpread, SEND_CONFIG.rankSpread) : 0;
    const idx = Math.max(0, Math.min(ranked.length - 1, centre + jitter));
    types.push(ranked[idx]);
  }
  return { volatility, severity, types };
}
