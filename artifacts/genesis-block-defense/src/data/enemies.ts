export type EnemyTypeId =
  | 'drone'
  | 'courier'
  | 'wash_trader'
  | 'rug_puller'
  | 'bridge_hopper'
  | 'exploit_bot'
  | 'hard_fork'
  | 'double_spender'
  | 'market_maker'
  | 'regulator'
  | 'leech'
  | 'whale'
  | 'attacker_51';

export type EnemyShape =
  | 'circle'
  | 'diamond'
  | 'triangle'
  | 'square'
  | 'hexagon'
  | 'star';

export interface EnemyFlags {
  flying?: boolean;
  climbing?: boolean;
  heals?: boolean;
  splits?: boolean;
  duplicates?: boolean;
  teleports?: boolean;
  slowsTowers?: boolean;
  stealsCoin?: boolean;
  spawnsDrones?: boolean;
  boss?: boolean;
}

export interface EnemyDefinition {
  id: EnemyTypeId;
  name: string;
  description: string;
  hpMultiplier: number;
  speed: number; // relative to 1.0 (cells per second baseline)
  /** Blocks armor / (armor + 25) of every hit. Highest today: 50 (Whale). */
  armor: number;
  evasion: number; // 0..1
  bounty: number; // coin per kill
  expReward: number; // exp granted to towers within range on death
  /** Share of a wave's creeps when this type is in the mix. The wave budget sets the real count. */
  baseCount: number;
  /**
   * Wave budget points this creep uses. A Drone is 1. Measured in the tower lab: mixes with
   * the same budget should be closer in difficulty (not equal). Measure again after changing HP, armor, speed or tricks.
   */
  budgetCost: number;
  maxCount?: number;
  leakDamage: number; // HP removed from genesis block on leak
  flags: EnemyFlags;
  color: number;
  shape: EnemyShape;
  radius: number;
  /** Special behavior tuning */
  healPercentPerSec?: number;
  healRadiusHex?: number;
  auraSlowTowersPercent?: number;
  auraRadiusHex?: number;
  coinStealAmount?: number;
  spawnIntervalSec?: number;
  teleportJumpCells?: number;
}

