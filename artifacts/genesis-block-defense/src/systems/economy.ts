import { SEND_CONFIG } from '@/data/sends';
import {
  ECONOMY_CONFIG,
  MINING_HARDWARE,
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

  powerSource: PowerSourceId;
  storageLevel: number; // 1..4
  energyUseCapPerWave: number; // player-controlled discharge cap
  miningHardware: MiningHardwareId;
  /** Fraction of produced hash sold as compute for fiat (0..0.8) */
  idleHashSellRatio: number;
  /** Hash upkeep charged for towers at the end of the last wave. */
  lastUpkeepDue: number;
  lastUpkeepPaid: number;

  coinPrice: number;
  equilibriumPrice: number;
  convictionBonus: number; // accumulated holding price multiplier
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
    energyUseCapPerWave: SPAWN_AND_ECON_CONFIG.initialEnergyUseCapPerWave,
    miningHardware: 'cpu',
    idleHashSellRatio: 0,
    lastUpkeepDue: 0,
    lastUpkeepPaid: 0,
    coinPrice: ECONOMY_CONFIG.startingCoinPrice,
    equilibriumPrice: ECONOMY_CONFIG.startingCoinPrice,
    convictionBonus: 0,
    sendVolatility: 0,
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

export function getWaveBlockReward(wave: number): number {
  const halvings = Math.floor(
    Math.max(0, wave - 1) / ECONOMY_CONFIG.halvingEveryWaves,
  );
  return Number(
    (
      ECONOMY_CONFIG.baseBlockRewardCoin *
      Math.pow(ECONOMY_CONFIG.halvingFactor, halvings)
    ).toFixed(4),
  );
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

/**
 * Computes how much hash the base produces for a wave given current buildings and energy cap.
 */
export function computeWaveProductionPreview(econ: EconomyState): {
  energyGenerated: number;
  energyAllocated: number;
  storageCapacity: number;
  hashProduced: number;
  hashSoldAsCompute: number;
  computeFiatEarned: number;
  energyBillFiat: number;
} {
  const plant = POWER_SOURCES[econ.powerSource];
  const storage = STORAGE_TIERS[Math.max(0, Math.min(STORAGE_TIERS.length - 1, econ.storageLevel - 1))];
  const rig = MINING_HARDWARE[econ.miningHardware];

  const energyGenerated = plant.production;
  const availableEnergy = Math.min(storage.capacity, econ.energy + energyGenerated);
  const energyAllocated = Math.min(
    availableEnergy,
    storage.maxDischargePerWave,
    Math.max(0, econ.energyUseCapPerWave),
  );

  const grossHash = Math.round(
    rig.baseHashBonus + energyAllocated * rig.hashPerEnergy * plant.efficiency,
  );
  const hashSoldAsCompute = Math.round(
    grossHash * Math.max(0, Math.min(SPAWN_AND_ECON_CONFIG.maxIdleHashSellRatio, econ.idleHashSellRatio)),
  );
  const hashProduced = grossHash - hashSoldAsCompute;
  const computeFiatEarned = Number(
    (hashSoldAsCompute * ECONOMY_CONFIG.idleHashFiatRate).toFixed(2),
  );

  return {
    energyGenerated,
    energyAllocated,
    storageCapacity: storage.capacity,
    hashProduced,
    hashSoldAsCompute,
    computeFiatEarned,
    energyBillFiat: plant.fiatCostPerWave,
  };
}

export interface WaveEconomySettlement {
  energyGenerated: number;
  energyAllocated: number;
  hashProduced: number;
  computeFiatEarned: number;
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
): WaveEconomySettlement {
  const plant = POWER_SOURCES[econ.powerSource];
  const preview = computeWaveProductionPreview(econ);

  // Energy storage update
  const afterGen = Math.min(preview.storageCapacity, econ.energy + preview.energyGenerated);
  econ.energy = Math.max(0, afterGen - preview.energyAllocated);

  // Pollution stub tracking
  econ.pollutionTotal += plant.pollutionPerWave;

  // Fiat bill & compute income
  econ.fiat = Number((econ.fiat + preview.computeFiatEarned).toFixed(2));
  const billPaid = econ.fiat >= preview.energyBillFiat;
  econ.fiat = Math.max(0, Number((econ.fiat - preview.energyBillFiat).toFixed(2)));

  // If bill wasn't fully paid, hash output is halved as a penalty
  const effectiveHashProduced = billPaid
    ? preview.hashProduced
    : Math.round(preview.hashProduced * 0.5);

  // Add produced hash to spendable hash AND use total mining hash power for block share
  const miningHashPower = effectiveHashProduced + Math.round(econ.hash * 0.35);
  econ.hash += effectiveHashProduced;

  let blocks: BlockShareResult;
  let consensusResult: ConsensusWaveResult | undefined;
  if (skipBlocks) {
    blocks = { share: econ.lastWaveBlockShare, blocksFound: 0, rivalBlocks: 0, blocksPool: 0, coinEarned: 0, exceededMajority: econ.frontierIntelUnlocked };
  } else if (consensus) {
    // Kill-based mining: signatures (first kills) + decaying confirmations.
    consensusResult = settleConsensusWave(
      consensus.state,
      { ...consensus.input, blockReward: getWaveBlockReward(wave) },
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

  // Coin price conviction (holding raises price) + gradual recovery toward equilibrium
  const priceBefore = econ.coinPrice;
  if (econ.coin > 0.05) {
    econ.convictionBonus = Number(
      (econ.convictionBonus + ECONOMY_CONFIG.convictionGainPerWave).toFixed(4),
    );
  }
  const targetPrice = econ.equilibriumPrice * (1 + econ.convictionBonus);
  if (econ.coinPrice < targetPrice) {
    econ.coinPrice = Number(
      (
        econ.coinPrice +
        (targetPrice - econ.coinPrice) * ECONOMY_CONFIG.priceRecoveryRate
      ).toFixed(2),
    );
  } else {
    econ.coinPrice = Number(targetPrice.toFixed(2));
  }

  return {
    energyGenerated: preview.energyGenerated,
    energyAllocated: preview.energyAllocated,
    hashProduced: effectiveHashProduced,
    computeFiatEarned: preview.computeFiatEarned,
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
export function getSalePriceDrop(price: number, sold: number): number {
  if (sold <= 0 || price <= 0) return 0;
  const dropRatio = Math.min(ECONOMY_CONFIG.maxSingleSaleImpact, sold * ECONOMY_CONFIG.sellPriceImpactPerCoin);
  const after = Math.max(ECONOMY_CONFIG.minCoinPrice, price * (1 - dropRatio));
  return Math.max(0, 1 - after / price);
}

/** Moves a shared price toward its target between rounds (same rule as a solo board). */
export function recoverPrice(price: number, equilibrium: number, conviction: number): number {
  const target = equilibrium * (1 + conviction);
  if (price < target) return Number((price + (target - price) * ECONOMY_CONFIG.priceRecoveryRate).toFixed(2));
  return Number(target.toFixed(2));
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
  const fiatReceived = Number((sold * econ.coinPrice).toFixed(2));

  econ.coin = Number(Math.max(0, econ.coin - sold).toFixed(3));
  econ.fiat = Number((econ.fiat + fiatReceived).toFixed(2));

  // Cut conviction bonus proportionally to fraction of holdings sold
  econ.convictionBonus = Number(
    (econ.convictionBonus * (1 - sellFraction)).toFixed(4),
  );

  // Drop market price tied to sale size
  const dropRatio = Math.min(
    ECONOMY_CONFIG.maxSingleSaleImpact,
    sold * ECONOMY_CONFIG.sellPriceImpactPerCoin,
  );
  econ.coinPrice = Number(
    Math.max(ECONOMY_CONFIG.minCoinPrice, econ.coinPrice * (1 - dropRatio)).toFixed(2),
  );

  return {
    sold,
    fiatReceived,
    priceBefore,
    priceAfter: econ.coinPrice,
  };
}
