import type { AttackModifierId } from './modifiers';

export type BannerRarity = 'common' | 'rare' | 'epic' | 'legendary';

export type RarityValueTable = Record<BannerRarity, number>;

export const DEFAULT_RARITY_MULTIPLIERS: RarityValueTable = {
  common: 1,
  rare: 2,
  epic: 3,
  legendary: 5,
};

export type GenericStatId =
  | 'damage'
  | 'attack_speed'
  | 'range'
  | 'crit'
  | 'accuracy'
  | 'corruption'
  | 'hash_efficiency'
  | 'hash_production';

export interface GenericStatDef {
  id: GenericStatId;
  name: string;
  shortLabel: string;
  description: string;
  accentHex: string;
  /** Base additive effect per 1.0 boost total */
  perBoostUnit: number;
  /** Second effect per boost unit (Crit: crit damage) */
  secondaryPerBoostUnit?: number;
  /** Optional override of the default 1/2/3/5 rarity table */
  rarityTable?: RarityValueTable;
  /** Hard ceiling for the computed stat (e.g. 1.0 = 100% crit/accuracy) */
  cap?: number;
  /** Whether diminishing returns can apply near the ceiling */
  diminishingReturns?: boolean;
  /** Fraction of remaining gap closed per boost unit when diminishing returns is active */
  diminishingRate?: number;
  unit: 'pct' | 'hex' | 'rate' | 'mult';
}

export const GENERIC_STATS: Record<GenericStatId, GenericStatDef> = {
  damage: {
    id: 'damage',
    name: 'Damage',
    shortLabel: 'DMG',
    description: '+12% base damage per boost unit.',
    accentHex: '#f87171',
    perBoostUnit: 0.12,
    unit: 'pct',
  },
  attack_speed: {
    id: 'attack_speed',
    name: 'Attack Speed',
    shortLabel: 'SPD',
    description: '+8% fire rate per boost unit (capped).',
    accentHex: '#38bdf8',
    perBoostUnit: 0.08,
    cap: 5.0, // max shots/sec
    diminishingReturns: true,
    diminishingRate: 0.16,
    unit: 'rate',
  },
  range: {
    id: 'range',
    name: 'Range',
    shortLabel: 'RNG',
    description: '+0.25 hex range per boost unit (capped).',
    accentHex: '#34d399',
    perBoostUnit: 0.25,
    cap: 8.0, // max hexes
    diminishingReturns: true,
    diminishingRate: 0.14,
    unit: 'hex',
  },
  crit: {
    id: 'crit',
    name: 'Crit',
    shortLabel: 'CRIT',
    description: '+5% crit chance and +15% crit damage per boost unit (chance max 100%).',
    accentHex: '#fbbf24',
    perBoostUnit: 0.05,
    secondaryPerBoostUnit: 0.15,
    cap: 1.0,
    diminishingReturns: false,
    unit: 'pct',
  },
  accuracy: {
    id: 'accuracy',
    name: 'Accuracy',
    shortLabel: 'ACC',
    description: '-10% enemy evasion per boost unit. At 100%, direct hits never miss.',
    accentHex: '#a78bfa',
    perBoostUnit: 0.1,
    cap: 1.0,
    diminishingReturns: false,
    unit: 'pct',
  },
  corruption: {
    id: 'corruption',
    name: 'Corruption',
    shortLabel: 'CORR',
    description: 'Ignores 10% of enemy armor per boost unit (max 100%).',
    accentHex: '#c084fc',
    perBoostUnit: 0.1,
    cap: 1.0,
    diminishingReturns: false,
    unit: 'pct',
  },
  hash_efficiency: {
    id: 'hash_efficiency',
    name: 'Hash Efficiency',
    shortLabel: 'HEFF',
    description: 'Tower stat that starts at 1. Each pick raises it by 10% of its current value per boost unit. The tower\'s skill hash cost is divided by it.',
    accentHex: '#2dd4bf',
    perBoostUnit: 0.1,
    diminishingReturns: false,
    unit: 'pct',
  },
  hash_production: {
    id: 'hash_production',
    name: 'Hash Production',
    shortLabel: 'HPRD',
    description: 'Tower stat that starts at 1. Each pick raises it by 10% of its current value per boost unit. The hash this tower mines is multiplied by it.',
    accentHex: '#f59e0b',
    perBoostUnit: 0.1,
    diminishingReturns: false,
    unit: 'pct',
  },
};

/** Generic stats retired as banners: stats 1-5 are now set per tower type and rig tier. */
export const RETIRED_GENERIC_STATS: GenericStatId[] = ['damage', 'attack_speed', 'range', 'crit', 'accuracy'];

/** Generic stats that can still be offered as banners. */
export const GENERIC_STAT_IDS: GenericStatId[] = (Object.keys(GENERIC_STATS) as GenericStatId[]).filter(
  (id) => !RETIRED_GENERIC_STATS.includes(id),
);

export type SkillEffectKey =
  // Chain Lightning
  | 'chain_bounces'
  | 'chain_decay_reduction'
  | 'chain_jump_range'
  | 'chain_fork_chance'
  | 'chain_static_charge'
  | 'chain_arc_damage'
  | 'chain_conductor_crit'
  | 'chain_overcharge'
  | 'chain_grounding'
  | 'chain_surge_speed'
  | 'chain_return_stroke'
  | 'chain_discharge'
  | 'chain_paralyse'
  // Drill (penetration)
  | 'pierce_count'
  | 'pierce_decay_reduction'
  | 'pierce_range_retain'
  | 'pierce_armor_ignore'
  | 'pierce_overrun'
  | 'pierce_line_damage'
  | 'pierce_shatter_crit'
  | 'pierce_overpen'
  | 'pierce_heavy_slug'
  | 'pierce_execute'
  | 'pierce_breach'
  | 'pierce_marksman'
  | 'pierce_velocity'
  // Thermal Splash
  | 'splash_radius'
  | 'splash_density'
  | 'splash_damage_ratio'
  | 'splash_afterburn'
  | 'splash_concussion_slow'
  | 'splash_cluster_bombs'
  | 'splash_focused_core'
  | 'splash_shrapnel_shred'
  | 'splash_shockwave'
  | 'splash_volatile_kills'
  | 'splash_heavy_shells'
  // Consensus Aura
  | 'aura_slow_power'
  | 'aura_tick_damage'
  | 'aura_pulse_echo'
  | 'aura_chill_duration'
  | 'aura_frostbite_amp'
  | 'aura_armor_sap'
  | 'aura_cryo_lock'
  | 'aura_wide_field'
  | 'aura_drain_bounty'
  | 'aura_harmonic_haste'
  // Hash Burn (DoT)
  | 'dot_burn_power'
  | 'dot_duration'
  | 'dot_spread_radius'
  | 'dot_armor_pierce'
  | 'dot_stack_cap'
  | 'dot_flash_fire'
  | 'dot_volatile_pop'
  | 'dot_searing_amp'
  | 'dot_ember_bounty'
  | 'dot_smolder_tick'
  // Armor Shred
  | 'shred_strip_amount'
  | 'shred_max_stacks'
  | 'shred_duration'
  | 'shred_vuln_amp'
  | 'shred_splash_fracture'
  | 'shred_cripple_slow'
  | 'shred_brittle_crit'
  | 'shred_sunder_dmg'
  | 'shred_corrosion'
  | 'shred_splinter'
  | 'shred_breach_bounty'
  | 'relay_far_shot'
  | 'relay_reach'
  | 'relay_mark'
  | 'relay_opening'
  | 'relay_tracer'
  | 'relay_jammer'
  | 'relay_cross_check'
  | 'relay_long_signal'
  | 'relay_spook'
  | 'relay_split_signal'
  | 'relay_cadence';

/** Skill hash cost (placeholder): hash per wave for each boost unit on a skill, before Hash Efficiency. */
export const SKILL_HASH_CONFIG = { costPerUnit: 25 };

