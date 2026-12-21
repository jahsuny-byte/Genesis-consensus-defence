import { getCirculatingCoin, getHeightAtWave, getWavesSinceHalving } from './chain';
import { MARKET_CONFIG as M } from '@/data/market';
import { ECONOMY_CONFIG } from '@/data/economy';
import type { SeededRng } from '@/core/rng';

export interface MarketState {
  adoption: number;
  fud: number;
  /** Price when the current round opened, and the lowest since. */
  roundOpenPrice: number;
  roundLowPrice: number;
  /** Closing price of each round, oldest first. */
  history: number[];
  /** Random swing applied this round. */
  noise: number;
  /** Circulating coin (mined minus Satoshi's), for display. */
  supply: number;
  /**
   * Liquidity. The market is one constant-product pool:
   * - coinReserve: circulating coin no player holds (the outside float). Sales add to it,
   *   fees (kill bounties) take from it. Always recomputed from the real float.
   * - fiatReserve: outside money in the market. Sales take fiat out; each round it moves
   *   toward demand (adoption, cycle, conviction, FUD).
   * price = fiatReserve / coinReserve.
   */
  coinReserve: number;
  fiatReserve: number;
  /** Float when the market opened; demand is measured against it. */
  refFloat: number;
  /** Whole table's pollution each round, oldest first (source of the AQI reading). */
  pollutionHistory?: number[];
}

export function createInitialMarket(price: number = M.basePrice): MarketState {
  return { adoption: M.startAdoption, fud: 0, roundOpenPrice: price, roundLowPrice: price, history: [price], noise: 0, supply: getCirculatingCoin(getHeightAtWave(1)), coinReserve: 0, fiatReserve: 0, refFloat: 0 };
}

/** Coin side of the pool: bigger depth means a sale moves the price less. */
export function getMarketDepth(m: MarketState): number {
  return Math.max(MIN_RESERVE, m.coinReserve ?? 0);
}

const MIN_RESERVE = 1e-6;

/**
 * Sets the coin side to the real outside float and returns the pool price (fiat / coin).
 * The first call opens the pool at `price`. Fees shrink the float, so the price rises;
 * coin that comes back to the market (sales) lowers it.
 */
export function refreshReserves(m: MarketState, float: number, price: number): number {
  const c = Math.max(MIN_RESERVE, float);
  if (!(m.refFloat > 0) || !(m.fiatReserve > 0)) {
    m.refFloat = c;
    m.fiatReserve = Math.max(M.minPrice, price) * c;
  }
  m.coinReserve = c;
  return Number(Math.max(M.minPrice, m.fiatReserve / c).toFixed(2));
}

/** Applies a sale to the pool: coin in, fiat out. Keeps fiat / coin equal to the price after. */
export function applySaleToPool(m: MarketState, sold: number, priceAfter: number): void {
  m.coinReserve = Math.max(MIN_RESERVE, (m.coinReserve ?? 0) + sold);
  m.fiatReserve = priceAfter * m.coinReserve;
}

export interface SaleQuote {
  sold: number;
  fiat: number;
  avgPrice: number;
  priceAfter: number;
  /** Price drop as a fraction of the price before. */
  drop: number;
}

/**
 * Constant-product market: selling into a pool of `depth` coin. Each extra coin
 * fetches less, so dumps get a worse average price as well as a lower close.
 */
export function quoteSale(m: MarketState, price: number, sold: number): SaleQuote {
  const s = Math.max(0, sold);
  if (s <= 0 || price <= 0) return { sold: 0, fiat: 0, avgPrice: price, priceAfter: price, drop: 0 };
  const depth = getMarketDepth(m);
  const ratio = depth / (depth + s);
  const priceAfter = Math.max(M.minPrice, price * ratio * ratio);
  const avgPrice = Math.max(M.minPrice, price * ratio);
  return { sold: s, fiat: Number((s * avgPrice).toFixed(2)), avgPrice, priceAfter: Number(priceAfter.toFixed(2)), drop: Math.max(0, 1 - priceAfter / price) };
}

/** Cycle multiplier on fair price. Peaks a few waves after each halving. */
export function getCycleFactor(wave: number): number {
  const period = Math.max(2, M.cyclePeriodWaves);
  // Halvings follow the chain's block height (see systems/chain.ts).
  const sinceHalving = getWavesSinceHalving(wave);
  const phase = (sinceHalving - M.cyclePeakDelayWaves) / period + 0.25;
  // Log-space swing: bull runs go parabolic, bears draw down hard.
  return Math.exp(M.cycleAmplitude * Math.sin(2 * Math.PI * phase));
}

