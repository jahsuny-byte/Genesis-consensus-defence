/**
 * Shared market: one visible price that drifts back toward a hidden fair value.
 * Fair value grows when players sign transactions. Sales and leaks push the price down;
 * coin held off the market pushes it up; the bull/bear cycle swings it both ways.
 * All values are placeholders to tune.
 */
export const MARKET_CONFIG = {
  /** Fair value at the start of a match, before the cycle. */
  basePrice: 10,
  /** Dollars added to fair value per signature (averaged per board) each round. Never lost again. */
  fairValuePerSignature: 2,
  /** Demand lost that round if every transaction leaked (scales with the leaked share). */
  leakPriceImpact: 0.1,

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
