import { getPowerTotals, type PowerBuilding } from './power';
import { getHeightAtWave, getPlayerIssuance, getSubsidyBtc } from './chain';
import { CHAIN_CONFIG } from '@/data/chain';
import { SEND_CONFIG } from '@/data/sends';
import { applySaleToPool, createInitialMarket, noteSalePrice, quoteSale, type MarketState } from './market';
import {
  ECONOMY_CONFIG,
  POWER_SOURCES,
  STORAGE_TIERS,
  type ForesightBuildingStub,
  type FudState,
  type MarketEventStub,
  type MiningHardwareId,
  type PowerSourceId,
  type RelicHooks,
} from '@/data/economy';
import { SPAWN_AND_ECON_CONFIG } from '@/data/simulation';
import type { SeededRng } from '@/core/rng';
import {
  settleConsensusWave,
  type ConsensusState,
  type ConsensusWaveInput,
  type ConsensusWaveResult,
} from '@/systems/consensus';

export interface EconomyState {
  energy: number;
  hash: number;
  coin: number;
  fiat: number;

  /** Starter grid at the mempool. */
  powerSource: PowerSourceId;
  storageLevel: number; // 1..4
  /** Plants and batteries placed on map cells. */
  powerBuildings: PowerBuilding[];
  energyUseCapPerWave: number; // player-controlled discharge cap
  miningHardware: MiningHardwareId;
  /** Hash upkeep charged for towers at the end of the last wave. */
  lastUpkeepDue: number;
  lastUpkeepPaid: number;

  coinPrice: number;
  equilibriumPrice: number;
  convictionBonus: number; // accumulated holding price multiplier
  /** Shared market (adoption, FUD, depth, history). Synced across boards in a match. */
  market: MarketState;
  /** Price drops from this player's sales this round; sets how tough their sends are. */
  sendVolatility: number;
  pollutionTotal: number;

  // Mining wave metrics
  lastWaveBlocksFound: number;
  lastWaveBlocksPool: number;
  lastWaveBlockShare: number;
  frontierIntelUnlocked: boolean; // true if last wave found > 50% of blocks

  // Stubs for future expansion
  fud: FudState;
  foresight: ForesightBuildingStub;
  marketEvents: MarketEventStub[];
  relics: RelicHooks;
}

export function createInitialEconomyState(): EconomyState {
  return {
    energy: ECONOMY_CONFIG.startingEnergy,
    hash: ECONOMY_CONFIG.startingHash,
    coin: ECONOMY_CONFIG.startingCoin,
    fiat: ECONOMY_CONFIG.startingFiat,
    powerSource: 'solar',
    storageLevel: 1,
    powerBuildings: [],
    energyUseCapPerWave: SPAWN_AND_ECON_CONFIG.initialEnergyUseCapPerWave,
    miningHardware: 'cpu',
    lastUpkeepDue: 0,
    lastUpkeepPaid: 0,
    coinPrice: ECONOMY_CONFIG.startingCoinPrice,
    equilibriumPrice: ECONOMY_CONFIG.startingCoinPrice,
    convictionBonus: 0,
    sendVolatility: 0,
    market: createInitialMarket(ECONOMY_CONFIG.startingCoinPrice),
    pollutionTotal: 0,
    lastWaveBlocksFound: 0,
    lastWaveBlocksPool: ECONOMY_CONFIG.baseBlocksPerWave,
    lastWaveBlockShare: 0,
    frontierIntelUnlocked: false,
    fud: { activeLevel: 0, notes: 'Stub hook for FUD events' },
    foresight: { unlocked: false, tier: 0 },
    marketEvents: [],
    relics: {
      extraBannerChoices: 0,
      frontierQualityBonus: 0,
      relicIds: [],
    },
  };
}

export function getWaveDifficulty(wave: number): number {
  const steps = Math.floor(
    Math.max(0, wave - 1) / ECONOMY_CONFIG.difficultyStepWaves,
  );
  return Math.round(
    ECONOMY_CONFIG.baseDifficulty *
      Math.pow(ECONOMY_CONFIG.difficultyMultiplierPerStep, steps),
  );
}

export function getWaveBlockPool(wave: number): number {
  return (
    ECONOMY_CONFIG.baseBlocksPerWave +
    Math.max(0, wave - 1) * ECONOMY_CONFIG.blocksGrowthPerWave
  );
}

/** Per-block reward weight for a wave. Halvings follow the chain's block height. */
export function getWaveBlockReward(wave: number): number {
  const ratio = getSubsidyBtc(getHeightAtWave(wave)) / CHAIN_CONFIG.initialSubsidyBtc;
  return Number((ECONOMY_CONFIG.baseBlockRewardCoin * ratio).toFixed(4));
}

