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
  baseHashCost: number;
  /** Every tower bought multiplies the next tower's cost by (1 + inflationRate). */
  costInflationRate: number;
  defaultEnergyBudget: number;
  skillEnergyCost: number;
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
  baseHashCost: 35,
  costInflationRate: 0.22,
  defaultEnergyBudget: 10,
  skillEnergyCost: 2,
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
    BASE_TOWER_CONFIG.baseHashCost * TUNING.towerCost *
      Math.pow(1 + BASE_TOWER_CONFIG.costInflationRate, towersPurchased),
  );
}

export function getTowerTypeCost(
  towerType: AttackModifierId,
  purchasedOfType: number,
): number {
  const baseCost = ATTACK_MODIFIERS[towerType]?.baseCostHash ?? BASE_TOWER_CONFIG.baseHashCost;
  return Math.round(
    baseCost * TUNING.towerCost * Math.pow(1 + BASE_TOWER_CONFIG.costInflationRate, purchasedOfType),
  );
}