/** The seven growth curves (n = boost units on the banner). */
export type GrowthCurve =
  /** Each unit multiplies the current value. No limit. */
  | { kind: 'snowball'; base: number; rate: number }
  /** Each pick adds the same amount, up to a limit. */
  | { kind: 'steady'; perUnit: number; limit: number }
  /** Strong first picks; every unit closes `rate` of the gap that is left to the limit. */
  | { kind: 'front_loaded'; base: number; limit: number; rate: number }
  /** Little per unit, then jumps to a set value at each step. */
  | { kind: 'milestone'; perUnit: number; steps: { at: number; value: number }[] }
  /** Weak alone. Each unit matched by a unit on the tower's other banners adds `perMatched`. */
  | { kind: 'linked'; perUnit: number; perMatched: number; limit: number }
  /** Grows fast, but `drawback` grows with it. Both stop at `maxUnits`. */
  | { kind: 'trade_off'; perUnit: number; /** Drawback from the first boost. */ drawbackBase?: number; drawbackPerUnit: number; drawbackLabel: string; /** Shown instead of a minus sign, for downsides that go up. */ drawbackSuffix?: string; maxUnits: number }
  /** Grows every wave the banner is held. */
  | { kind: 'veteran'; perUnit: number; perWave: number; limit: number };

export const CURVE_NAMES: Record<GrowthCurve['kind'], string> = {
  snowball: 'Snowball', steady: 'Steady', front_loaded: 'Front-loaded', milestone: 'Milestone',
  linked: 'Linked', trade_off: 'Trade-off', veteran: 'Veteran',
};

export interface TowerSkillDef {
  /** How this banner grows. Without one, the older per-unit rules below apply. */
  curve?: GrowthCurve;
  /** A second value that grows with the banner (Concussion: how long the slow lasts). */
  second?: { base: number; perUnit: number; limit: number; unit: string };
  id: SkillEffectKey;
  towerType: AttackModifierId;
  name: string;
  shortLabel: string;
  description: string;
  accentHex: string;
  tags: string[];
  /**
   * Compounding skill: the slot stores a value. Each pick multiplies it by 1 + units x perBoostUnit.
   * If the value starts at 0, the first pick sets it to 10% first, then multiplies it.
   */
  compound?: boolean;
  /** Fractional accumulation: whole steps apply each time total reaches an integer */
  fractional?: boolean;
  /** Effect value per 1.0 boost total */
  perBoostUnit: number;
  /** Optional 4-value rarity override */
  rarityTable?: RarityValueTable;
  /** Optional hard cap (e.g. 0% decay floor, 80% slow cap, 100% chance cap) */
  cap?: number;
  capDirection?: 'max' | 'min';
  /** Base value before boosts (used for decay-reduction floors like 25% -> 0%) */
  baseValue?: number;
  unitLabel: string;
}