export interface BlockShareResult {
  share: number; // 0..1
  blocksFound: number;
  rivalBlocks: number;
  blocksPool: number;
  coinEarned: number;
  exceededMajority: boolean;
}

/**
 * Pure block-share calculation:
 * share = playerHash / (playerHash + difficulty)
 * blocksFound = round(blocksPool * share), clamped to [0, blocksPool].
 */
export function calculateBlockShare(
  playerHash: number,
  wave: number,
): BlockShareResult {
  const difficulty = getWaveDifficulty(wave);
  const blocksPool = getWaveBlockPool(wave);
  const safeHash = Math.max(0, playerHash);
  const share = safeHash / (safeHash + difficulty);
  const blocksFound = Math.min(blocksPool, Math.max(0, Math.round(blocksPool * share)));
  const rivalBlocks = Math.max(0, blocksPool - blocksFound);
  const coinEarned = Number((blocksFound * getWaveBlockReward(wave)).toFixed(3));
  const exceededMajority = blocksFound / Math.max(1, blocksPool) > ECONOMY_CONFIG.frontierRevealThreshold;

  return {
    share,
    blocksFound,
    rivalBlocks,
    blocksPool,
    coinEarned,
    exceededMajority,
  };
}

/** What the towers (rigs) need and mine in a wave. */
export interface RigLoad {
  /** Energy all towers draw per wave. */
  draw: number;
  /** Hash all towers mine per wave when fully powered (set by rig tier). */
  hash: number;
  /** Hash active skills use per wave from the player's shared pool. */
  skillHash?: number;
}

/**
 * Energy goes to the towers first; the batteries cover any shortfall (up to their
 * discharge limit) and store what is left over. Towers mine hash in proportion to
 * the share of their draw that was met.
 */
export function computeWaveProductionPreview(
  econ: EconomyState,
  load: RigLoad = { draw: 0, hash: 0 },
): {
  energyGenerated: number;
  energyAllocated: number;
  energyDraw: number;
  energyAfter: number;
  storageCapacity: number;
  hashProduced: number;
  energyBillFiat: number;
} {
  const power = getPowerTotals(econ);
  const energyGenerated = power.production;
  const fromGeneration = Math.min(energyGenerated, load.draw);
  const fromBattery = Math.min(econ.energy, power.maxDischarge, load.draw - fromGeneration);
  const energyAllocated = fromGeneration + fromBattery;
  const surplus = energyGenerated - fromGeneration;
  const energyAfter = Math.min(power.capacity, econ.energy - fromBattery + surplus);
  const powered = load.draw > 0 ? energyAllocated / load.draw : 1;
  // load.hash already reflects each tower's brownout share (per-tile power), so it isn't scaled by the pooled share again.
  void powered;
  const hashProduced = Math.round(load.hash * power.efficiency);

  return {
    energyGenerated,
    energyAllocated,
    energyDraw: load.draw,
    energyAfter,
    storageCapacity: power.capacity,
    hashProduced,
    energyBillFiat: power.billFiat,
  };
}

export interface WaveEconomySettlement {
  energyGenerated: number;
  energyAllocated: number;
  hashProduced: number;
  energyBillFiat: number;
  billPaid: boolean;
  blocks: BlockShareResult;
  /** Present when the wave was settled by signatures and confirmations. */
  consensus?: ConsensusWaveResult;
  priceBefore: number;
  priceAfter: number;
}

/**
 * Runs at the end of each wave: generates energy, allocates to hash, settles mining blocks,
 * pays fiat energy bills, applies coin holding conviction & price recovery.
 */
