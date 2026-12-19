/**
 * Creep sends: selling coin for fiat broadcasts transactions to every other
 * board. The seller can't sign them. How hard they are depends on how much the
 * sale moves the shared coin price (volatility); how many depends on coin sold.
 */
export const SEND_CONFIG = {
  /** Creeps sent per coin sold. */
  creepsPerCoin: 0.2,
  /** Cap on creeps from one sale. */
  maxCreepsPerSale: 30,
  /** Volatility (summed price drops this round) that sends the toughest creep type. */
  volatilityForToughest: 0.25,
  /** Share of volatility kept into the next round (fades each round). */
  volatilityCarry: 0.5,
  /** Spread around the chosen type, in toughness ranks (0 = exact type only). */
  rankSpread: 1,
  /** Bosses can't be sent. */
  excludeBosses: true,
  /** Seconds before the first sent creep enters, then between creeps. */
  firstDelaySec: 1.5,
  intervalSec: 0.6,
};