export const TOWER_SKILLS: Record<SkillEffectKey, TowerSkillDef> = {
  // ==================== CHAIN LIGHTNING (10 skills) ====================
  // Arc is an easy tower, so every Arc banner stops growing (plateaus). All limits are placeholders.
  chain_bounces: {
    id: 'chain_bounces', towerType: 'chain', name: 'Bounces', shortLabel: 'BOUNCE',
    description: 'Front-loaded. Lightning hits more creeps: starts at 1.5 bounces and gets close to 4. A fraction is the chance of one more.',
    accentHex: '#38bdf8', tags: ['arc', 'multi'], perBoostUnit: 0.12,
    curve: { kind: 'front_loaded', base: 1.5, limit: 4, rate: 0.12 }, unitLabel: 'bounces',
  },
  chain_decay_reduction: {
    id: 'chain_decay_reduction', towerType: 'chain', name: 'Bounce Damage', shortLabel: 'BNC DMG',
    description: 'Front-loaded. Each bounce deals 75% of the hit before it, and gets close to 100%.',
    accentHex: '#0ea5e9', tags: ['arc', 'amp'], perBoostUnit: 0.1,
    curve: { kind: 'front_loaded', base: 0.75, limit: 1, rate: 0.1 }, unitLabel: '%',
  },
  chain_jump_range: {
    id: 'chain_jump_range', towerType: 'chain', name: 'Arc Reach', shortLabel: 'REACH',
    description: 'Steady. Lightning jumps 0.35 hex further per boost, up to 2.1.',
    accentHex: '#7dd3fc', tags: ['arc', 'range'], perBoostUnit: 0.35,
    curve: { kind: 'steady', perUnit: 0.35, limit: 2.1 }, unitLabel: 'hex',
  },
  chain_fork_chance: {
    id: 'chain_fork_chance', towerType: 'chain', name: 'Fork Chance', shortLabel: 'FORK',
    description: 'Milestone. 3% chance per boost for a bounce to split in two. Jumps to 60% at 6 boosts and 100% at 12.',
    accentHex: '#bae6fd', tags: ['arc', 'multi'], perBoostUnit: 0.03,
    curve: { kind: 'milestone', perUnit: 0.03, steps: [{ at: 6, value: 0.6 }, { at: 12, value: 1 }] }, unitLabel: '%',
  },
  chain_static_charge: {
    id: 'chain_static_charge', towerType: 'chain', name: 'Static Charge', shortLabel: 'CHARGE',
    description: 'Front-loaded. Lightning leaves a charge on every creep it hits, for 4 seconds. The next hit from another type of tower sets it off for extra damage, close to 150% of Arc\'s damage.',
    accentHex: '#60a5fa', tags: ['arc', 'support'], perBoostUnit: 0.15,
    curve: { kind: 'front_loaded', base: 0, limit: 1.5, rate: 0.15 }, unitLabel: '%',
  },
  chain_return_stroke: {
    id: 'chain_return_stroke', towerType: 'chain', name: 'Return Stroke', shortLabel: 'RETURN',
    description: 'Linked. With no new creep to jump to, lightning hits the first one again. 2% damage per boost, plus 10% for each boost matched by one on this tower\'s other banners (max 100%).',
    accentHex: '#facc15', tags: ['arc', 'single'], perBoostUnit: 0.02,
    curve: { kind: 'linked', perUnit: 0.02, perMatched: 0.1, limit: 1 }, unitLabel: '%',
  },
  chain_discharge: {
    id: 'chain_discharge', towerType: 'chain', name: 'Discharge', shortLabel: 'DISCH',
    description: 'Trade-off. Bounces deal 12% more per boost, but the first hit deals 6% less. Stops at 8 boosts.',
    accentHex: '#f43f5e', tags: ['arc', 'amp'], perBoostUnit: 0.12,
    curve: { kind: 'trade_off', perUnit: 0.12, drawbackPerUnit: 0.06, drawbackLabel: 'first hit', maxUnits: 8 }, unitLabel: '%',
  },
  chain_paralyse: {
    id: 'chain_paralyse', towerType: 'chain', name: 'Paralyse', shortLabel: 'STUN',
    description: 'Veteran. Each creep hit may stop for half a second: 1% per boost, plus 1% for every wave you hold this (max 20%). A creep cannot be stopped again for 2 seconds.',
    accentHex: '#a78bfa', tags: ['arc', 'control'], perBoostUnit: 0.01,
    curve: { kind: 'veteran', perUnit: 0.01, perWave: 0.01, limit: 0.2 }, unitLabel: '%',
  },
  chain_arc_damage: {
    id: 'chain_arc_damage',
    towerType: 'chain',
    name: 'High Voltage',
    shortLabel: 'VOLT',
    description: '+14% bonus damage on chained targets per boost.',
    accentHex: '#38bdf8',
    tags: ['amp', 'arc'],
    perBoostUnit: 0.14,
    unitLabel: '%',
  },
  chain_conductor_crit: {
    id: 'chain_conductor_crit',
    towerType: 'chain',
    name: 'Live Wire',
    shortLabel: 'WIRE',
    description: '+7% crit chance on bounced arcs per boost (max 100%).',
    accentHex: '#fbbf24',
    tags: ['amp', 'crit'],
    perBoostUnit: 0.07,
    cap: 1.0,
    capDirection: 'max',
    unitLabel: '% crit',
  },
  chain_overcharge: {
    id: 'chain_overcharge',
    towerType: 'chain',
    name: 'Overcharge',
    shortLabel: 'OVRCHG',
    description: '+22% primary hit damage per boost.',
    accentHex: '#f43f5e',
    tags: ['amp', 'single'],
    perBoostUnit: 0.22,
    unitLabel: '%',
  },
  chain_grounding: {
    id: 'chain_grounding',
    towerType: 'chain',
    name: 'Grounding',
    shortLabel: 'GROUND',
    description: 'Strips +1.5 flat armor on every chained target per boost.',
    accentHex: '#facc15',
    tags: ['control', 'shred'],
    perBoostUnit: 1.5,
    unitLabel: 'armor',
  },
  chain_surge_speed: {
    id: 'chain_surge_speed',
    towerType: 'chain',
    name: 'Capacitor Surge',
    shortLabel: 'SURGE',
    description: '+7% fire rate per boost when chaining through enemies.',
    accentHex: '#22d3ee',
    tags: ['multi', 'speed'],
    perBoostUnit: 0.07,
    cap: 1.5,
    capDirection: 'max',
    unitLabel: '% spd',
  },

  // ==================== DRILL (penetration) (10 skills) ====================
  // Drill is a harder tower: strong against armor and whales, weak against swarms. All numbers are placeholders.
  pierce_execute: {
    id: 'pierce_execute', towerType: 'penetration', name: 'Breakthrough', shortLabel: 'BREAK',
    description: 'Snowball. The more HP a creep has lost, the harder Drill hits it. Each boost multiplies the damage to an almost dead creep by 1.075. It has no limit.',
    accentHex: '#f87171', tags: ['amp', 'single'], perBoostUnit: 0.075,
    curve: { kind: 'snowball', base: 1, rate: 0.075 }, unitLabel: '%',
  },
  pierce_breach: {
    id: 'pierce_breach', towerType: 'penetration', name: 'Fault Line', shortLabel: 'FAULT',
    description: 'Linked. More damage to creeps with shredded armor (needs a Shred tower). 4% per boost, plus 12% for each boost matched by one on this tower\'s other banners (max 300%).',
    accentHex: '#facc15', tags: ['amp', 'shred'], perBoostUnit: 0.04,
    curve: { kind: 'linked', perUnit: 0.04, perMatched: 0.12, limit: 3 }, unitLabel: '%',
  },
  pierce_heavy_slug: {
    id: 'pierce_heavy_slug', towerType: 'penetration', name: 'Hammer Drill', shortLabel: 'HAMMER',
    description: 'Trade-off. Knocks the creep back 0.75 hex per boost. A creep can be knocked back once every 2 seconds, 3 times in total. Drill gets 2 fewer pierces and shoots 10% slower, plus 2% per boost. Stops at 8 boosts.',
    accentHex: '#f43f5e', tags: ['control', 'single'], perBoostUnit: 0.75,
    curve: { kind: 'trade_off', perUnit: 0.75, drawbackBase: 0.1, drawbackPerUnit: 0.02, drawbackLabel: 'attack speed', maxUnits: 8 }, unitLabel: 'hex',
  },
  pierce_marksman: {
    id: 'pierce_marksman', towerType: 'penetration', name: 'Deep Bore', shortLabel: 'BORE',
    description: 'Veteran. Each shot at the same creep hits harder than the last, for up to 10 shots. Bonus per shot: 2% per boost, plus 0.5% for every wave you hold this (max 20%).',
    accentHex: '#a78bfa', tags: ['amp', 'single'], perBoostUnit: 0.02,
    curve: { kind: 'veteran', perUnit: 0.02, perWave: 0.005, limit: 0.2 }, unitLabel: '% per shot',
  },
  pierce_count: {
    id: 'pierce_count', towerType: 'penetration', name: 'Long Bit', shortLabel: 'LONG BIT',
    description: 'Milestone. 10% chance per boost to pierce one more creep. Jumps to 2 more at 6 boosts and 4 more at 12.',
    accentHex: '#22d3ee', tags: ['line', 'multi'], perBoostUnit: 0.1,
    curve: { kind: 'milestone', perUnit: 0.1, steps: [{ at: 6, value: 2 }, { at: 12, value: 4 }] }, unitLabel: 'pierces',
  },
  pierce_decay_reduction: {
    id: 'pierce_decay_reduction', towerType: 'penetration', name: 'Diamond Tip', shortLabel: 'DIAMOND',
    description: 'Front-loaded. Each pierce deals 50% of the hit before it, and gets close to 100%.',
    accentHex: '#06b6d4', tags: ['line', 'amp'], perBoostUnit: 0.12,
    curve: { kind: 'front_loaded', base: 0.5, limit: 1, rate: 0.12 }, unitLabel: '%',
  },
  pierce_overpen: {
    id: 'pierce_overpen', towerType: 'penetration', name: 'Spin-Up', shortLabel: 'SPIN-UP',
    description: 'Steady. Every creep pierced makes Drill shoot 1.5% faster per boost for 3 seconds, up to 12%. Stacks 5 times.',
    accentHex: '#0ea5e9', tags: ['multi', 'speed'], perBoostUnit: 0.015,
    curve: { kind: 'steady', perUnit: 0.015, limit: 0.12 }, unitLabel: '% per creep',
  },
  pierce_overrun: {
    id: 'pierce_overrun', towerType: 'penetration', name: 'Overrun', shortLabel: 'OVERRUN',
    description: 'Front-loaded. Damage left over from a kill hits the next creep in line, even past the last pierce. Carries close to 100% of it.',
    accentHex: '#38bdf8', tags: ['multi', 'line'], perBoostUnit: 0.15,
    curve: { kind: 'front_loaded', base: 0, limit: 1, rate: 0.15 }, unitLabel: '%',
  },
  pierce_range_retain: {
    id: 'pierce_range_retain',
    towerType: 'penetration',
    name: 'Drill Extension',
    shortLabel: 'EXTEND',
    description: '+8% pierce range retention per boost (max 95%).',
    accentHex: '#67e8f9',
    tags: ['line', 'range'],
    perBoostUnit: 0.08,
    cap: 0.95,
    capDirection: 'max',
    unitLabel: '%',
  },
  pierce_armor_ignore: {
    id: 'pierce_armor_ignore',
    towerType: 'penetration',
    name: 'Sabot Tip',
    shortLabel: 'SABOT',
    description: 'Ignores +12% of enemy armor per boost (max 100%).',
    accentHex: '#facc15',
    tags: ['amp', 'shred'],
    perBoostUnit: 0.12,
    cap: 1.0,
    capDirection: 'max',
    unitLabel: '%',
  },
  pierce_line_damage: {
    id: 'pierce_line_damage',
    towerType: 'penetration',
    name: 'Kinetic Drill',
    shortLabel: 'KINETIC',
    description: '+15% damage per boost to all targets along the rail beam.',
    accentHex: '#22d3ee',
    tags: ['amp', 'line'],
    perBoostUnit: 0.15,
    unitLabel: '%',
  },
  pierce_shatter_crit: {
    id: 'pierce_shatter_crit',
    towerType: 'penetration',
    name: 'Hypervelocity Crit',
    shortLabel: 'H-CRIT',
    description: '+25% crit damage on rail shots per boost.',
    accentHex: '#fbbf24',
    tags: ['amp', 'crit'],
    perBoostUnit: 0.25,
    unitLabel: '%',
  },
  pierce_velocity: {
    id: 'pierce_velocity',
    towerType: 'penetration',
    name: 'Coil Accelerator',
    shortLabel: 'COIL',
    description: '+0.3 hex bonus range per boost.',
    accentHex: '#34d399',
    tags: ['range', 'line'],
    perBoostUnit: 0.3,
    cap: 4.0,
    capDirection: 'max',
    unitLabel: 'hex',
  },

  // ==================== THERMAL SPLASH (10 skills) ====================
  // Thermal is a harder tower: a slow start, then Payload (Snowball) never plateaus. All numbers are placeholders.
  splash_damage_ratio: {
    id: 'splash_damage_ratio', towerType: 'splash', name: 'Payload', shortLabel: 'PAYLOAD',
    description: 'Snowball. Each boost multiplies blast damage by 1.1. It has no limit.',
    accentHex: '#ea580c', tags: ['aoe', 'amp'], perBoostUnit: 0.1,
    curve: { kind: 'snowball', base: 1, rate: 0.1 }, unitLabel: '% blast',
  },
  splash_radius: {
    id: 'splash_radius', towerType: 'splash', name: 'Blast Radius', shortLabel: 'RADIUS',
    description: 'Steady. Blasts reach 0.08 hex further per boost, up to 1.',
    accentHex: '#f97316', tags: ['aoe', 'range'], perBoostUnit: 0.08,
    curve: { kind: 'steady', perUnit: 0.08, limit: 1 }, unitLabel: 'hex',
  },
  splash_cluster_bombs: {
    id: 'splash_cluster_bombs', towerType: 'splash', name: 'Cluster Shells', shortLabel: 'CLUSTER',
    description: 'Milestone. 5% chance per boost of an extra small blast. Jumps to 1 every shot at 6 boosts and 3 at 12.',
    accentHex: '#f59e0b', tags: ['aoe', 'multi'], perBoostUnit: 0.05,
    curve: { kind: 'milestone', perUnit: 0.05, steps: [{ at: 6, value: 1 }, { at: 12, value: 3 }] }, unitLabel: 'blasts',
  },
  splash_concussion_slow: {
    id: 'splash_concussion_slow', towerType: 'splash', name: 'Concussion', shortLabel: 'CONCUSS',
    description: 'Front-loaded. Slows every creep hit, close to 50%. The slow lasts 1 second, plus 0.2 per boost, up to 3.',
    accentHex: '#60a5fa', tags: ['aoe', 'control'], perBoostUnit: 0.2, second: { base: 1, perUnit: 0.2, limit: 3, unit: 's' },
    curve: { kind: 'front_loaded', base: 0, limit: 0.5, rate: 0.2 }, unitLabel: '% slow',
  },
  splash_shockwave: {
    id: 'splash_shockwave', towerType: 'splash', name: 'Shockwave', shortLabel: 'WAVE',
    description: 'Linked. More blast damage to slowed creeps (any tower can slow them). 2% per boost, plus 8% for each boost matched by one on this tower\'s other banners (max 200%).',
    accentHex: '#818cf8', tags: ['control', 'amp'], perBoostUnit: 0.02,
    curve: { kind: 'linked', perUnit: 0.02, perMatched: 0.08, limit: 2 }, unitLabel: '%',
  },
  splash_heavy_shells: {
    id: 'splash_heavy_shells', towerType: 'splash', name: 'Heavy Shells', shortLabel: 'HEAVY',
    description: 'Trade-off. Blasts deal 20% more per boost, but the creep hit directly takes 5% less. Stops at 10 boosts.',
    accentHex: '#f43f5e', tags: ['aoe', 'amp'], perBoostUnit: 0.2,
    curve: { kind: 'trade_off', perUnit: 0.2, drawbackPerUnit: 0.05, drawbackLabel: 'direct hit', maxUnits: 10 }, unitLabel: '%',
  },
  splash_afterburn: {
    id: 'splash_afterburn', towerType: 'splash', name: 'Thermite', shortLabel: 'BURN',
    description: 'Veteran. Every creep hit burns for 3 seconds: 2% of the hit per second for each boost, plus 0.5% for every wave you hold this (max 40%).',
    accentHex: '#10b981', tags: ['aoe', 'dot'], perBoostUnit: 0.02,
    curve: { kind: 'veteran', perUnit: 0.02, perWave: 0.005, limit: 0.4 }, unitLabel: '%/s',
  },
  splash_volatile_kills: {
    id: 'splash_volatile_kills', towerType: 'splash', name: 'Chain Detonation', shortLabel: 'DETONATE',
    description: 'Front-loaded. Creeps killed by a shot explode for a share of its blast damage, which gets close to 150%.',
    accentHex: '#f97316', tags: ['aoe', 'multi'], perBoostUnit: 0.1,
    curve: { kind: 'front_loaded', base: 0, limit: 1.5, rate: 0.1 }, unitLabel: '%',
  },
  splash_density: {
    id: 'splash_density',
    towerType: 'splash',
    name: 'Decay',
    shortLabel: 'DECAY',
    description: 'Reduces edge falloff decay toward 0% floor (full blast damage everywhere).',
    accentHex: '#fb923c',
    tags: ['aoe', 'amp'],
    perBoostUnit: 0.08,
    baseValue: 0.5,
    cap: 0,
    capDirection: 'min',
    unitLabel: '% decay',
  },
  splash_focused_core: {
    id: 'splash_focused_core',
    towerType: 'splash',
    name: 'Focused Core',
    shortLabel: 'CORE',
    description: '+26% direct hit damage per boost.',
    accentHex: '#ef4444',
    tags: ['single', 'amp'],
    perBoostUnit: 0.26,
    unitLabel: '%',
  },
  splash_shrapnel_shred: {
    id: 'splash_shrapnel_shred',
    towerType: 'splash',
    name: 'Shrapnel',
    shortLabel: 'SHRAP',
    description: 'Explosion strips +1.5 flat armor per boost.',
    accentHex: '#facc15',
    tags: ['aoe', 'shred'],
    perBoostUnit: 1.5,
    unitLabel: 'armor',
  },

  // ==================== CONSENSUS AURA (10 skills) ====================
  aura_slow_power: {
    id: 'aura_slow_power',
    towerType: 'aura',
    name: 'Gravity Well',
    shortLabel: 'SLOW',
    description: '+6% aura slow strength per boost (global cap 80%).',
    accentHex: '#818cf8',
    tags: ['control', 'aoe'],
    perBoostUnit: 0.06,
    cap: 0.8,
    capDirection: 'max',
    unitLabel: '% slow',
  },
  aura_tick_damage: {
    id: 'aura_tick_damage',
    towerType: 'aura',
    name: 'Resonance',
    shortLabel: 'PULSE',
    description: '+12% aura pulse tick damage ratio per boost.',
    accentHex: '#a78bfa',
    tags: ['amp', 'aoe'],
    perBoostUnit: 0.12,
    unitLabel: '%',
  },
  aura_pulse_echo: {
    id: 'aura_pulse_echo',
    towerType: 'aura',
    name: 'Echo Pulses',
    shortLabel: 'ECHO',
    description: 'Adds extra pulse echoes per cycle (fractional progress builds whole echoes).',
    accentHex: '#6366f1',
    tags: ['multi', 'aoe'],
    fractional: true,
    perBoostUnit: 0.3,
    unitLabel: 'echoes',
  },
  aura_chill_duration: {
    id: 'aura_chill_duration',
    towerType: 'aura',
    name: 'Lingering Chill',
    shortLabel: 'CHILL',
    description: '+0.4s slow duration after leaving aura per boost.',
    accentHex: '#38bdf8',
    tags: ['control', 'duration'],
    perBoostUnit: 0.4,
    unitLabel: 'sec',
  },
  aura_frostbite_amp: {
    id: 'aura_frostbite_amp',
    towerType: 'aura',
    name: 'Frostbite',
    shortLabel: 'FROST',
    description: '+15% pulse damage per boost to slowed enemies.',
    accentHex: '#60a5fa',
    tags: ['control', 'amp'],
    perBoostUnit: 0.15,
    unitLabel: '%',
  },
  aura_armor_sap: {
    id: 'aura_armor_sap',
    towerType: 'aura',
    name: 'Consensus Sap',
    shortLabel: 'SAP',
    description: 'Pulses strip +1.5 flat armor per boost.',
    accentHex: '#facc15',
    tags: ['control', 'shred'],
    perBoostUnit: 1.5,
    unitLabel: 'armor',
  },
  aura_cryo_lock: {
    id: 'aura_cryo_lock',
    towerType: 'aura',
    name: 'Cryo Lock',
    shortLabel: 'LOCK',
    description: 'Periodically triggers an 80% freeze pulse; +10% frequency per boost.',
    accentHex: '#22d3ee',
    tags: ['control', 'single'],
    perBoostUnit: 0.1,
    unitLabel: '% freq',
  },
  aura_wide_field: {
    id: 'aura_wide_field',
    towerType: 'aura',
    name: 'Wide Field',
    shortLabel: 'FIELD',
    description: '+0.4 hex aura radius per boost.',
    accentHex: '#34d399',
    tags: ['range', 'aoe'],
    perBoostUnit: 0.4,
    cap: 4.0,
    capDirection: 'max',
    unitLabel: 'hex',
  },
  aura_drain_bounty: {
    id: 'aura_drain_bounty',
    towerType: 'aura',
    name: 'Stake Tax',
    shortLabel: 'TAX',
    description: '+18% coin bounty per boost on kills inside the aura.',
    accentHex: '#f59e0b',
    tags: ['econ', 'aoe'],
    perBoostUnit: 0.18,
    unitLabel: '%',
  },
  aura_harmonic_haste: {
    id: 'aura_harmonic_haste',
    towerType: 'aura',
    name: 'Harmonic Tempo',
    shortLabel: 'TEMPO',
    description: '+9% pulse frequency per boost.',
    accentHex: '#c084fc',
    tags: ['speed', 'aoe'],
    perBoostUnit: 0.09,
    unitLabel: '%',
  },

  // ==================== HASH BURN / DOT ====================
  // Burn is strong against spread-out creeps with lots of HP and weak against fast rushes. All numbers are placeholders.
  dot_burn_power: {
    id: 'dot_burn_power', towerType: 'dot', name: 'Burn Intensity', shortLabel: 'BURN+',
    description: 'Snowball. Each boost multiplies burn damage by 1.06. It has no limit.',
    accentHex: '#10b981', tags: ['dot', 'amp'], perBoostUnit: 0.06,
    curve: { kind: 'snowball', base: 1, rate: 0.06 }, unitLabel: '%',
  },
  dot_duration: {
    id: 'dot_duration', towerType: 'dot', name: 'Fuel Reserves', shortLabel: 'FUEL',
    description: 'Steady. Burn lasts 0.25 seconds longer per boost (max +3).',
    accentHex: '#34d399', tags: ['dot', 'duration'], perBoostUnit: 0.25,
    curve: { kind: 'steady', perUnit: 0.25, limit: 3 }, unitLabel: 'sec',
  },
  dot_spread_radius: {
    id: 'dot_spread_radius', towerType: 'dot', name: 'Contagion', shortLabel: 'SPREAD',
    description: 'Steady. When a burning creep dies, its burn jumps to creeps within 1.6 hex, plus 0.2 per boost (max +2), and stacks with the burn they already have. A creep can catch 5 burns (more with Extra Burn Stacks), and never the same one twice.',
    accentHex: '#2dd4bf', tags: ['dot', 'aoe'], perBoostUnit: 0.2,
    curve: { kind: 'steady', perUnit: 0.2, limit: 2 }, unitLabel: 'hex',
  },
  dot_armor_pierce: {
    id: 'dot_armor_pierce', towerType: 'dot', name: 'Acidic Hash', shortLabel: 'ACID',
    description: 'Front-loaded. Creeps lose armor while they burn, close to 20. This helps every tower.',
    accentHex: '#facc15', tags: ['dot', 'shred'], perBoostUnit: 0.12,
    curve: { kind: 'front_loaded', base: 0, limit: 20, rate: 0.12 }, unitLabel: 'armor',
  },
  dot_stack_cap: {
    id: 'dot_stack_cap', towerType: 'dot', name: 'Extra Burn Stacks', shortLabel: 'STACKS',
    description: 'Milestone. Each boost gives a hit a 10% chance to put a 2nd burn on the same creep. At 6 boosts the 2nd burn is certain, and at 12 a 3rd is too. A creep can also catch 1 more Contagion burn per boost (max +10).',
    accentHex: '#059669', tags: ['dot', 'multi'], perBoostUnit: 0.1,
    curve: { kind: 'milestone', perUnit: 0.1, steps: [{ at: 6, value: 1 }, { at: 12, value: 2 }] }, unitLabel: 'burns',
  },
  dot_volatile_pop: {
    id: 'dot_volatile_pop', towerType: 'dot', name: 'Flashpoint', shortLabel: 'FLASH',
    description: 'Linked. Hits on a creep that is already burning deal more damage. 4% per boost, plus 5% for each boost matched by one on this tower\'s other banners (max 80%).',
    accentHex: '#f97316', tags: ['dot', 'single'], perBoostUnit: 0.04,
    curve: { kind: 'linked', perUnit: 0.04, perMatched: 0.05, limit: 0.8 }, unitLabel: '%',
  },
  dot_smolder_tick: {
    id: 'dot_smolder_tick', towerType: 'dot', name: 'Smolder', shortLabel: 'SMOLD',
    description: 'Veteran. Burn gets stronger for every second it burns, for up to 6 seconds: 2% per boost, plus 1% for every wave you hold this (max 25% per second).',
    accentHex: '#a78bfa', tags: ['dot', 'duration'], perBoostUnit: 0.02,
    curve: { kind: 'veteran', perUnit: 0.02, perWave: 0.01, limit: 0.25 }, unitLabel: '% per sec',
  },
  dot_flash_fire: {
    id: 'dot_flash_fire', towerType: 'dot', name: 'Flash Fire', shortLabel: 'FLARE',
    description: 'Trade-off. Burn deals 15% more damage per boost, but ends 6% sooner. Stops at 10 boosts.',
    accentHex: '#f43f5e', tags: ['dot', 'amp'], perBoostUnit: 0.15,
    curve: { kind: 'trade_off', perUnit: 0.15, drawbackPerUnit: 0.06, drawbackLabel: 'burn time', maxUnits: 10 }, unitLabel: '%',
  },
  dot_searing_amp: {
    id: 'dot_searing_amp',
    towerType: 'dot',
    name: 'Searing Heat',
    shortLabel: 'SEAR',
    description: '+14% direct hit damage per boost.',
    accentHex: '#f87171',
    tags: ['amp', 'single'],
    perBoostUnit: 0.14,
    unitLabel: '%',
  },
  dot_ember_bounty: {
    id: 'dot_ember_bounty',
    towerType: 'dot',
    name: 'Ash Harvest',
    shortLabel: 'ASH',
    description: '+18% coin bounty per boost on kills.',
    accentHex: '#f59e0b',
    tags: ['econ', 'dot'],
    perBoostUnit: 0.18,
    unitLabel: '%',
  },

  // ==================== SHRED ====================
  shred_strip_amount: {
    id: 'shred_strip_amount', towerType: 'armor_reduction', name: 'Deep Shred', shortLabel: 'SHRED+',
    description: 'Snowball. Each hit strips more armor. It starts at 5 armor, and each boost multiplies it by 1.1. It has no limit.',
    accentHex: '#facc15', tags: ['shred', 'amp'], perBoostUnit: 0.1,
    curve: { kind: 'snowball', base: 5, rate: 0.1 }, unitLabel: 'armor per hit',
  },
  shred_max_stacks: {
    id: 'shred_max_stacks', towerType: 'armor_reduction', name: 'Max Stacks', shortLabel: 'STACKS',
    description: 'Milestone. Shred can stack more than 5 times: half a stack more per boost (whole numbers count), 4 more at 6 boosts and 8 more at 12.',
    accentHex: '#eab308', tags: ['shred', 'multi'], perBoostUnit: 0.5,
    curve: { kind: 'milestone', perUnit: 0.5, steps: [{ at: 6, value: 4 }, { at: 12, value: 8 }] }, unitLabel: 'stacks',
  },
  shred_vuln_amp: {
    id: 'shred_vuln_amp', towerType: 'armor_reduction', name: 'Exposed Core', shortLabel: 'EXPOSED',
    description: 'Linked. A creep at full shred stacks takes more damage from every tower. 2% per boost, plus 5% for each boost matched by one on this tower\'s other banners (max 60%).',
    accentHex: '#f87171', tags: ['shred', 'amp'], perBoostUnit: 0.02,
    curve: { kind: 'linked', perUnit: 0.02, perMatched: 0.05, limit: 0.6 }, unitLabel: '%',
  },
  shred_splash_fracture: {
    id: 'shred_splash_fracture', towerType: 'armor_reduction', name: 'Fracture Spray', shortLabel: 'SPRAY',
    description: 'Steady. Each hit also puts 1 shred stack on every creep near the target. It reaches 0.2 hex further per boost (max 1.6).',
    accentHex: '#fb923c', tags: ['shred', 'aoe'], perBoostUnit: 0.2,
    curve: { kind: 'steady', perUnit: 0.2, limit: 1.6 }, unitLabel: 'hex',
  },
  shred_duration: {
    id: 'shred_duration', towerType: 'armor_reduction', name: 'Fracture Hold', shortLabel: 'HOLD',
    description: 'Front-loaded. Shred lasts longer: starts at 4 seconds and gets close to 10.',
    accentHex: '#fde047', tags: ['shred', 'duration'], perBoostUnit: 0.15,
    curve: { kind: 'front_loaded', base: 4, limit: 10, rate: 0.15 }, unitLabel: 'sec',
  },
  shred_cripple_slow: {
    id: 'shred_cripple_slow', towerType: 'armor_reduction', name: 'Cripple', shortLabel: 'CRIPPLE',
    description: 'Veteran. Each shred stack slows the creep by 1% per boost, plus 0.25% for every wave you hold this (max 8% per stack). The slow stops at 60%.',
    accentHex: '#60a5fa', tags: ['shred', 'control'], perBoostUnit: 0.01,
    curve: { kind: 'veteran', perUnit: 0.01, perWave: 0.0025, limit: 0.08 }, unitLabel: '% per stack',
  },
  shred_corrosion: {
    id: 'shred_corrosion', towerType: 'armor_reduction', name: 'Corrosion', shortLabel: 'CORRODE',
    description: 'Trade-off. Each hit also removes 0.5 armor per boost for good, but shred ends 8% sooner per boost. Stops at 8 boosts.',
    accentHex: '#10b981', tags: ['shred', 'permanent'], perBoostUnit: 0.5,
    curve: { kind: 'trade_off', perUnit: 0.5, drawbackPerUnit: 0.08, drawbackLabel: 'shred time', maxUnits: 8 }, unitLabel: 'armor',
  },
  shred_splinter: {
    id: 'shred_splinter', towerType: 'armor_reduction', name: 'Splinter', shortLabel: 'SPLINTER',
    description: 'Front-loaded. Shred hits creeps with no armor left much harder, close to +150%.',
    accentHex: '#ef4444', tags: ['single', 'amp'], perBoostUnit: 0.12,
    curve: { kind: 'front_loaded', base: 0, limit: 1.5, rate: 0.12 }, unitLabel: '%',
  },
  shred_sunder_dmg: {
    id: 'shred_sunder_dmg',
    towerType: 'armor_reduction',
    name: 'Sunder',
    shortLabel: 'SUNDER',
    description: '+24% direct hit damage per boost.',
    accentHex: '#ef4444',
    tags: ['single', 'amp'],
    perBoostUnit: 0.24,
    unitLabel: '%',
  },
  shred_brittle_crit: {
    id: 'shred_brittle_crit',
    towerType: 'armor_reduction',
    name: 'Brittle Plate',
    shortLabel: 'BRIT',
    description: '+8% crit chance against shredded targets per boost (max 100%).',
    accentHex: '#fbbf24',
    tags: ['shred', 'crit'],
    perBoostUnit: 0.08,
    cap: 1.0,
    capDirection: 'max',
    unitLabel: '% crit',
  },
  shred_breach_bounty: {
    id: 'shred_breach_bounty',
    towerType: 'armor_reduction',
    name: 'Salvage Rights',
    shortLabel: 'SALV',
    description: '+18% coin bounty per boost on kills.',
    accentHex: '#f59e0b',
    tags: ['econ', 'shred'],
    perBoostUnit: 0.18,
    unitLabel: '%',
  },

  // ==================== RELAY ====================
  relay_far_shot: {
    id: 'relay_far_shot',
    towerType: 'long_range',
    name: 'Far Shot',
    shortLabel: 'FAR',
    description: '+4% damage per hex between the tower and its target, per boost.',
    accentHex: '#94a3b8',
    tags: ['relay', 'amp'],
    perBoostUnit: 0.04,
    unitLabel: '% per hex',
  },
  relay_reach: {
    id: 'relay_reach',
    towerType: 'long_range',
    name: 'Reach',
    shortLabel: 'REACH',
    description: '+0.3 range per boost.',
    accentHex: '#cbd5e1',
    tags: ['relay', 'range'],
    perBoostUnit: 0.3,
    cap: 3,
    unitLabel: 'hex',
  },
  relay_mark: {
    id: 'relay_mark', towerType: 'long_range', name: 'Target Mark', shortLabel: 'MARK',
    description: 'Front-loaded. Marked creeps take more damage from every tower. The first boosts are strong, and it gets close to 40%.',
    accentHex: '#e2e8f0', tags: ['relay', 'support'], perBoostUnit: 0.1,
    curve: { kind: 'front_loaded', base: 0, limit: 0.4, rate: 0.1 }, unitLabel: '%',
  },
  relay_opening: {
    id: 'relay_opening', towerType: 'long_range', name: 'Opening Shot', shortLabel: 'OPENING',
    description: 'Snowball. The first aimed hit of this tower on each creep deals more damage. Each boost multiplies it by 1.08. It has no limit. Split Signal shots do not count.',
    accentHex: '#f59e0b', tags: ['relay', 'amp'], perBoostUnit: 0.08,
    curve: { kind: 'snowball', base: 1, rate: 0.08 }, unitLabel: '%',
  },
  relay_tracer: {
    id: 'relay_tracer', towerType: 'long_range', name: 'Tracer', shortLabel: 'TRACER',
    description: 'Veteran. Marked creeps dodge less, for every tower: 4 points per boost, plus 1 for every wave you hold this (max 60).',
    accentHex: '#a78bfa', tags: ['relay', 'support'], perBoostUnit: 0.04,
    curve: { kind: 'veteran', perUnit: 0.04, perWave: 0.01, limit: 0.6 }, unitLabel: '%',
  },
  relay_jammer: {
    id: 'relay_jammer', towerType: 'long_range', name: 'Jammer', shortLabel: 'JAMMER',
    description: 'Steady. A hit switches off the creep\'s special power for 0.2 seconds per boost: no teleporting, splitting, healing, copying, stealing or slowing towers. It stops at 1.2 seconds, and at 75% of the time between two shots. The creep is then immune for 3 seconds. The 51% Attacker is always immune.',
    accentHex: '#f87171', tags: ['relay', 'control'], perBoostUnit: 0.2,
    curve: { kind: 'steady', perUnit: 0.2, limit: 1.2 }, unitLabel: 'sec',
  },
  relay_cross_check: {
    id: 'relay_cross_check', towerType: 'long_range', name: 'Cross-Check', shortLabel: 'CROSS',
    description: 'Linked. This tower hits harder for each different effect on the creep: slowed, shredded or burning. 3% per boost, plus 7% for each boost matched by one on this tower\'s other banners (max 100% per effect).',
    accentHex: '#34d399', tags: ['relay', 'amp'], perBoostUnit: 0.03,
    curve: { kind: 'linked', perUnit: 0.03, perMatched: 0.07, limit: 1 }, unitLabel: '% per effect',
  },
  relay_long_signal: {
    id: 'relay_long_signal', towerType: 'long_range', name: 'Long Signal', shortLabel: 'SIGNAL',
    description: 'Front-loaded. The mark lasts longer: starts at 2 seconds and gets close to 8.',
    accentHex: '#67e8f9', tags: ['relay', 'duration'], perBoostUnit: 0.12,
    curve: { kind: 'front_loaded', base: 2, limit: 8, rate: 0.12 }, unitLabel: 'sec',
  },
  relay_spook: {
    id: 'relay_spook', towerType: 'long_range', name: 'Spook', shortLabel: 'SPOOK',
    description: 'Trade-off. Marked creeps take 8% more damage from every tower per boost, but walk 4% faster per boost. Stops at 8 boosts.',
    accentHex: '#fb7185', tags: ['relay', 'support'], perBoostUnit: 0.08,
    curve: { kind: 'trade_off', perUnit: 0.08, drawbackPerUnit: 0.04, drawbackLabel: 'creeps walk', drawbackSuffix: 'faster', maxUnits: 8 }, unitLabel: '%',
  },
  relay_split_signal: {
    id: 'relay_split_signal', towerType: 'long_range', name: 'Split Signal', shortLabel: 'SPLIT',
    description: 'Milestone. This tower also shoots other creeps in range, for 30% damage each. 10% chance of one more per boost. Jumps to 2 more at 6 boosts and 4 more at 12.',
    accentHex: '#22d3ee', tags: ['relay', 'multi'], perBoostUnit: 0.1,
    curve: { kind: 'milestone', perUnit: 0.1, steps: [{ at: 6, value: 2 }, { at: 12, value: 4 }] }, unitLabel: 'creeps',
  },
  relay_cadence: {
    id: 'relay_cadence',
    towerType: 'long_range',
    name: 'Cadence',
    shortLabel: 'CAD',
    description: '+12% fire rate per boost.',
    accentHex: '#64748b',
    tags: ['relay', 'speed'],
    perBoostUnit: 0.12,
    unitLabel: '%',
  },
};

