/**
 * Shared market: one visible price that drifts back toward a hidden fair value.
 * Fair value compounds as players sign transactions. Sales, leaks and smog push the price down;
 * coin held off the market pushes it up; the bull/bear cycle swings it both ways.
 * All values are placeholders to tune.
 */
export const MARKET_CONFIG = {
  /** Fair value at the start of a match, before the cycle. */
  basePrice: 10,
  /**
   * Fair value compounds every round, with no ceiling. Full growth needs every transaction
   * signed; signing half of them gives half the growth. The rate starts high and tapers
   * toward a mature rate it never drops below (the shape of Saylor's long-term model).
   */
  growthStart: 1,
  growthMature: 0.21,
  /** Share of the extra early growth kept each round. */
  growthTaper: 0.8,
  /** Demand lost that round if every transaction leaked (scales with the leaked share). */
  leakPriceImpact: 0.1,

  /** Smog: demand lost = haze, built each round from the public AQI reading above this level. */
  smogSafeAqi: 20,
  /** The safe level rises this much each wave, as the whole table builds bigger grids. */
  smogSafePerWave: 7,
  /** Haze added per AQI point above the safe level each round. */
  smogPerAqi: 0.003,
  /** Share of haze that hangs around each round. */
  smogKeep: 0.5,
  /** Most demand smog can ever take away. */
  smogMax: 0.5,

  /** Price cycle: demand x e^(swing * sin). 0.9 = peak x2.5, trough x0.4. Length in waves, peak delay after a halving. */
  cycleAmplitude: 0.9,
  cyclePeriodWaves: 6,
  cyclePeakDelayWaves: 2,
  /** Random swing per round (+/-). */
  noise: 0.08,
  /** Fraction of the gap between fiat in the market and fiat demand closed each round. */
  priceApproachRate: 0.6,

  minPrice: 0.5,
};
