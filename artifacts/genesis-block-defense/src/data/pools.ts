import { getTierSlots } from './towers';
import type { AttackModifierId } from './modifiers';

/**
 * Pools: two rigs merged into one tower. Tier 1 = rig (3 banner slots),
 * tier 2 = pool (4 slots). Epics (tier 3) are not designed yet.
 */
export const MERGE_CONFIG = {
  /** Both rigs must be at least this level to merge. */
  minLevel: 4,
  /** Hash cost of merging two rigs into a pool. */
  poolHashCost: 220,
  /** Pool base damage multiplier over a rig. */
  poolDamageMult: 1.6,
  /** Pool base fire-rate multiplier over a rig. */
  poolSpeedMult: 1.15,
  /** Banner slots per tier (index = tier). */
  slotsByTier: [0, 3, 4, 5] as number[],
};

export const POOL_AURA_CONFIG = {
  /** Seconds between aura pulses. */
  pulseSec: 1,
  /** Pure pools: damage bonus to nearby towers of the same type. */
  pureDamageBonus: 0.15,
  /** Pure pools: fire-rate bonus to nearby towers of the same type. */
  pureSpeedBonus: 0.1,
  /** Latency: slow on creeps in range. */
  latencySlow: 0.25,
  /** Inferno: burn damage per pulse as a share of the pool's hit damage. */
  infernoDamageRatio: 0.3,
  /** Acid: armor removed per pulse from creeps in range. */
  acidArmorPerPulse: 0.6,
  /** Static: extra damage creeps in range take from all towers. */
  staticVulnerability: 0.15,
  /** Beacon: extra range (hex) for nearby towers. */
  beaconRangeBonus: 1,
};

export type PoolAuraId = 'pure' | 'latency' | 'inferno' | 'acid' | 'static' | 'beacon';

/** Rig short names used to build pool names. */
export const RIG_SHORT_NAME: Partial<Record<AttackModifierId, string>> = {
  chain: 'Arc',
  penetration: 'Drill',
  splash: 'Thermal',
  long_range: 'Relay',
  dot: 'Burn',
  armor_reduction: 'Shred',
};

const pairKey = (a: AttackModifierId, b: AttackModifierId): string => [a, b].sort().join('+');

/** Cross-type pool names (draft from the design doc). */
const CROSS_POOL_NAMES: Record<string, string> = {
  [pairKey('chain', 'penetration')]: 'Coil',
  [pairKey('chain', 'splash')]: 'Latency',
  [pairKey('chain', 'long_range')]: 'Mesh',
  [pairKey('chain', 'dot')]: 'Ignition',
  [pairKey('chain', 'armor_reduction')]: 'Static',
  [pairKey('penetration', 'splash')]: 'Lance',
  [pairKey('penetration', 'long_range')]: 'Beacon',
  [pairKey('penetration', 'dot')]: 'Tracer',
  [pairKey('penetration', 'armor_reduction')]: 'Sabot',
  [pairKey('splash', 'long_range')]: 'Mortar',
  [pairKey('splash', 'dot')]: 'Inferno',
  [pairKey('splash', 'armor_reduction')]: 'Shrapnel',
  [pairKey('long_range', 'dot')]: 'Nonce',
  [pairKey('long_range', 'armor_reduction')]: 'Audit',
  [pairKey('dot', 'armor_reduction')]: 'Acid',
};

const CROSS_POOL_AURAS: Record<string, PoolAuraId> = {
  [pairKey('chain', 'splash')]: 'latency',
  [pairKey('splash', 'dot')]: 'inferno',
  [pairKey('dot', 'armor_reduction')]: 'acid',
  [pairKey('chain', 'armor_reduction')]: 'static',
  [pairKey('penetration', 'long_range')]: 'beacon',
};

export const POOL_AURA_TEXT: Record<PoolAuraId, string> = {
  pure: 'Support aura: nearby towers of the same type get +15% damage and +10% fire rate',
  latency: 'Aura: slows creeps in range by 25%',
  inferno: 'Aura: burns creeps in range every second',
  acid: 'Aura: strips armor from creeps in range',
  static: 'Aura: creeps in range take +15% damage from all towers',
  beacon: 'Support aura: nearby towers get +1 range',
};

export function isPurePool(types: AttackModifierId[]): boolean {
  return types.length === 2 && types[0] === types[1];
}

export function getPoolName(types: AttackModifierId[]): string {
  if (types.length < 2) return '';
  if (isPurePool(types)) return `${RIG_SHORT_NAME[types[0]] ?? types[0]} Pool`;
  return `${CROSS_POOL_NAMES[pairKey(types[0], types[1])] ?? 'Hybrid'} Pool`;
}

export function getPoolAura(types: AttackModifierId[] | undefined): PoolAuraId | null {
  if (!types || types.length < 2) return null;
  if (isPurePool(types)) return 'pure';
  return CROSS_POOL_AURAS[pairKey(types[0], types[1])] ?? null;
}

/** Nonce pools (Relay + Burn) get stacking damage on repeated hits. */
export function poolHasNonce(types: AttackModifierId[] | undefined): boolean {
  return !!types && types.length === 2 && pairKey(types[0], types[1]) === pairKey('long_range', 'dot');
}

export function getSlotsForTier(tier: number | undefined): number {
  // Merging is retired; slots come from the rig tier.
  return getTierSlots(tier);
}