/** The one short line shown on a banner card. The full rule (`description`) shows on hover. */
export const CARD_TEXT: Partial<Record<SkillEffectKey | GenericStatId, string>> = {
  corruption: 'Ignores armor.',
  hash_efficiency: 'Skills cost less hash.',
  hash_production: 'This tower mines more hash.',
  // Arc
  chain_bounces: 'Hits more creeps.',
  chain_decay_reduction: 'Bounces keep more damage.',
  chain_jump_range: 'Lightning jumps further.',
  chain_fork_chance: 'Bounces can split. Jumps at 6 and 12.',
  chain_static_charge: 'Charges creeps. Another tower type sets it off.',
  chain_return_stroke: 'Hits a lone creep again.',
  chain_discharge: 'Stronger bounces, weaker first hit.',
  chain_paralyse: 'Can stun. Grows each wave.',
  // Drill
  pierce_execute: 'Hurts wounded creeps more. No limit.',
  pierce_breach: 'Hurts shredded creeps more.',
  pierce_heavy_slug: 'Knocks creeps back. −2 pierces.',
  pierce_marksman: 'Each shot at the same creep hits harder. Grows each wave.',
  pierce_count: 'Hits more creeps in a line. Jumps at 6 and 12.',
  pierce_decay_reduction: 'Pierces keep more damage.',
  pierce_overpen: 'Shoots faster for every creep pierced.',
  pierce_overrun: 'Leftover kill damage hits the next creep.',
  // Thermal
  splash_damage_ratio: 'Stronger blasts. No limit.',
  splash_radius: 'Bigger blasts.',
  splash_cluster_bombs: 'Extra small blasts. Jumps at 6 and 12.',
  splash_concussion_slow: 'Slows creeps, more and for longer.',
  splash_shockwave: 'Blasts hurt slowed creeps more.',
  splash_heavy_shells: 'Stronger blasts, weaker direct hit.',
  splash_afterburn: 'Burns creeps. Grows each wave.',
  splash_volatile_kills: 'Killed creeps explode.',
  // Aura
  aura_slow_power: 'Stronger slow.',
  aura_tick_damage: 'Stronger pulses.',
  aura_pulse_echo: 'One more pulse at each whole number.',
  aura_chill_duration: 'Slow lasts longer.',
  aura_frostbite_amp: 'Pulses hurt slowed creeps more.',
  aura_armor_sap: 'Pulses strip armor.',
  aura_cryo_lock: 'Freezes creeps more often.',
  aura_wide_field: 'Bigger aura.',
  aura_drain_bounty: 'Kills in the aura pay more coin.',
  aura_harmonic_haste: 'Faster pulses.',
  // Burn
  dot_burn_power: 'Stronger burn.',
  dot_duration: 'Burn lasts longer.',
  dot_spread_radius: 'Burn jumps when a creep dies, and stacks.',
  dot_armor_pierce: 'Burning creeps lose armor.',
  dot_stack_cap: 'Raises max burns per creep. Jumps at 6 and 12.',
  dot_flash_fire: 'Much stronger burn that ends sooner.',
  dot_volatile_pop: 'Hits burning creeps harder. Needs other banners.',
  dot_smolder_tick: 'Burn grows while it burns. Grows each wave.',
  // Shred
  shred_strip_amount: 'Strips more armor.',
  shred_max_stacks: 'Shred stacks higher. Whole stacks count.',
  shred_duration: 'Shred lasts longer.',
  shred_vuln_amp: 'Every tower hurts fully shredded creeps more.',
  shred_splash_fracture: 'Shred spreads to nearby creeps.',
  shred_cripple_slow: 'Each shred stack slows the creep.',
  shred_corrosion: 'Each hit removes armor for good.',
  shred_splinter: 'Hits creeps without armor harder.',
  // Relay
  relay_mark: 'Every tower hurts marked creeps more.',
  relay_opening: 'First hit on each creep is stronger.',
  relay_tracer: 'Marked creeps dodge less.',
  relay_jammer: 'Switches off creep powers for a moment.',
  relay_cross_check: 'Hits slowed, shredded or burning creeps harder.',
  relay_long_signal: 'The mark lasts longer.',
  relay_spook: 'Every tower hurts marked creeps more.',
  relay_split_signal: 'Shoots more creeps for 30% damage.',
};