export const ENEMY_DEFINITIONS: Record<EnemyTypeId, EnemyDefinition> = {
  drone: {
    id: 'drone',
    name: 'Drone',
    description: 'Standard mempool spam unit.',
    hpMultiplier: 1.0,
    speed: 1.0,
    armor: 0,
    evasion: 0,
    bounty: 0.12,
    expReward: 10,
    baseCount: 10,
    budgetCost: 1,
    leakDamage: 1,
    flags: {},
    color: 0x38bdf8,
    shape: 'circle',
    radius: 6,
  },
  courier: {
    id: 'courier',
    name: 'Courier',
    description: 'Fast packet runner with light evasion.',
    hpMultiplier: 0.5,
    speed: 1.6,
    armor: 0,
    evasion: 0.2,
    bounty: 0.1,
    expReward: 8,
    baseCount: 12,
    budgetCost: 0.7,
    leakDamage: 1,
    flags: {},
    color: 0x22d3ee,
    shape: 'triangle',
    radius: 5,
  },
  wash_trader: {
    id: 'wash_trader',
    name: 'Wash Trader',
    description: 'Slippery volume faker with 50% evasion.',
    hpMultiplier: 0.6,
    speed: 1.4,
    armor: 0,
    evasion: 0.5,
    bounty: 0.22,
    expReward: 14,
    baseCount: 5,
    budgetCost: 2,
    leakDamage: 1,
    flags: {},
    color: 0xa855f7,
    shape: 'diamond',
    radius: 6,
  },
  rug_puller: {
    id: 'rug_puller',
    name: 'Rug Puller',
    description: 'Vanishes at 50% HP and reappears further down the path.',
    hpMultiplier: 0.8,
    speed: 1.0,
    armor: 5,
    evasion: 0.1,
    bounty: 0.25,
    expReward: 18,
    baseCount: 6,
    budgetCost: 2,
    leakDamage: 2,
    flags: { teleports: true },
    color: 0xf43f5e,
    shape: 'diamond',
    radius: 6.5,
    teleportJumpCells: 4,
  },
  bridge_hopper: {
    id: 'bridge_hopper',
    name: 'Bridge Hopper',
    description: 'Climbs across adjacent non-path hexes to cut corners.',
    hpMultiplier: 1.0,
    speed: 1.1,
    armor: 5,
    evasion: 0,
    bounty: 0.2,
    expReward: 15,
    baseCount: 6,
    budgetCost: 1.4,
    leakDamage: 1,
    flags: { climbing: true },
    color: 0xf59e0b,
    shape: 'square',
    radius: 6,
  },
  exploit_bot: {
    id: 'exploit_bot',
    name: 'Exploit Bot',
    description: 'Flying drone that ignores the path straight to the exit.',
    hpMultiplier: 0.7,
    speed: 1.3,
    armor: 0,
    evasion: 0,
    bounty: 0.24,
    expReward: 16,
    baseCount: 6,
    budgetCost: 0.3,
    leakDamage: 2,
    flags: { flying: true },
    color: 0xfb7185,
    shape: 'triangle',
    radius: 6,
  },
  hard_fork: {
    id: 'hard_fork',
    name: 'Hard Fork',
    description: 'Splits into two 50% HP copies on death.',
    hpMultiplier: 1.5,
    speed: 0.9,
    armor: 15,
    evasion: 0,
    bounty: 0.3,
    expReward: 24,
    baseCount: 4,
    budgetCost: 2.5,
    leakDamage: 2,
    flags: { splits: true },
    color: 0xec4899,
    shape: 'hexagon',
    radius: 7.5,
  },
  double_spender: {
    id: 'double_spender',
    name: 'Double-Spender',
    description: 'Spawns a half-HP clone at 25% of its path.',
    hpMultiplier: 1.2,
    speed: 1.0,
    armor: 5,
    evasion: 0,
    bounty: 0.26,
    expReward: 20,
    baseCount: 5,
    budgetCost: 2,
    leakDamage: 2,
    flags: { duplicates: true },
    color: 0x8b5cf6,
    shape: 'square',
    radius: 7,
  },
  market_maker: {
    id: 'market_maker',
    name: 'Market Maker',
    description: 'Heals nearby enemies 5% max HP per second.',
    hpMultiplier: 1.5,
    speed: 0.9,
    armor: 10,
    evasion: 0,
    bounty: 0.4,
    expReward: 28,
    baseCount: 2,
    budgetCost: 5,
    leakDamage: 2,
    flags: { heals: true },
    color: 0x10b981,
    shape: 'hexagon',
    radius: 7.5,
    healPercentPerSec: 0.05,
    healRadiusHex: 2.2,
  },
  regulator: {
    id: 'regulator',
    name: 'Regulator',
    description: 'Heavily armored; towers within 2 hexes lose 20% attack speed.',
    hpMultiplier: 3.0,
    speed: 0.6,
    armor: 30,
    evasion: 0,
    bounty: 0.55,
    expReward: 40,
    baseCount: 3,
    budgetCost: 12,
    leakDamage: 3,
    flags: { slowsTowers: true },
    color: 0x64748b,
    shape: 'square',
    radius: 8.5,
    auraSlowTowersPercent: 0.2,
    auraRadiusHex: 2.0,
  },
  leech: {
    id: 'leech',
    name: 'Leech',
    description: 'Steals coin from your treasury if it leaks into the base.',
    hpMultiplier: 2.0,
    speed: 1.0,
    armor: 15,
    evasion: 0,
    bounty: 0.35,
    expReward: 26,
    baseCount: 4,
    budgetCost: 4.5,
    leakDamage: 2,
    flags: { stealsCoin: true },
    color: 0x84cc16,
    shape: 'circle',
    radius: 7,
    coinStealAmount: 1.5,
  },
  whale: {
    id: 'whale',
    name: 'Whale',
    description: 'Massive armored juggernaut with huge HP.',
    hpMultiplier: 6.0,
    speed: 0.4,
    armor: 50,
    evasion: 0,
    bounty: 1.2,
    expReward: 85,
    baseCount: 1,
    budgetCost: 13,
    maxCount: 2,
    leakDamage: 5,
    flags: {},
    color: 0x0ea5e9,
    shape: 'hexagon',
    radius: 10,
  },
  attacker_51: {
    id: 'attacker_51',
    name: '51% Attacker',
    description: 'Boss unit that periodically spawns Drones.',
    hpMultiplier: 15.0,
    speed: 0.5,
    armor: 40,
    evasion: 0,
    bounty: 3.5,
    expReward: 200,
    baseCount: 1,
    budgetCost: 18,
    leakDamage: 10,
    flags: { spawnsDrones: true, boss: true },
    color: 0xef4444,
    shape: 'star',
    radius: 12,
    spawnIntervalSec: 3.5,
  },
};

export const ENEMY_LIST: EnemyDefinition[] = Object.values(ENEMY_DEFINITIONS);
