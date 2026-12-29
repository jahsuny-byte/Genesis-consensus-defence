import type { SeededRng } from '@/core/rng';
import type { AttackModifierId } from './modifiers';
import {
  DEFAULT_RARITY_MULTIPLIERS,
  type BannerRarity,
  type DifficultyConfig,
} from './bannerRules';
import { BANNER_EVENT_CONFIG } from './simulation';

export type { BannerRarity };

export interface BannerRarityDef {
  id: BannerRarity;
  label: string;
  shortLabel: string;
  multiplier: number;
  weight: number;
  colorHex: string;
  borderHex: string;
}

export const BANNER_RARITIES: Record<BannerRarity, BannerRarityDef> = {
  common: {
    id: 'common',
    label: 'Common Banner',
    shortLabel: 'COMMON',
    multiplier: DEFAULT_RARITY_MULTIPLIERS.common, // 1x
    weight: 55,
    colorHex: '#94a3b8',
    borderHex: '#64748b',
  },
  rare: {
    id: 'rare',
    label: 'Rare Banner',
    shortLabel: 'RARE',
    multiplier: DEFAULT_RARITY_MULTIPLIERS.rare, // 2x
    weight: 28,
    colorHex: '#38bdf8',
    borderHex: '#0284c7',
  },
  epic: {
    id: 'epic',
    label: 'Epic Banner',
    shortLabel: 'EPIC',
    multiplier: DEFAULT_RARITY_MULTIPLIERS.epic, // 3x
    weight: 13,
    colorHex: '#a855f7',
    borderHex: '#7e22ce',
  },
  legendary: {
    id: 'legendary',
    label: 'Legendary Banner',
    shortLabel: 'LEGENDARY',
    multiplier: DEFAULT_RARITY_MULTIPLIERS.legendary, // 5x
    weight: 4,
    colorHex: '#f59e0b',
    borderHex: '#d97706',
  },
};

export const BANNER_RARITY_ORDER: BannerRarity[] = [
  'common',
  'rare',
  'epic',
  'legendary',
];

export type BannerSource = 'level_up' | 'event' | 'debug' | 'tier_up';

export interface BannerToken {
  id: string;
  rarity: BannerRarity;
  source: BannerSource;
  /** Non-null when bound to a specific tower (e.g. level-up or tier-up). Null for unassigned event banners. */
  assignedTowerId: string | null;
  /** Optional restriction for tower-specific event banners. Null/undefined means any tower. */
  allowedTowerTypes?: AttackModifierId[] | null;
  label?: string;
  waveEarned: number;
}

export interface BannerOfferCard {
  id: string;
  entryId: string;
  entryKind: 'skill' | 'stat';
  action: 'new_slot' | 'boost';
  slotIndex: number;
  name: string;
  shortLabel: string;
  description: string;
  /** The short line and the value (before → after) shown on the card. */
  cardText: string;
  valueBefore?: string;
  valueAfter: string;
  /** Trade-off banners: the cost of the banner after this pick. */
  drawbackText?: string;
  accentHex: string;
  rarity: BannerRarity;
  boostDelta: number;
  currentTotal: number;
  resultingTotal: number;
  effectDeltaText: string;
  resultingEffectText: string;
  fractional?: boolean;
  currentWholeSteps?: number;
  resultingWholeSteps?: number;
  wastesBeyondCap: boolean;
  capWarningText?: string;
  /** Set when this pick changes nothing yet: the banner only grows again at a later boost. */
  noGainText?: string;
  tags?: string[];
}

export interface ActiveBanner {
  id: string;
  token: BannerToken;
  targetTowerId: string;
  isFullSlots: boolean;
  cards: BannerOfferCard[];
  rerolled: boolean;
}

export type AutoPickFallback = 'ask' | 'random' | 'highest_total';
export type EventBannerRouting = 'ask' | 'highest_priority_match' | 'lowest_level';

export const BANNER_CONFIG = {
  maxSlots: 3,
  offerSize: 3,
  tagMatchWeight: 0.6,
  upgradeCostInflationRate: 0.3,
};

/**
 * Computes rarity weights shifted by wave number and tower level tier.
 * Higher waves and higher level tiers shift probability toward Rare, Epic, and Legendary.
 */
export function getRarityWeights(
  levelTier: number,
  wave: number,
  difficulty: DifficultyConfig,
): number[] {
  const shift =
    (wave * BANNER_EVENT_CONFIG.rarityShiftWaveFactor +
      levelTier * BANNER_EVENT_CONFIG.rarityShiftTierFactor) *
    difficulty.waveRarityShift;
  const wCommon = Math.max(
    BANNER_EVENT_CONFIG.minCommonWeight,
    difficulty.baseRarityWeights.common - shift * BANNER_EVENT_CONFIG.commonShiftSlope,
  );
  const wRare =
    difficulty.baseRarityWeights.rare + shift * BANNER_EVENT_CONFIG.rareShiftSlope;
  const wEpic =
    difficulty.baseRarityWeights.epic + shift * BANNER_EVENT_CONFIG.epicShiftSlope;
  const wLegendary =
    difficulty.baseRarityWeights.legendary + shift * BANNER_EVENT_CONFIG.legendaryShiftSlope;
  return [wCommon, wRare, wEpic, wLegendary];
}

export function rollBannerRarity(
  levelTier: number,
  wave: number,
  rng: SeededRng,
  difficulty: DifficultyConfig,
): BannerRarity {
  const weights = getRarityWeights(levelTier, wave, difficulty);
  return rng.weightedPick(BANNER_RARITY_ORDER, weights);
}

export function getInflatedUpgradeCost(
  baseCost: number,
  timesPurchased: number,
  discount: number = 0,
): number {
  const inflated =
    baseCost * Math.pow(1 + BANNER_CONFIG.upgradeCostInflationRate, timesPurchased);
  return Math.max(5, Math.round(inflated * (1 - discount)));
}
