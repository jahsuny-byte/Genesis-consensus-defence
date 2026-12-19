export type PowerSourceId =
  | 'solar'
  | 'wind'
  | 'hydro'
  | 'gas'
  | 'coal'
  | 'nuclear';

export interface PowerSourceDef {
  id: PowerSourceId;
  name: string;
  production: number; // energy generated per wave
  efficiency: number; // multiplier on energy -> hash conversion
  fiatCostPerWave: number; // upkeep bill per wave
  upgradeCostFiat: number;
  pollutionPerWave: number; // stub tracked metric
  description: string;
}

export const POWER_SOURCES: Record<PowerSourceId, PowerSourceDef> = {
  solar: {
    id: 'solar',
    name: 'Solar Array',
    production: 45,
    efficiency: 1.0,
    fiatCostPerWave: 8,
    upgradeCostFiat: 0,
    pollutionPerWave: 1,
    description: 'Clean starter array with low upkeep.',
  },
  wind: {
    id: 'wind',
    name: 'Wind Farm',
    production: 70,
    efficiency: 1.05,
    fiatCostPerWave: 14,
    upgradeCostFiat: 90,
    pollutionPerWave: 1,
    description: 'Steady mid-tier renewable output.',
  },
  hydro: {
    id: 'hydro',
    name: 'Hydro Dam',
    production: 105,
    efficiency: 1.15,
    fiatCostPerWave: 22,
    upgradeCostFiat: 190,
    pollutionPerWave: 2,
    description: 'High efficiency baseload hydro power.',
  },
  gas: {
    id: 'gas',
    name: 'Gas Turbine',
    production: 150,
    efficiency: 1.1,
    fiatCostPerWave: 38,
    upgradeCostFiat: 320,
    pollutionPerWave: 8,
    description: 'High output with moderate carbon footprint.',
  },
  coal: {
    id: 'coal',
    name: 'Coal Plant',
    production: 210,
    efficiency: 1.0,
    fiatCostPerWave: 50,
    upgradeCostFiat: 460,
    pollutionPerWave: 18,
    description: 'Cheap raw megawatts with heavy pollution.',
  },
  nuclear: {
    id: 'nuclear',
    name: 'Nuclear Reactor',
    production: 340,
    efficiency: 1.35,
    fiatCostPerWave: 85,
    upgradeCostFiat: 780,
    pollutionPerWave: 2,
    description: 'Massive clean energy output for endgame mining.',
  },
};

export const POWER_SOURCE_ORDER: PowerSourceId[] = [
  'solar',
  'wind',
  'hydro',
  'gas',
  'coal',
  'nuclear',
];

export interface StorageTierDef {
  level: number;
  name: string;
  capacity: number;
  maxDischargePerWave: number;
  upgradeCostFiat: number;
}

export const STORAGE_TIERS: StorageTierDef[] = [
  { level: 1, name: 'Lead-Acid Rack', capacity: 80, maxDischargePerWave: 60, upgradeCostFiat: 0 },
  { level: 2, name: 'Li-Ion Pack', capacity: 160, maxDischargePerWave: 110, upgradeCostFiat: 100 },
  { level: 3, name: 'Grid Megapack', capacity: 300, maxDischargePerWave: 200, upgradeCostFiat: 240 },
  { level: 4, name: 'Cryo Capacitor', capacity: 550, maxDischargePerWave: 380, upgradeCostFiat: 520 },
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
  startingEnergy: 50,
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
  /** Holding coin raises price each wave by convictionGainPerWave */
  convictionGainPerWave: 0.06,
  /** Idle hash sold as compute yields this much fiat per hash */
  idleHashFiatRate: 0.85,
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

/** Stub hooks for future systems */
export interface FudState {
  activeLevel: number;
  notes: string;
}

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
