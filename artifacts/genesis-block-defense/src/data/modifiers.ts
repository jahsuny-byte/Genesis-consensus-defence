export type AttackModifierId =
  | 'chain'
  | 'penetration'
  | 'splash'
  | 'aura'
  | 'dot'
  | 'armor_reduction'
  | 'stacking_damage'
  | 'long_range';

export type StatModifierId =
  | 'damage'
  | 'attack_speed'
  | 'range'
  | 'accuracy'
  | 'crit'
  | 'bounty';

export interface AttackModifierDef {
  id: AttackModifierId;
  name: string;
  shortLabel: string;
  description: string;
  ultimateName: string;
  ultimateDescription: string;
  maxLevel: number;
  baseCostFiat: number;
  implemented: boolean;
  color: number;
  accentHex: string;
  /** Scaling params per level */
  params: {
    baseBounces?: number;
    bounceDamageRatio?: number;
    pierceDamageRatio?: number;
    pierceRangeRatio?: number;
    pierceRangeDecay?: number;
    pierceUltimateSlow?: number;
    splashRadiusHex?: number;
    splashRadiusPerLevel?: number;
    splashDamageRatio?: number;
    splashDensityPerLevel?: number;
    auraSlowPercent?: number;
    auraSlowPerLevel?: number;
    auraTickDamageRatio?: number;
    auraFreezeIntervalSec?: number;
    dotPercentPerSec?: number;
    dotPercentPerLevel?: number;
    dotDurationSec?: number;
    dotSpreadRadiusHex?: number;
    armorStripPerHit?: number;
    armorStripDurationSec?: number;
    armorMaxStacks?: number;
    armorUltimateVulnBonus?: number;
    stackingBonusPerHit?: number;
    longRangeBonusHex?: number;
    relayDamageMult?: number;
    relaySpeedMult?: number;
  };
}

export interface StatModifierDef {
  id: StatModifierId;
  name: string;
  shortLabel: string;
  description: string;
  ultimateName: string;
  ultimateDescription: string;
  maxLevel: number;
  baseCostFiat: number;
  perLevelValue: number;
  secondaryPerLevel?: number;
  accentHex: string;
}

export const GLOBAL_MAX_SLOW = 0.8;

export const ATTACK_MODIFIERS: Record<AttackModifierId, AttackModifierDef> = {
  chain: {
    id: 'chain',
    name: 'Arc Rig',
    shortLabel: 'ARC',
    description:
      'Bounces to the furthest enemy within tower range from the hit target for 75% damage per bounce.',
    ultimateName: 'Forked Lightning',
    ultimateDescription: 'Each bounce splits into 2 simultaneous lightning forks.',
    maxLevel: 5,
    baseCostFiat: 30,
    implemented: true,
    color: 0x38bdf8,
    accentHex: '#38bdf8',
    params: {
      baseBounces: 1,
      bounceDamageRatio: 0.75,
    },
  },
  penetration: {
    id: 'penetration',
    name: 'Rail Rig',
    shortLabel: 'RAIL',
    description:
      '50% damage pierces in a straight line to the next target within 50% range, decaying 50% range per hit.',
    ultimateName: 'Cryo Lance',
    ultimateDescription:
      'First enemy hit is slowed by 50%, decaying by half on each subsequent pierced target.',
    maxLevel: 5,
    baseCostFiat: 32,
    implemented: true,
    color: 0x22d3ee,
    accentHex: '#22d3ee',
    params: {
      pierceDamageRatio: 0.5,
      pierceRangeRatio: 0.5,
      pierceRangeDecay: 0.5,
      pierceUltimateSlow: 0.5,
    },
  },
  splash: {
    id: 'splash',
    name: 'Thermal Rig',
    shortLabel: 'THERMAL',
    description:
      '1-hex blast deals 50% damage to nearby enemies. Upgrades expand radius and flatten damage falloff (density).',
    ultimateName: 'Chain Detonation',
    ultimateDescription: 'Enemies killed by splash explode for a secondary blast.',
    maxLevel: 5,
    baseCostFiat: 34,
    implemented: true,
    color: 0xf97316,
    accentHex: '#f97316',
    params: {
      splashRadiusHex: 1.0,
      splashRadiusPerLevel: 0.25,
      splashDamageRatio: 0.5,
      splashDensityPerLevel: 0.12,
    },
  },
  aura: {
    id: 'aura',
    name: 'Consensus Aura (retired)',
    shortLabel: 'AURA',
    description:
      'Retired as a rig: auras now come only from pools. Kept for old saves.',
    ultimateName: 'Block Freeze',
    ultimateDescription: 'Periodically triggers a near-freeze pulse (80% slow).',
    maxLevel: 5,
    baseCostFiat: 35,
    implemented: false,
    color: 0x818cf8,
    accentHex: '#818cf8',
    params: {
      auraSlowPercent: 0.2,
      auraSlowPerLevel: 0.08,
      auraTickDamageRatio: 0.35,
      auraFreezeIntervalSec: 4.5,
    },
  },
  dot: {
    id: 'dot',
    name: 'Burn Rig',
    shortLabel: 'BURN',
    description:
      'Applies 20% hit damage/sec for 3s (refreshes, no stack). DoT ignores half of enemy armor.',
    ultimateName: 'Mempool Contagion',
    ultimateDescription: 'Burning enemies spread their burn to nearby targets on death.',
    maxLevel: 5,
    baseCostFiat: 28,
    implemented: true,
    color: 0x10b981,
    accentHex: '#10b981',
    params: {
      dotPercentPerSec: 0.2,
      dotPercentPerLevel: 0.08,
      dotDurationSec: 3.0,
      dotSpreadRadiusHex: 1.6,
    },
  },
  armor_reduction: {
    id: 'armor_reduction',
    name: 'Shred Rig',
    shortLabel: 'SHRED',
    description:
      'Each hit strips flat armor for 4s, stacking up to a cap.',
    ultimateName: 'Zero-Knowledge Breach',
    ultimateDescription: 'At max stacks, target armor becomes 0 and it takes +25% damage.',
    maxLevel: 5,
    baseCostFiat: 28,
    implemented: true,
    color: 0xfacc15,
    accentHex: '#facc15',
    params: {
      armorStripPerHit: 2,
      armorStripDurationSec: 4.0,
      armorMaxStacks: 5,
      armorUltimateVulnBonus: 0.25,
    },
  },
  stacking_damage: {
    id: 'stacking_damage',
    name: 'Nonce Lock',
    shortLabel: 'NONCE',
    description:
      'Pool-only: +8% damage per consecutive hit on the same target (max 10 stacks); resets on switch.',
    ultimateName: 'Hash Overdrive',
    ultimateDescription: '[Stub] Triggers a burst at max stacks.',
    maxLevel: 5,
    baseCostFiat: 30,
    implemented: false,
    color: 0xe879f9,
    accentHex: '#e879f9',
    params: {
      stackingBonusPerHit: 0.08,
    },
  },
  long_range: {
    id: 'long_range',
    name: 'Relay Rig',
    shortLabel: 'RELAY',
    description:
      'Long range, single target. +1.5 range, heavy slow shots: x1.8 damage, x0.55 fire rate.',
    ultimateName: 'Tile-Wide Watchtower',
    ultimateDescription: 'Tile-wide range prioritizing highest HP.',
    maxLevel: 5,
    baseCostFiat: 34,
    implemented: true,
    color: 0x94a3b8,
    accentHex: '#94a3b8',
    params: {
      longRangeBonusHex: 1.5,
      relayDamageMult: 1.8,
      relaySpeedMult: 0.55,
    },
  },
};

