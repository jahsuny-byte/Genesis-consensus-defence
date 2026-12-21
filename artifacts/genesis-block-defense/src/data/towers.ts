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
 * Rig tiers (index = tier, 1..4). Towers are the rigs: upgrading a tier costs fiat,
 * raises damage, draws more energy, and grants one banner pick of the tier's rarity.
 * Hash mined = rated damage per second (full uptime, no banners). Energy rises faster
 * than damage so top tiers are strong but power-hungry. All numbers are placeholders.
 */
/** Per-type stats as a percentage of BASE_TOWER_CONFIG (100 = the setting). */
export interface TowerTypeStatPercents {
  /** 1 - damage per hit */
  damage: number;
  /** 2 - shots per second */
  attackSpeed: number;
  /** 3 - range */
  range: number;
  /** 4 - accuracy */
  accuracy: number;
  /** 5 - crit: scales both crit chance and crit bonus damage */
  crit: number;
}

/** Tower letters A-F, in order. */
export const TOWER_TYPE_LETTERS = [
  ['A', 'chain'],
  ['B', 'penetration'],
  ['C', 'splash'],
  ['D', 'dot'],
  ['E', 'armor_reduction'],
  ['F', 'long_range'],
] as const;

export const TOWER_TYPE_STATS: Record<string, TowerTypeStatPercents> = {
  chain: { damage: 75, attackSpeed: 120, range: 130, accuracy: 100, crit: 200 },
  penetration: { damage: 150, attackSpeed: 80, range: 150, accuracy: 105, crit: 120 },
  splash: { damage: 120, attackSpeed: 75, range: 200, accuracy: 100, crit: 100 },
  dot: { damage: 85, attackSpeed: 100, range: 100, accuracy: 100, crit: 80 },
  armor_reduction: { damage: 55, attackSpeed: 150, range: 85, accuracy: 100, crit: 100 },
  long_range: { damage: 180, attackSpeed: 55, range: 250, accuracy: 115, crit: 100 },
};

const FULL_STATS: TowerTypeStatPercents = { damage: 100, attackSpeed: 100, range: 100, accuracy: 100, crit: 100 };

/** Stat percentages for a tower type (unknown types get 100% everywhere). */
export function getTowerTypeStats(type: string | undefined): TowerTypeStatPercents {
  return (type && TOWER_TYPE_STATS[type]) || FULL_STATS;
}

export const TOWER_TIER_CONFIG = {
  maxTier: 4,
  names: ['', 'CPU', 'GPU', 'FPGA', 'ASIC'] as string[],
  /** Banner slots by tier. */
  slots: [0, 1, 2, 2, 3] as number[],
  /** Percentage points added to every type stat (1-5) per tier above CPU. */
  statPointsPerTier: 5,
  /** Hash mined per wave by tier. Not tied to damage. Higher tiers mine more per unit of energy. */
  hashRate: [0, 20, 60, 180, 500] as number[],
  /** Energy drawn per wave by tier. */
  energy: [0, 10, 22, 45, 90] as number[],
  /** Upgrade fiat cost into this tier, as a multiple of the tower type's base cost. */
  upgradeCostMult: [0, 0, 2, 5, 12] as number[],
  /** Banner rarity granted on reaching this tier. */
  bannerRarity: ['', '', 'common', 'rare', 'epic'] as string[],
};

/** Kept for the tuning page: energy per wave by tier. */
export const TOWER_POWER_CONFIG = { energyByTier: TOWER_TIER_CONFIG.energy };

function tierIndex(tier: number | undefined): number {
  return Math.max(1, Math.min(TOWER_TIER_CONFIG.maxTier, tier ?? 1));
}

export function getTowerHashOutput(tier: number = 1): number {
  return TOWER_TIER_CONFIG.hashRate[tierIndex(tier)];
}

export function getTowerEnergyDraw(tier: number = 1): number {
  return TOWER_TIER_CONFIG.energy[tierIndex(tier)];
}

/** Percentage points a tier adds to every type stat: CPU 0, GPU 5, FPGA 10, ASIC 15. */
export function getTierStatPoints(tier: number | undefined): number {
  return (tierIndex(tier) - 1) * TOWER_TIER_CONFIG.statPointsPerTier;
}

/** Type stat percentages with the rig tier's points added. */
export function getTowerStatPercents(type: string | undefined, tier: number | undefined): TowerTypeStatPercents {
  const b = getTowerTypeStats(type);
  const k = getTierStatPoints(tier);
  return { damage: b.damage + k, attackSpeed: b.attackSpeed + k, range: b.range + k, accuracy: b.accuracy + k, crit: b.crit + k };
}

export function getTierSlots(tier: number | undefined): number {
  return TOWER_TIER_CONFIG.slots[tierIndex(tier)];
}

export function getTierName(tier: number | undefined): string {
  return TOWER_TIER_CONFIG.names[tierIndex(tier)];
}

/** Fiat to upgrade a tower of this type from `tier` to the next; null at max tier. */
export function getTierUpgradeCost(towerType: AttackModifierId, tier: number | undefined): number | null {
  const next = tierIndex(tier) + 1;
  if (next > TOWER_TIER_CONFIG.maxTier) return null;
  const base = ATTACK_MODIFIERS[towerType]?.baseCostFiat ?? BASE_TOWER_CONFIG.baseFiatCost;
  return Math.round(base * TUNING.towerCost * TOWER_TIER_CONFIG.upgradeCostMult[next]);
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
