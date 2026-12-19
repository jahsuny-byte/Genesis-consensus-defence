/**
 * Shared market: adoption, depth (liquidity), FUD and price cycles.
 * All values are placeholders to tune.
 */
export const MARKET_CONFIG = {
  /** Adoption at the start of a match. Wave size scales with adoption. */
  startAdoption: 0.35,
  /** Adoption gained every round regardless. */
  adoptionBaseGrowth: 0.05,
  /** Adoption gained per signed transaction (averaged per board). */
  adoptionPerSignature: 0.004,
  /** Adoption lost per point of FUD (0..1) each round. */
  adoptionFudLoss: 0.1,
  minAdoption: 0.15,

  /** Market depth: coin the market holds per point of adoption (constant-product pool). */
  depthCoinPerAdoption: 120,
  /** Plus this share of all coin held by players (more coin around, deeper market). */
  depthShareOfSupply: 0.6,

  /** Fair price at start adoption, before cycle, conviction and FUD. */
  basePrice: 45,
  /** Fair price grows with adoption ^ this. */
  adoptionPriceExponent: 0.7,

  /** Price cycle: +/- swing on fair price, length in waves, and peak delay after a halving. */
  cycleAmplitude: 0.35,
  cyclePeriodWaves: 6,
  cyclePeakDelayWaves: 2,
  /** Random swing per round (+/-). */
  noise: 0.06,
  /** Fraction of the gap to fair price closed each round. */
  priceApproachRate: 0.4,

  /** FUD keeps this share each round, then adds new FUD. */
  fudDecay: 0.5,
  /** Round price drop (open to low, from sales) the market shrugs off. */
  fudDropTolerance: 0.15,
  /** FUD per point of drop beyond the tolerance. */
  fudPerPriceDrop: 1.0,
  /** FUD from the share of transactions leaked. */
  fudPerLeakShare: 0.2,
  /** Fair price lost at full FUD. */
  fudPriceImpact: 0.5,

  minPrice: 4,
};