/**
 * Retired skills: plain stat boosts (damage %, fire rate, range, crit, armor ignore,
 * bounty). Stats now come from the rig tier, so these are never offered and have no effect.
 */
export const RETIRED_SKILLS: ReadonlySet<SkillEffectKey> = new Set<SkillEffectKey>([
  'chain_arc_damage', 'chain_conductor_crit', 'chain_overcharge', 'chain_surge_speed', 'chain_grounding',
  'pierce_armor_ignore', 'pierce_line_damage', 'pierce_shatter_crit', 'pierce_range_retain', 'pierce_velocity',
  'splash_focused_core', 'splash_density', 'splash_shrapnel_shred',
  'dot_searing_amp', 'dot_ember_bounty',
  'shred_sunder_dmg', 'shred_brittle_crit', 'shred_breach_bounty',
  'relay_far_shot', 'relay_reach', 'relay_cadence',
]);

export function isSkillRetired(id: string): boolean {
  return RETIRED_SKILLS.has(id as SkillEffectKey);
}

/** Skills offered to a tower: a pool draws from both parents' skill sets. */
export function getSkillsForTowerTypes(types: AttackModifierId[]): TowerSkillDef[] {
  const set = new Set(types);
  return Object.values(TOWER_SKILLS).filter((s) => set.has(s.towerType) && !RETIRED_SKILLS.has(s.id));
}