export type CyclePhase = 'Accumulation' | 'Bull' | 'Peak' | 'Bear';

export function getCyclePhase(wave: number): CyclePhase {
  const now = getCycleFactor(wave);
  const next = getCycleFactor(wave + 1);
  const hi = Math.exp(M.cycleAmplitude * 0.7);
  const lo = Math.exp(-M.cycleAmplitude * 0.7);
  if (now >= hi) return 'Peak';
  if (now <= lo) return 'Accumulation';
  return next >= now ? 'Bull' : 'Bear';
}

/** Fair price the market drifts toward. */
export function getFairPrice(m: MarketState, wave: number, avgConviction: number): number {
  const adoptionLift = Math.pow(Math.max(0.01, m.adoption) / M.startAdoption, M.adoptionPriceExponent);
  return M.basePrice * adoptionLift * getCycleFactor(wave) * (1 + avgConviction) * (1 - M.fudPriceImpact * m.fud) * (1 + m.noise);
}

/** Wave size multiplier from adoption. */
export function getAdoptionCountMult(m: MarketState | undefined): number {
  if (!m) return 1;
  return M.startAdoption * Math.pow(Math.max(0.01, m.adoption) / M.startAdoption, M.adoptionWaveExponent);
}

export interface RoundActivity {
  /** Average signatures per board this round. */
  signaturesPerBoard: number;
  /** Leaked transactions / all transactions this round (0..1). */
  leakShare: number;
  avgConviction: number;
}

/**
 * Closes a round: FUD from the price drop and leaks, adoption from activity,
 * then the price drifts toward fair value for the next wave. Returns the new price.
 */
export function advanceMarketRound(m: MarketState, price: number, nextWave: number, a: RoundActivity, rng: SeededRng): number {
  const drop = m.roundOpenPrice > 0 ? Math.max(0, 1 - Math.min(m.roundLowPrice, price) / m.roundOpenPrice) : 0;
  m.fud = Math.min(1, Math.max(0, m.fud * M.fudDecay + Math.max(0, drop - M.fudDropTolerance) * M.fudPerPriceDrop + a.leakShare * M.fudPerLeakShare));
  const growth = M.adoptionBaseGrowth + a.signaturesPerBoard * M.adoptionPerSignature - m.fud * M.adoptionFudLoss;
  m.adoption = Math.max(M.minAdoption, m.adoption * (1 + growth));
  m.noise = (rng.next() * 2 - 1) * M.noise;
  // Fiat demand: what the fair price would be worth over the opening float. Fiat flows
  // in or out toward it; the price is then demand over the coin actually on the market,
  // so hoarding (and fees) push the price up and dumping pushes it down.
  if (!(m.fiatReserve > 0) || !(m.refFloat > 0)) refreshReserves(m, m.coinReserve || 1, price);
  const demand = getFairPrice(m, nextWave, a.avgConviction) * m.refFloat;
  m.fiatReserve = Math.max(M.minPrice * getMarketDepth(m), m.fiatReserve + (demand - m.fiatReserve) * M.priceApproachRate);
  const next = Math.max(M.minPrice, m.fiatReserve / getMarketDepth(m));
  const rounded = Number(next.toFixed(2));
  m.roundOpenPrice = rounded;
  m.roundLowPrice = rounded;
  m.history = [...m.history, rounded].slice(-40);
  return rounded;
}

/** Records a sale's effect on the round low (for FUD). */
export function noteSalePrice(m: MarketState, price: number): void {
  m.roundLowPrice = Math.min(m.roundLowPrice, price);
}

export function cloneMarket(m: MarketState): MarketState {
  return { ...m, history: [...m.history], pollutionHistory: [...(m.pollutionHistory ?? [])] };
}

/** AQI: rounds averaged, and how many rounds late the reading is published. */
export const AQI_CONFIG = { averageRounds: 3, lagRounds: 1 };

/**
 * The public AQI reading: the table's pollution averaged over 3 rounds, reported one round late.
 * Returns the value and the round it describes (0 = no reading yet).
 */
export function getAqiReading(m: MarketState, currentRound: number): { value: number; asOfRound: number } {
  const h = m.pollutionHistory ?? [];
  const end = h.length - AQI_CONFIG.lagRounds;
  if (end <= 0) return { value: 0, asOfRound: 0 };
  const window = h.slice(Math.max(0, end - AQI_CONFIG.averageRounds), end);
  const value = window.reduce((a, b) => a + b, 0) / window.length;
  return { value: Math.round(value * 10) / 10, asOfRound: Math.max(0, currentRound - AQI_CONFIG.lagRounds) };
}