export function settleWaveEconomy(
  econ: EconomyState,
  wave: number,
  tileRewardMultiplier: number = 1,
  consensus?: {
    state: ConsensusState;
    input: Omit<ConsensusWaveInput, 'blockReward'>;
    rng: SeededRng;
  },
  /** Match mode: blocks are settled for all six boards at round end instead. */
  skipBlocks: boolean = false,
  /** Energy draw and hash of the towers. */
  load: RigLoad = { draw: 0, hash: 0 },
): WaveEconomySettlement {
  const preview = computeWaveProductionPreview(econ, load);

  // Energy storage update
  econ.energy = Math.max(0, preview.energyAfter);

  // Pollution stub tracking
  econ.pollutionTotal += getPowerTotals(econ).pollution;

  // Fiat bill
  const billPaid = econ.fiat >= preview.energyBillFiat;
  econ.fiat = Math.max(0, Number((econ.fiat - preview.energyBillFiat).toFixed(2)));

  // If bill wasn't fully paid, hash output is halved as a penalty
  const effectiveHashProduced = billPaid
    ? preview.hashProduced
    : Math.round(preview.hashProduced * 0.5);

  // Add produced hash to spendable hash AND use total mining hash power for block share
  // Active skills use hash first; only what is left mines blocks and is banked.
  const netHash = Math.max(0, effectiveHashProduced - (load.skillHash ?? 0));
  const miningHashPower = netHash + Math.round(econ.hash * 0.35);
  econ.hash += netHash;

  let blocks: BlockShareResult;
  let consensusResult: ConsensusWaveResult | undefined;
  if (skipBlocks) {
    blocks = { share: econ.lastWaveBlockShare, blocksFound: 0, rivalBlocks: 0, blocksPool: 0, coinEarned: 0, exceededMajority: econ.frontierIntelUnlocked };
  } else if (consensus) {
    // Kill-based mining: signatures (first kills) + decaying confirmations.
    consensusResult = settleConsensusWave(
      consensus.state,
      { ...consensus.input, blockReward: getWaveBlockReward(wave), pot: getPlayerIssuance(wave) },
      consensus.rng,
    );
    const total = consensusResult.totalSignatures;
    blocks = {
      share: consensusResult.playerShare,
      blocksFound: consensusResult.signaturesByPool[0],
      rivalBlocks: Math.max(0, total - consensusResult.signaturesByPool[0]),
      blocksPool: total,
      coinEarned: Number((consensusResult.signatureCoin + consensusResult.confirmationCoin).toFixed(3)),
      exceededMajority: consensusResult.playerShare > ECONOMY_CONFIG.frontierRevealThreshold,
    };
  } else {
    blocks = calculateBlockShare(miningHashPower, wave);
  }
  const adjustedCoinEarned = Number((blocks.coinEarned * tileRewardMultiplier).toFixed(3));
  econ.coin = Number((econ.coin + adjustedCoinEarned).toFixed(3));
  if (!skipBlocks) {
    econ.lastWaveBlocksFound = blocks.blocksFound;
    econ.lastWaveBlocksPool = blocks.blocksPool;
    econ.lastWaveBlockShare = blocks.share;
    econ.frontierIntelUnlocked = blocks.exceededMajority;
  }

  // Sale volatility fades each round.
  econ.sendVolatility = Number(((econ.sendVolatility ?? 0) * SEND_CONFIG.volatilityCarry).toFixed(4));

  // Holding coin builds conviction, which lifts the market's fair price.
  const priceBefore = econ.coinPrice;
  if (econ.coin > 0.05) {
    econ.convictionBonus = Number(
      (econ.convictionBonus + ECONOMY_CONFIG.convictionGainPerWave).toFixed(4),
    );
  }
  // The price itself moves between rounds in the shared market (systems/market.ts).

  return {
    energyGenerated: preview.energyGenerated,
    energyAllocated: preview.energyAllocated,
    hashProduced: effectiveHashProduced,
    energyBillFiat: preview.energyBillFiat,
    billPaid,
    blocks: { ...blocks, coinEarned: adjustedCoinEarned },
    consensus: consensusResult,
    priceBefore,
    priceAfter: econ.coinPrice,
  };
}

/**
 * Sells `amount` coin for fiat at current coinPrice.
 * Drops price proportional to sale size and cuts conviction bonus proportionally.
 */
/** Price drop (fraction) a sale of `sold` coin would cause. */
export function getSalePriceDrop(econ: EconomyState, sold: number): number {
  return quoteSale(econ.market, econ.coinPrice, sold).drop;
}

export function sellCoin(
  econ: EconomyState,
  amount: number,
): { sold: number; fiatReceived: number; priceBefore: number; priceAfter: number } {
  const sold = Math.max(0, Math.min(econ.coin, amount));
  if (sold <= 0.0001) {
    return {
      sold: 0,
      fiatReceived: 0,
      priceBefore: econ.coinPrice,
      priceAfter: econ.coinPrice,
    };
  }

  const priceBefore = econ.coinPrice;
  const sellFraction = sold / Math.max(0.0001, econ.coin);
  const quote = quoteSale(econ.market, econ.coinPrice, sold);
  const fiatReceived = quote.fiat;

  econ.coin = Number(Math.max(0, econ.coin - sold).toFixed(3));
  econ.fiat = Number((econ.fiat + fiatReceived).toFixed(2));

  // Cut conviction bonus proportionally to fraction of holdings sold
  econ.convictionBonus = Number(
    (econ.convictionBonus * (1 - sellFraction)).toFixed(4),
  );

  // The sale walks down the market's depth.
  econ.coinPrice = quote.priceAfter;
  applySaleToPool(econ.market, sold, econ.coinPrice);
  noteSalePrice(econ.market, econ.coinPrice);

  return {
    sold,
    fiatReceived,
    priceBefore,
    priceAfter: econ.coinPrice,
  };
}