export function getSkillsForTowerType(towerType: AttackModifierId): TowerSkillDef[] {
  return Object.values(TOWER_SKILLS).filter((s) => s.towerType === towerType && !RETIRED_SKILLS.has(s.id));
}

export function getEntryRarityBoost(
  entryId: string,
  kind: 'skill' | 'stat',
  rarity: BannerRarity,
): number {
  if (kind === 'stat') {
    const def = GENERIC_STATS[entryId as GenericStatId];
    return def?.rarityTable?.[rarity] ?? DEFAULT_RARITY_MULTIPLIERS[rarity];
  }
  const def = TOWER_SKILLS[entryId as SkillEffectKey];
  return def?.rarityTable?.[rarity] ?? DEFAULT_RARITY_MULTIPLIERS[rarity];
}

export function getEntryName(entryId: string, kind: 'skill' | 'stat'): string {
  if (kind === 'stat') {
    return GENERIC_STATS[entryId as GenericStatId]?.name ?? entryId;
  }
  return TOWER_SKILLS[entryId as SkillEffectKey]?.name ?? entryId;
}

export function getEntryShortLabel(entryId: string, kind: 'skill' | 'stat'): string {
  if (kind === 'stat') {
    return GENERIC_STATS[entryId as GenericStatId]?.shortLabel ?? entryId;
  }
  return TOWER_SKILLS[entryId as SkillEffectKey]?.shortLabel ?? entryId;
}

