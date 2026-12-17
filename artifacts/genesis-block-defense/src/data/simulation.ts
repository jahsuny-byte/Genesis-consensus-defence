export const SIMULATION_CONFIG = {
  /** Fixed simulation tick rate (Hz) — decoupled from display frame rate */
  tickRateHz: 60,
  /** Exact fixed timestep in seconds per simulation tick */
  fixedTickSec: 1 / 60,
  /** Clamp incoming frame delta to avoid spiral of death on tab switches */
  maxFrameDeltaSec: 0.25,
  /** Safety cap on simulation ticks executed in a single frame */
  maxTicksPerFrame: 15,
  /** Default RNG seed when starting a fresh game */
  defaultSeed: 1337,
} as const;

export const COMBAT_CONFIG = {
  /** Minimum fraction of raw damage dealt even against very high armor */
  armorDamageFloorRatio: 0.2,
  /** Fraction of enemy armor applied to DoT ticks (0.5 = ignores half of armor) */
  dotArmorFactor: 0.5,
  /** Maximum effective enemy evasion chance after tower accuracy */
  maxEffectiveEvasion: 0.9,
  /** Attack speed multiplier when slowed by a Regulator enemy aura */
  regulatorSlowMultiplier: 0.8,
  /** Minimum effective tower attack speed (shots/sec) */
  minAttackSpeed: 0.1,
  /** Minimum energy cost multiplier after efficiency reductions */
  minEnergyCostMultiplier: 0.2,
  /** Radius in hexes used by largest_group targeting priority */
  clusterGroupRadiusHex: 1.5,
  /** Half-width in pixels for rail penetration line collision */
  pierceCorridorHalfWidthPx: 20,
  /** Default damage retention per additional pierced enemy */
  pierceDamageDecayPerHit: 0.85,
  /** Edge falloff multiplier for splash explosions */
  splashFalloffScale: 0.6,
  /** Refund fraction of total invested Hash when selling a tower */
  towerSellRefundRatio: 0.7,
} as const;

export const BANNER_EVENT_CONFIG = {
  /** Probability that a wave banner event restricts its tokens to a specific tower type */
  towerSpecificEventChance: 0.35,
  /** Divisor converting tower level to rarity tier */
  levelTierDivisor: 3,
  /** Divisor converting wave number to rarity tier */
  waveTierDivisor: 3,
  /** Wave scaling coefficient for rarity odds shift */
  rarityShiftWaveFactor: 0.8,
  /** Level tier scaling coefficient for rarity odds shift */
  rarityShiftTierFactor: 1.6,
  /** Floor weight for Common rarity even on very high waves */
  minCommonWeight: 12,
  /** Common weight reduction per shift unit */
  commonShiftSlope: 1.4,
  /** Rare weight gain per shift unit */
  rareShiftSlope: 0.7,
  /** Epic weight gain per shift unit */
  epicShiftSlope: 0.45,
  /** Legendary weight gain per shift unit */
  legendaryShiftSlope: 0.25,
} as const;

export const SPAWN_AND_ECON_CONFIG = {
  initialEnergyUseCapPerWave: 45,
  maxIdleHashSellRatio: 0.8,
  cloneBountyRatio: 0.4,
  cloneExpRatio: 0.4,
  cloneLeakDamageRatio: 0.5,
  initialSpawnDelaySec: 0.25,
} as const;
