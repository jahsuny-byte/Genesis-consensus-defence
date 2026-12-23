export type PowerSourceId =
  | 'solar'
  | 'wind'
  | 'hydro'
  | 'gas'
  | 'coal';

export interface PowerSourceDef {
  id: PowerSourceId;
  name: string;
  production: number; // output in MW. One wave counts as one hour, so 1 MW gives 1 MWh per wave
  upgradeCostFiat: number;
  pollutionPerWave: number; // stub tracked metric
  description: string;
}

export const POWER_SOURCES: Record<PowerSourceId, PowerSourceDef> = {
  solar: {
    id: 'solar',
    name: 'Solar Array',
    production: 5,
    upgradeCostFiat: 0,
    pollutionPerWave: 0,
    description: 'Clean starter array.',
  },
  wind: {
    id: 'wind',
    name: 'Wind Farm',
    production: 10,
    upgradeCostFiat: 90,
    pollutionPerWave: 0,
    description: 'Clean mid-size power.',
  },
  coal: {
    id: 'coal',
    name: 'Coal Plant',
    production: 20,
    upgradeCostFiat: 150,
    pollutionPerWave: 18,
    description: 'Cheap and dirty.',
  },
  gas: {
    id: 'gas',
    name: 'Gas Turbine',
    production: 20,
    upgradeCostFiat: 250,
    pollutionPerWave: 11,
    description: 'Cleaner than coal, and switches on instantly.',
  },
  hydro: {
    id: 'hydro',
    name: 'Hydro Dam',
    production: 20,
    upgradeCostFiat: 350,
    pollutionPerWave: 0,
    description: 'Big clean power at a high price.',
  },
};

/** Cheapest first. */
export const POWER_SOURCE_ORDER: PowerSourceId[] = ['solar', 'wind', 'coal', 'gas', 'hydro'];

export interface StorageTierDef {
  level: number;
  name: string;
  capacity: number; // MWh
  maxDischargePerWave: number;
  upgradeCostFiat: number;
}

export const STORAGE_TIERS: StorageTierDef[] = [
  { level: 1, name: 'Lead-Acid Rack', capacity: 8, maxDischargePerWave: 6, upgradeCostFiat: 0 },
  { level: 2, name: 'Li-Ion Pack', capacity: 16, maxDischargePerWave: 11, upgradeCostFiat: 100 },
  { level: 3, name: 'Grid Megapack', capacity: 30, maxDischargePerWave: 20, upgradeCostFiat: 240 },
  { level: 4, name: 'Cryo Capacitor', capacity: 55, maxDischargePerWave: 38, upgradeCostFiat: 520 },
];

export type MiningHardwareId = 'cpu' | 'gpu' | 'fpga' | 'asic';

export interface MiningHardwareDef {
  id: MiningHardwareId;
  name: string;
  hashPerEnergy: number; // hash produced per unit of energy allocated
  baseHashBonus: number;
  upgradeCostFiat: number;
  description: string;
}

export const MINING_HARDWARE: Record<MiningHardwareId, MiningHardwareDef> = {
  cpu: {
    id: 'cpu',
    name: 'CPU Cluster',
    hashPerEnergy: 1.0,
    baseHashBonus: 20,
    upgradeCostFiat: 0,
    description: 'Humble starter mining rack.',
  },
  gpu: {
    id: 'gpu',
    name: 'GPU Rig Farm',
    hashPerEnergy: 1.55,
    baseHashBonus: 45,
    upgradeCostFiat: 120,
    description: 'Parallelized hash output.',
  },
  fpga: {
    id: 'fpga',
    name: 'FPGA Array',
    hashPerEnergy: 2.3,
    baseHashBonus: 90,
    upgradeCostFiat: 280,
    description: 'Custom silicon tuned for block discovery.',
  },
  asic: {
    id: 'asic',
    name: 'ASIC Immersion Pod',
    hashPerEnergy: 3.4,
    baseHashBonus: 180,
    upgradeCostFiat: 600,
    description: 'Industrial-scale hash dominance.',
  },
};

export const MINING_HARDWARE_ORDER: MiningHardwareId[] = [
  'cpu',
  'gpu',
  'fpga',
  'asic',
];

export const ECONOMY_CONFIG = {
  startingBaseHp: 20,
  startingEnergy: 5,
  startingHash: 90,
  startingCoin: 4.0,
  startingFiat: 140,
  startingCoinPrice: 10,
  minCoinPrice: 8,
  /** Selling coin drops price by sellAmount * sellPriceImpactRate * currentPrice / 100 (capped) */
  sellPriceImpactPerCoin: 0.045,
  maxSingleSaleImpact: 0.45,
  /** Each wave price recovers toward equilibrium by this fraction of the deficit */
  priceRecoveryRate: 0.18,
  /** Mining pool & difficulty tuning */
  baseBlocksPerWave: 8,
  blocksGrowthPerWave: 1,
  baseBlockRewardCoin: 0.85,
  baseDifficulty: 165, // deliberately tough early so >50% blocks is rare early game
  difficultyStepWaves: 3,
  difficultyMultiplierPerStep: 1.38,
  halvingEveryWaves: 6,
  halvingFactor: 0.5,
  frontierRevealThreshold: 0.5, // >50% blocks reveals frontier tile stats
};

export interface ForesightBuildingStub {
  unlocked: boolean;
  tier: number;
}

export interface MarketEventStub {
  id: string;
  active: boolean;
}

export interface RelicHooks {
  /** Extra choices offered in upgrade banners (0 = default 2 choices; 1 = 3 choices). */
  extraBannerChoices: number;
  /** Bonus quality weight for frontier tile generation (stub). */
  frontierQualityBonus: number;
  /** Active relic IDs (stub). */
  relicIds: string[];
}