export function getEntryAccent(entryId: string, kind: 'skill' | 'stat'): string {
  if (kind === 'stat') {
    return GENERIC_STATS[entryId as GenericStatId]?.accentHex ?? '#94a3b8';
  }
  return TOWER_SKILLS[entryId as SkillEffectKey]?.accentHex ?? '#38bdf8';
}

// ==================== DIFFICULTY LEVERS ====================

export type DifficultyPresetId = 'standard' | 'hardcore' | 'sandbox';

export interface DifficultyConfig {
  id: DifficultyPresetId;
  label: string;
  /** Base rarity weights before wave/tier shift */
  baseRarityWeights: Record<BannerRarity, number>;
  /** How strongly wave number shifts odds toward higher rarities */
  waveRarityShift: number;
  /** Explicit tower level thresholds that grant a banner, then every repeatInterval levels */
  levelUpThresholds: number[];
  levelUpRepeatInterval: number;
  /** Wave cadence range for banner events (inclusive) */
  bannerEventMinWaves: number;
  bannerEventMaxWaves: number;
  /** How many unassigned banners each banner event offers */
  picksPerEvent: number;
  /** Override stat caps if desired */
  statCapOverrides: Partial<Record<GenericStatId, number>>;
  /** Enable diminishing returns near caps for stats that opt in */
  enableDiminishingReturns: boolean;
  /** Global multiplier on skill magnitude tables */
  skillMagnitudeScale: number;
  /** Starting reroll supply */
  startingRerolls: number;
  /**
   * Wave pressure target: wave EHP / damage the max hash budget can deal at base stats.
   * 1.0 = towers bought with all max hash only just clear the wave; levels and banners are the edge.
   */
  wavePressure: number;
}

