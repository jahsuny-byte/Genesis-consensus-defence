/**
 * Shared market: adoption, depth (liquidity), FUD and price cycles.
 * All values are placeholders to tune.
 */
export const MARKET_CONFIG = {
  /** Adoption at the start of a match. */
  startAdoption: 0.35,
  /** Adoption grows by this fraction every round (compounding). */
  adoptionBaseGrowth: 0.2,
  /** Extra growth per signed transaction (averaged per board). */
  adoptionPerSignature: 0.002,
  /** Growth lost per point of FUD (0..1) each round; can turn growth negative. */
  adoptionFudLoss: 0.15,
  minAdoption: 0.15,
  /** Wave size grows with (adoption / start) ^ this. */
  adoptionWaveExponent: 0.35,

  /** Market depth: this share of circulating coin sits in the market... */
  depthShareOfSupply: 0.8,
  /** ...scaled by (adoption / start) ^ this (more users, more liquidity). */
  depthAdoptionExponent: 0.25,

  /** Fair price at start adoption, before cycle, conviction and FUD. Starts small. */
  basePrice: 10,
  /** Fair price grows with (adoption / start) ^ this (2 = network effect). */
  adoptionPriceExponent: 2,

  /** Price cycle: fair price x e^(swing * sin). 0.9 = peak x2.5, trough x0.4. Length in waves, peak delay after a halving. */
  cycleAmplitude: 0.9,
  cyclePeriodWaves: 6,
  cyclePeakDelayWaves: 2,
  /** Random swing per round (+/-). */
  noise: 0.08,
  /** Fraction of the gap to fair price closed each round. */
  priceApproachRate: 0.6,

  /** FUD keeps this share each round, then adds new FUD. */
  fudDecay: 0.5,
  /** Round price drop (open to low, from sales) the market shrugs off. */
  fudDropTolerance: 0.15,
  /** FUD per point of drop beyond the tolerance. */
  fudPerPriceDrop: 1.0,
  /** FUD from the share of transactions leaked. */
  fudPerLeakShare: 0.1,
  /** Fair price lost at full FUD. */
  fudPriceImpact: 0.5,

  minPrice: 0.5,
};
