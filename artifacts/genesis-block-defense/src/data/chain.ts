/**
 * Coin supply, modelled on the real chain from Satoshi's last forum post.
 * All values are placeholders to tune.
 */
export const CHAIN_CONFIG = {
  /** Block height at the start of wave 1 (Satoshi's last forum post, 12 Dec 2010). */
  startBlock: 97_230,
  /** Real-chain rules. */
  halvingIntervalBlocks: 210_000,
  initialSubsidyBtc: 50,
  maxSupplyBtc: 21_000_000,
  /** Estimated Satoshi (Patoshi) coins. Never move, so never circulate. */
  satoshiBtc: 1_100_000,
  /** One game coin stands for this many BTC. */
  btcPerCoin: 50_000,
  /** Share of each wave's new coin mined by miners outside the match. They sell it into the market,
   *  so it adds to liquidity. The players are most of the miners, not all. */
  outsideMinerShare: 0.3,
  /** A single fee (kill bounty) takes at most this share of the coin outside holders have. Keeps fees from ever running out. */
  maxFeeShareOfFloat: 0.005,
};