export const DIFFICULTY_PRESETS: Record<DifficultyPresetId, DifficultyConfig> = {
  standard: {
    id: 'standard',
    label: 'Standard',
    baseRarityWeights: { common: 55, rare: 28, epic: 13, legendary: 4 },
    waveRarityShift: 1.0,
    levelUpThresholds: [3, 6, 10, 15],
    levelUpRepeatInterval: 5,
    bannerEventMinWaves: 3,
    bannerEventMaxWaves: 4,
    picksPerEvent: 2,
    statCapOverrides: {},
    enableDiminishingReturns: true,
    skillMagnitudeScale: 1.0,
    startingRerolls: 3,
    wavePressure: 0.8,
  },
  hardcore: {
    id: 'hardcore',
    label: 'Hardcore',
    baseRarityWeights: { common: 65, rare: 23, epic: 9, legendary: 3 },
    waveRarityShift: 0.75,
    levelUpThresholds: [3, 6, 10, 15],
    levelUpRepeatInterval: 5,
    bannerEventMinWaves: 4,
    bannerEventMaxWaves: 4,
    picksPerEvent: 1,
    statCapOverrides: { attack_speed: 4.0, range: 7.0 },
    enableDiminishingReturns: true,
    skillMagnitudeScale: 0.9,
    startingRerolls: 1,
    wavePressure: 1.0,
  },
  sandbox: {
    id: 'sandbox',
    label: 'Sandbox',
    baseRarityWeights: { common: 35, rare: 32, epic: 22, legendary: 11 },
    waveRarityShift: 1.4,
    levelUpThresholds: [2, 4, 7, 10],
    levelUpRepeatInterval: 3,
    bannerEventMinWaves: 3,
    bannerEventMaxWaves: 3,
    picksPerEvent: 3,
    statCapOverrides: {},
    enableDiminishingReturns: false,
    skillMagnitudeScale: 1.15,
    startingRerolls: 10,
    wavePressure: 0.55,
  },
};

export function isBannerLevel(level: number, diff: DifficultyConfig): boolean {
  if (diff.levelUpThresholds.includes(level)) return true;
  const lastThreshold = diff.levelUpThresholds[diff.levelUpThresholds.length - 1] ?? 15;
  if (level > lastThreshold && diff.levelUpRepeatInterval > 0) {
    return (level - lastThreshold) % diff.levelUpRepeatInterval === 0;
  }
  return false;
}

export function getNextBannerLevel(currentLevel: number, diff: DifficultyConfig): number {
  for (const t of diff.levelUpThresholds) {
    if (t > currentLevel) return t;
  }
  const last = diff.levelUpThresholds[diff.levelUpThresholds.length - 1] ?? 15;
  const step = Math.max(1, diff.levelUpRepeatInterval);
  const k = Math.floor((currentLevel - last) / step) + 1;
  return last + k * step;
}

// ==================== COMBINATION NAMES & CODEX ====================

export interface AuthoredCombination {
  name: string;
  blurb: string;
}

export interface CodexEntry {
  key: string;
  towerType: AttackModifierId;
  entryIds: string[];
  name: string;
  blurb: string;
  discoveredWave: number;
}

export function makeCombinationKey(towerType: AttackModifierId, entryIds: string[]): string {
  return `${towerType}::${[...entryIds].sort().join('|')}`;
}

export const TOWER_TYPE_DISPLAY_PREFIX: Record<AttackModifierId, string> = {
  chain: 'Arc',
  penetration: 'Drill',
  splash: 'Thermal',
  aura: 'Aura',
  dot: 'Burn',
  armor_reduction: 'Shred',
  stacking_damage: 'Nonce',
  long_range: 'Relay',
};

const AUTHORED_COMBINATIONS: Record<string, AuthoredCombination> = {
  [makeCombinationKey('chain', ['chain_bounces', 'chain_decay_reduction', 'damage'])]: {
    name: 'Tesla Sovereign',
    blurb: 'Unattenuated arcs leap across the lane with lethal industrial voltage.',
  },
  [makeCombinationKey('chain', ['chain_bounces', 'chain_fork_chance', 'attack_speed'])]: {
    name: 'Storm Lattice',
    blurb: 'Rapidly branching lightning webs saturate dense waves.',
  },
  [makeCombinationKey('chain', ['chain_static_charge', 'chain_paralyse', 'chain_jump_range'])]: {
    name: 'Faraday Cage',
    blurb: 'Stuns creeps across a wide perimeter and leaves them charged.',
  },
  [makeCombinationKey('penetration', ['pierce_count', 'pierce_decay_reduction', 'pierce_overpen'])]: {
    name: 'Tunnel Borer',
    blurb: 'Punches clean through entire columns without slowing down.',
  },
  [makeCombinationKey('penetration', ['pierce_execute', 'pierce_heavy_slug', 'pierce_marksman'])]: {
    name: 'Bedrock Breaker',
    blurb: 'Hammers a whale back and digs deeper with every hit.',
  },
  [makeCombinationKey('splash', ['splash_radius', 'splash_damage_ratio', 'splash_heavy_shells'])]: {
    name: 'Thermobaric Core',
    blurb: 'Massive blasts turn choke points into craters.',
  },
  [makeCombinationKey('splash', ['splash_cluster_bombs', 'splash_afterburn', 'splash_volatile_kills'])]: {
    name: 'Napalm Battery',
    blurb: 'Blankets the lane in overlapping cluster shells and lingering thermite.',
  },
  [makeCombinationKey('aura', ['aura_slow_power', 'aura_cryo_lock', 'range'])]: {
    name: 'Absolute Consensus',
    blurb: 'Freezes enemy advances to a crawl across an enormous radius.',
  },
  [makeCombinationKey('dot', ['dot_burn_power', 'dot_spread_radius', 'dot_duration'])]: {
    name: 'Mempool Wildfire',
    blurb: 'Self-propagating thermal burns consume wave after wave.',
  },
  [makeCombinationKey('armor_reduction', ['shred_strip_amount', 'shred_max_stacks', 'shred_vuln_amp'])]: {
    name: 'Zero-Knowledge Breaker',
    blurb: 'Shatters enemy plating and leaves hardened targets critically exposed.',
  },
};

export function resolveCombinationInfo(
  towerType: AttackModifierId,
  slots: { entryId: string; kind: 'skill' | 'stat' }[],
): { key: string; name: string; blurb: string; authored: boolean } | null {
  if (slots.length < 3) return null;
  const ids = slots.slice(0, 3).map((s) => s.entryId);
  const key = makeCombinationKey(towerType, ids);
  const authored = AUTHORED_COMBINATIONS[key];
  if (authored) {
    return { key, name: authored.name, blurb: authored.blurb, authored: true };
  }
  const prefix = TOWER_TYPE_DISPLAY_PREFIX[towerType] ?? towerType;
  const entryNames = slots.slice(0, 3).map((s) => getEntryName(s.entryId, s.kind));
  return {
    key,
    name: `${prefix}: ${entryNames.join(', ')}`,
    blurb: `A 3-slot ${prefix.toLowerCase()} build combining ${entryNames.join(', ')}.`,
    authored: false,
  };
}

/** Creep HP multiplier for a difficulty: its wave pressure relative to Standard. */
export function getDifficultyHpMultiplier(cfg: Pick<DifficultyConfig, 'wavePressure'>): number {
  const std = DIFFICULTY_PRESETS.standard.wavePressure;
  return std > 0 && cfg.wavePressure > 0 ? cfg.wavePressure / std : 1;
}