export const IMPLEMENTED_ATTACK_MODIFIER_IDS: AttackModifierId[] = (
  Object.keys(ATTACK_MODIFIERS) as AttackModifierId[]
).filter((id) => ATTACK_MODIFIERS[id].implemented);

export const STAT_MODIFIERS: Record<StatModifierId, StatModifierDef> = {
  damage: {
    id: 'damage',
    name: 'Overclock Damage',
    shortLabel: 'DMG',
    description: '+15% base damage per level.',
    ultimateName: 'ASIC Overdrive',
    ultimateDescription: 'Additional +35% flat damage multiplier.',
    maxLevel: 5,
    baseCostFiat: 22,
    perLevelValue: 0.15,
    accentHex: '#f87171',
  },
  attack_speed: {
    id: 'attack_speed',
    name: 'Clock Rate',
    shortLabel: 'SPD',
    description: '+10% attack speed per level.',
    ultimateName: 'Hyperclock',
    ultimateDescription: 'Additional +25% fire rate.',
    maxLevel: 5,
    baseCostFiat: 22,
    perLevelValue: 0.1,
    accentHex: '#38bdf8',
  },
  range: {
    id: 'range',
    name: 'Signal Reach',
    shortLabel: 'RNG',
    description: '+8% attack range per level.',
    ultimateName: 'Mesh Relay',
    ultimateDescription: 'Additional +1.0 hex flat range.',
    maxLevel: 5,
    baseCostFiat: 20,
    perLevelValue: 0.08,
    accentHex: '#34d399',
  },
  accuracy: {
    id: 'accuracy',
    name: 'Deterministic Lock',
    shortLabel: 'ACC',
    description: 'Reduces enemy evasion by 12% per level.',
    ultimateName: 'True Sight',
    ultimateDescription: 'Attacks can never miss.',
    maxLevel: 5,
    baseCostFiat: 18,
    perLevelValue: 0.12,
    accentHex: '#a78bfa',
  },
  crit: {
    id: 'crit',
    name: 'Lucky Nonce (Crit)',
    shortLabel: 'CRIT',
    description: '+8% crit chance and +20% crit damage per level.',
    ultimateName: 'Golden Nonce',
    ultimateDescription: 'Critical hits deal 2.5x damage.',
    maxLevel: 5,
    baseCostFiat: 24,
    perLevelValue: 0.08,
    secondaryPerLevel: 0.2,
    accentHex: '#fbbf24',
  },
  bounty: {
    id: 'bounty',
    name: 'MEV Extractor',
    shortLabel: 'COIN',
    description: '+20% coin bounty per kill per level.',
    ultimateName: 'Block Fee Monopoly',
    ultimateDescription: 'Double coin bounty on kills.',
    maxLevel: 5,
    baseCostFiat: 20,
    perLevelValue: 0.2,
    accentHex: '#f59e0b',
  },
};

export const STAT_MODIFIER_IDS: StatModifierId[] = Object.keys(
  STAT_MODIFIERS,
) as StatModifierId[];
