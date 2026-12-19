import { CHAIN_CONFIG as C } from '@/data/chain';
import { ECONOMY_CONFIG } from '@/data/economy';

/** Blocks per wave: one halving interval spans `halvingEveryWaves` waves. */
export function getBlocksPerWave(): number {
  return C.halvingIntervalBlocks / Math.max(1, ECONOMY_CONFIG.halvingEveryWaves);
}

/** Block height at the start of a wave. */
export function getHeightAtWave(wave: number): number {
  return C.startBlock + Math.max(0, wave - 1) * getBlocksPerWave();
}

/** Subsidy (BTC) paid by the block at this height. */
export function getSubsidyBtc(height: number): number {
  const halvings = Math.floor(Math.max(0, height) / C.halvingIntervalBlocks);
  if (halvings >= 64) return 0;
  return C.initialSubsidyBtc / Math.pow(2, halvings);
}

/** Total BTC mined in blocks [0, height). Never exceeds the max supply. */
export function getMinedBtc(height: number): number {
  let h = Math.max(0, height);
  let total = 0;
  let era = 0;
  while (h > 0 && era < 64) {
    const blocks = Math.min(h, C.halvingIntervalBlocks);
    total += blocks * (C.initialSubsidyBtc / Math.pow(2, era));
    h -= blocks;
    era += 1;
  }
  return Math.min(C.maxSupplyBtc, total);
}

/** Circulating coin (game units) at a height: mined minus Satoshi's coins. */
export function getCirculatingCoin(height: number): number {
  return Math.max(0, getMinedBtc(height) - C.satoshiBtc) / C.btcPerCoin;
}

/** Most coin that can ever circulate (game units). */
export function getMaxCirculatingCoin(): number {
  return Math.max(0, C.maxSupplyBtc - C.satoshiBtc) / C.btcPerCoin;
}

/** New coin minted during a wave (game units), all miners. */
export function getWaveIssuance(wave: number): number {
  return (getMinedBtc(getHeightAtWave(wave + 1)) - getMinedBtc(getHeightAtWave(wave))) / C.btcPerCoin;
}

/** New coin the players' pools split this wave (the rest goes to outside miners). */
export function getPlayerIssuance(wave: number): number {
  return getWaveIssuance(wave) * (1 - Math.max(0, Math.min(1, C.outsideMinerShare)));
}

/** First wave whose start height is at or past the next halving after this wave starts. */
export function getNextHalvingWave(wave: number): number {
  const h = getHeightAtWave(wave);
  const next = (Math.floor(h / C.halvingIntervalBlocks) + 1) * C.halvingIntervalBlocks;
  return 1 + Math.ceil((next - C.startBlock) / getBlocksPerWave());
}

/** Whole waves since the last halving at this wave's start (before the first halving, counts from block 0). */
export function getWavesSinceHalving(wave: number): number {
  const h = getHeightAtWave(wave);
  return Math.floor((h % C.halvingIntervalBlocks) / getBlocksPerWave());
}

/**
 * Scales raw reward weights so their total is exactly `pot`.
 * No weights (nobody signed) -> nobody is paid; the coin goes to outside miners.
 */
export function splitIssuance(weights: number[], pot: number): number[] {
  const total = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (total <= 0 || pot <= 0) return weights.map(() => 0);
  return weights.map((w) => (Math.max(0, w) / total) * pot);
}
