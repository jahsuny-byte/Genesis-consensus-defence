export type BannerRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface BannerRarityDef {
  id: BannerRarity;
  label: string;
  weight: number;
  /** Multiplier applied to upgrade strength or bonus levels */
  strengthMultiplier: number;
  levelsGranted: number;
  colorHex: string;
  borderHex: string;
  costDiscount: number; // 0 = full price
}

export const BANNER_RARITIES: Record<BannerRarity, BannerRarityDef> = {
  common: {
    id: 'common',
    label: 'Common Banner',
    weight: 50,
    strengthMultiplier: 1.0,
    levelsGranted: 1,
    colorHex: '#94a3b8',
    borderHex: '#64748b',
    costDiscount: 0,
  },
  rare: {
    id: 'rare',
    label: 'Rare Banner',
    weight: 30,
    strengthMultiplier: 1.15,
    levelsGranted: 1,
    colorHex: '#38bdf8',
    borderHex: '#0284c7',
    costDiscount: 0.05,
  },
  epic: {
    id: 'epic',
    label: 'Epic Banner',
    weight: 15,
    strengthMultiplier: 1.35,
    levelsGranted: 2,
    colorHex: '#a855f7',
    borderHex: '#7e22ce',
    costDiscount: 0.1,
  },
  legendary: {
    id: 'legendary',
    label: 'Legendary Banner',
    weight: 5,
    strengthMultiplier: 1.6,
    levelsGranted: 2,
    colorHex: '#f59e0b',
    borderHex: '#d97706',
    costDiscount: 0.15,
  },
};

export const BANNER_CONFIG = {
  /** Trigger a banner event automatically every N waves completed (plus wave 1). */
  everyNWaves: 2,
  startingRerolls: 1,
  upgradeCostInflationRate: 0.3,
};

export function getInflatedUpgradeCost(
  baseCost: number,
  timesPurchased: number,
  discount: number = 0,
): number {
  const inflated =
    baseCost * Math.pow(1 + BANNER_CONFIG.upgradeCostInflationRate, timesPurchased);
  return Math.max(5, Math.round(inflated * (1 - discount)));
}
