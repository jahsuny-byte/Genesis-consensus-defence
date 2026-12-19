import { TUNING } from './tuning';
import { ATTACK_MODIFIERS, type AttackModifierId } from './modifiers';

export type TargetingPriority =
  | 'first'
  | 'strongest'
  | 'weakest'
  | 'fastest'
  | 'most_armored'
  | 'largest_group';

export const TARGETING_PRIORITIES: readonly {
  id: TargetingPriority;
  label: string;
}[] = [
  { id: 'first', label: 'First (Closest to Base)' },
  { id: 'strongest', label: 'Strongest (Highest HP)' },
  { id: 'weakest', label: 'Weakest (Lowest HP)' },
  { id: 'fastest', label: 'Fastest' },
  { id: 'most_armored', label: 'Most Armored' },
  { id: 'largest_group', label: 'Largest Group (Most Clumped)' },
];

export interface BaseTowerConfig {
  name: string;
  baseDamage: number;
  baseAttackSpeed: number; // shots per second
  baseRangeHex: number; // in hex cells
  baseAccuracy: number; // subtracts from enemy evasion
  baseCritChance: number;
  baseCritMultiplier: number;
  baseFiatCost: number;
  /** Every tower bought multiplies the next tower's cost by (1 + inflationRate). */
  costInflationRate: number;
  baseExpToLevel: number;
  expGrowthPerLevel: number;
}

export const BASE_TOWER_CONFIG: BaseTowerConfig = {
  name: 'Hash Turret',
  baseDamage: 18,
  baseAttackSpeed: 1.15,
  baseRangeHex: 1,
  baseAccuracy: 0.05,
  baseCritChance: 0.05,
  baseCritMultiplier: 1.5,
  baseFiatCost: 35,
  costInflationRate: 0.22,
  baseExpToLevel: 50,
  expGrowthPerLevel: 1.45,
};

export function getExpForNextLevel(level: number): number {
  return Math.round(
    BASE_TOWER_CONFIG.baseExpToLevel *
      Math.pow(BASE_TOWER_CONFIG.expGrowthPerLevel, Math.max(0, level - 1)),
  );
}

export function getNextTowerCost(towersPurchased: number): number {
  return Math.round(
    BASE_TOWER_CONFIG.baseFiatCost * TUNING.towerCost *
      Math.pow(1 + BASE_TOWER_CONFIG.costInflationRate, towersPurchased),
  );
}

export function getTowerTypeCost(
  towerType: AttackModifierId,
  purchasedOfType: number,
): number {
  const baseCost = ATTACK_MODIFIERS[towerType]?.baseCostFiat ?? BASE_TOWER_CONFIG.baseFiatCost;
  return Math.round(
    baseCost * TUNING.towerCost * Math.pow(1 + BASE_TOWER_CONFIG.costInflationRate, purchasedOfType),
  );
}

/**
 * Towers are the rigs: they draw energy each wave and mine hash equal to their
 * damage per second. Energy per wave by tier (index = tier): 1 energy per 2
 * base damage per second. Tier 3 is a placeholder until second merges exist.
 */
export const TOWER_POWER_CONFIG = {
  energyByTier: [0, 10, 19, 30] as number[],
};

export function getTowerEnergyDraw(tier: number = 1): number {
  const t = TOWER_POWER_CONFIG.energyByTier;
  return t[Math.max(1, Math.min(t.length - 1, tier))];
}

/**
 * (Retired) Tower hash upkeep, charged at the end of every wave. Rises with tower level;
 * the Hash Efficiency stat removes a share of it. If the pool can't cover it,
 * every tower fires slower next wave in proportion to the shortfall.
 */
export const TOWER_UPKEEP_CONFIG = {
  /** Hash per wave for a level 1 tower. */
  baseHashPerWave: 1,
  /** Multiplier per level above 1 (x1.2 = +20% per level). */
  growthPerLevel: 1.2,
  /** Fire-rate floor when no upkeep is paid at all. */
  minThrottle: 0.5,
};

export function getTowerUpkeep(level: number, hashEfficiency: number = 0): number {
  const raw =
    TOWER_UPKEEP_CONFIG.baseHashPerWave *
    Math.pow(TOWER_UPKEEP_CONFIG.growthPerLevel, Math.max(0, level - 1));
  return raw * Math.max(0, 1 - hashEfficiency);
}
