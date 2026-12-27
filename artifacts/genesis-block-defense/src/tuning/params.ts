import { DIFFICULTY_PRESETS, SKILL_HASH_CONFIG } from '@/data/bannerRules';
import { CONSENSUS_CONFIG } from '@/data/consensus';
import { ECONOMY_CONFIG, POWER_SOURCES, POWER_SOURCE_ORDER } from '@/data/economy';
import { CENTER_BIAS, DEAD_END, MAZE_CONFIG } from '@/data/tileBias';
import { BASE_TOWER_CONFIG, TOWER_TIER_CONFIG, TOWER_TYPE_LETTERS, TOWER_TYPE_STATS } from '@/data/towers';
import { ATTACK_MODIFIERS } from '@/data/modifiers';
import { BOT_CONFIG, TUNING } from '@/data/tuning';
import { WAVE_CONFIG } from '@/data/waves';
import { BALANCE_CONFIG } from '@/data/balance';
import { MERGE_CONFIG, POOL_AURA_CONFIG } from '@/data/pools';
import { SEND_CONFIG } from '@/data/sends';
import { MARKET_CONFIG } from '@/data/market';
import { CHAIN_CONFIG } from '@/data/chain';

/**
 * How a link (or the Level / Slope masters) scales a value.
 * - 'mult': value = base * factor
 * - 'growth': value = 1 + (base - 1) * factor (for per-wave multipliers like x1.24)
 */
export type LinkKind = 'mult' | 'growth';

export interface TuneParam {
  id: string;
  label: string;
  section: string;
  help?: string;
  min: number;
  max: number;
  step: number;
  int?: boolean;
  kind?: LinkKind;
  /** Applies when the next match starts rather than live. */
  nextMatch?: boolean;
  /** Level master exponent: +1 harder when raised, -1 harder when lowered. */
  level?: number;
  /** Slope master exponent. */
  slope?: number;
  /** Collapsed by default (long tables). */
  advanced?: boolean;
  get: () => number;
  set: (v: number) => void;
}

function field<T extends object>(obj: T, key: keyof T & string) {
  const o = obj as unknown as Record<string, number>;
  return {
    get: () => o[key],
    set: (v: number) => {
      o[key] = v;
    },
  };
}

const DEFAULT_THRESHOLDS = [...DIFFICULTY_PRESETS.standard.levelUpThresholds];
const DEFAULT_REPEAT = DIFFICULTY_PRESETS.standard.levelUpRepeatInterval;

export const SECTIONS = [
  'Wave length & pacing',
  'Creep toughness',
  'Tower power',
  'Progression (EXP & banners)',
  'Coin & rewards',
  'Consensus race',
  'Bots',
  'Economy',
  'Map generation',
  'Buildings (advanced)',
  'Wave balance',
  'Pools',
  'Sends',
  'Market',
  'Coin supply',
  'Tower types (% of base)',
] as const;

const S = SECTIONS;

export const PARAMS: TuneParam[] = [
  // Wave balance (difficulty targets against the hash budget)
  { id: 'balance.pressure.standard', label: 'Standard: wave pressure', section: 'Wave balance', min: 0.1, max: 3, step: 0.01, help: 'Wave EHP / damage the max hash budget can deal at base stats. 1 = only just clears without levels or banners.', ...field(DIFFICULTY_PRESETS.standard, 'wavePressure') },
  { id: 'balance.pressure.hardcore', label: 'Hardcore: wave pressure', section: 'Wave balance', min: 0.1, max: 3, step: 0.01, ...field(DIFFICULTY_PRESETS.hardcore, 'wavePressure') },
  { id: 'balance.pressure.sandbox', label: 'Sandbox: wave pressure', section: 'Wave balance', min: 0.1, max: 3, step: 0.01, ...field(DIFFICULTY_PRESETS.sandbox, 'wavePressure') },
  { id: 'balance.pressureSlope', label: 'Pressure change per wave', section: 'Wave balance', min: -0.1, max: 0.1, step: 0.001, help: '0.02 = each wave 2% harder relative to the budget.', ...field(BALANCE_CONFIG, 'pressureSlope') },
  { id: 'balance.slots', label: 'Useful tower cells per path cell', section: 'Wave balance', min: 0.5, max: 6, step: 0.1, help: 'Caps the towers the budget can use: only cells within range of the path count.', ...field(BALANCE_CONFIG, 'towerSlotsPerPathCell') },
  { id: 'balance.fitFrom', label: 'Fit HP curve from wave', section: 'Wave balance', min: 1, max: 30, step: 1, int: true, ...field(BALANCE_CONFIG, 'fitFromWave') },
  { id: 'balance.fitTo', label: 'Fit HP curve to wave', section: 'Wave balance', min: 2, max: 30, step: 1, int: true, ...field(BALANCE_CONFIG, 'fitToWave') },
  // Pools (merged rigs)
  { id: 'merge.minLevel', label: 'Merge: min rig level', section: 'Pools', min: 1, max: 20, step: 1, int: true, ...field(MERGE_CONFIG, 'minLevel') },
  { id: 'merge.hashCost', label: 'Merge: hash cost', section: 'Pools', min: 0, max: 2000, step: 5, ...field(MERGE_CONFIG, 'poolHashCost') },
  { id: 'pool.damageMult', label: 'Pool base damage (x)', section: 'Pools', min: 1, max: 4, step: 0.05, ...field(MERGE_CONFIG, 'poolDamageMult') },
  { id: 'pool.speedMult', label: 'Pool attack speed (x)', section: 'Pools', min: 0.5, max: 3, step: 0.05, ...field(MERGE_CONFIG, 'poolSpeedMult') },
  { id: 'pool.auraPulse', label: 'Aura pulse (sec)', section: 'Pools', min: 0.25, max: 5, step: 0.05, ...field(POOL_AURA_CONFIG, 'pulseSec') },
  { id: 'pool.pureDmg', label: 'Pure: same-rig damage bonus', section: 'Pools', min: 0, max: 1, step: 0.01, ...field(POOL_AURA_CONFIG, 'pureDamageBonus') },
  { id: 'pool.pureSpd', label: 'Pure: same-rig speed bonus', section: 'Pools', min: 0, max: 1, step: 0.01, ...field(POOL_AURA_CONFIG, 'pureSpeedBonus') },
  { id: 'pool.latencySlow', label: 'Latency: slow', section: 'Pools', min: 0, max: 0.9, step: 0.01, ...field(POOL_AURA_CONFIG, 'latencySlow') },
  { id: 'pool.infernoRatio', label: 'Inferno: pulse damage ratio', section: 'Pools', min: 0, max: 2, step: 0.01, ...field(POOL_AURA_CONFIG, 'infernoDamageRatio') },
  { id: 'pool.acidArmor', label: 'Acid: armor per pulse', section: 'Pools', min: 0, max: 5, step: 0.05, ...field(POOL_AURA_CONFIG, 'acidArmorPerPulse') },
  { id: 'pool.staticVuln', label: 'Static: vulnerability', section: 'Pools', min: 0, max: 1, step: 0.01, ...field(POOL_AURA_CONFIG, 'staticVulnerability') },
  { id: 'pool.beaconRange', label: 'Beacon: range bonus (hex)', section: 'Pools', min: 0, max: 3, step: 0.25, ...field(POOL_AURA_CONFIG, 'beaconRangeBonus') },
  // Creep sends (selling coin)
  { id: 'send.perCoin', label: 'Creeps sent per coin sold', section: 'Sends', min: 0, max: 10, step: 0.1, ...field(SEND_CONFIG, 'creepsPerCoin') },
  { id: 'send.max', label: 'Max creeps per sale', section: 'Sends', min: 1, max: 100, step: 1, int: true, ...field(SEND_CONFIG, 'maxCreepsPerSale') },
  { id: 'send.toughest', label: 'Volatility for toughest creeps', section: 'Sends', min: 0.01, max: 1, step: 0.01, help: 'Summed price drop from your sales this round that sends the toughest creep type of the wave.', ...field(SEND_CONFIG, 'volatilityForToughest') },
  { id: 'send.carry', label: 'Volatility kept next round', section: 'Sends', min: 0, max: 1, step: 0.05, ...field(SEND_CONFIG, 'volatilityCarry') },
  { id: 'send.spread', label: 'Type spread (ranks)', section: 'Sends', min: 0, max: 4, step: 1, int: true, ...field(SEND_CONFIG, 'rankSpread') },
  { id: 'send.interval', label: 'Seconds between sent creeps', section: 'Sends', min: 0.1, max: 3, step: 0.05, ...field(SEND_CONFIG, 'intervalSec') },
  // Shared market
  { id: 'market.basePrice', label: 'Fair value at start', section: 'Market', min: 0.5, max: 200, step: 0.5, ...field(MARKET_CONFIG, 'basePrice') },
  { id: 'market.growthStart', label: 'Fair value growth, wave 1 (all signed)', section: 'Market', min: 0, max: 3, step: 0.01, ...field(MARKET_CONFIG, 'growthStart') },
  { id: 'market.growthMature', label: 'Fair value growth, late game (all signed)', section: 'Market', min: 0, max: 1, step: 0.01, ...field(MARKET_CONFIG, 'growthMature') },
  { id: 'market.growthTaper', label: 'Early growth kept per wave', section: 'Market', min: 0, max: 1, step: 0.01, ...field(MARKET_CONFIG, 'growthTaper') },
  { id: 'market.smogSafeAqi', label: 'AQI the price ignores', section: 'Market', min: 0, max: 200, step: 1, ...field(MARKET_CONFIG, 'smogSafeAqi') },
  { id: 'market.smogSafePerWave', label: 'AQI ignored: added per wave', section: 'Market', min: 0, max: 30, step: 1, ...field(MARKET_CONFIG, 'smogSafePerWave') },
  { id: 'market.smogPerAqi', label: 'Demand lost per AQI point above it', section: 'Market', min: 0, max: 0.02, step: 0.0005, ...field(MARKET_CONFIG, 'smogPerAqi') },
  { id: 'market.smogKeep', label: 'Smog effect kept per wave', section: 'Market', min: 0, max: 0.95, step: 0.05, ...field(MARKET_CONFIG, 'smogKeep') },
  { id: 'market.smogMax', label: 'Most demand smog can take', section: 'Market', min: 0, max: 0.9, step: 0.05, ...field(MARKET_CONFIG, 'smogMax') },
  { id: 'market.leakPriceImpact', label: 'Demand lost if every creep leaks', section: 'Market', min: 0, max: 0.9, step: 0.01, ...field(MARKET_CONFIG, 'leakPriceImpact') },
  { id: 'chain.startBlock', label: 'Start block height', section: 'Coin supply', min: 0, max: 840000, step: 10, int: true, help: '97,230 = Satoshi\'s last forum post (12 Dec 2010).', ...field(CHAIN_CONFIG, 'startBlock') },
  { id: 'chain.btcPerCoin', label: 'BTC per game coin', section: 'Coin supply', min: 1000, max: 500000, step: 1000, int: true, help: 'Scales every wave\'s new coin and the circulating supply.', ...field(CHAIN_CONFIG, 'btcPerCoin') },
  { id: 'chain.satoshiBtc', label: 'Satoshi coins (BTC, never circulate)', section: 'Coin supply', min: 0, max: 2000000, step: 10000, int: true, ...field(CHAIN_CONFIG, 'satoshiBtc') },
  { id: 'chain.maxFeeShareOfFloat', label: 'Max fee, share of outside coin', section: 'Coin supply', min: 0.0005, max: 0.05, step: 0.0005, help: 'Kill bounties are fees from outside holders; each takes at most this share, so they never run out.', ...field(CHAIN_CONFIG, 'maxFeeShareOfFloat') },
  { id: 'chain.outsideMinerShare', label: 'Outside miners\' share of new coin', section: 'Coin supply', min: 0, max: 0.9, step: 0.01, help: 'Their coin goes straight to the market (liquidity). 0 = the players are all the miners.', ...field(CHAIN_CONFIG, 'outsideMinerShare') },
  { id: 'market.cycleAmplitude', label: 'Cycle swing (log)', section: 'Market', min: 0, max: 2, step: 0.05, ...field(MARKET_CONFIG, 'cycleAmplitude') },
  { id: 'market.cyclePeriodWaves', label: 'Cycle length (waves)', section: 'Market', min: 2, max: 24, step: 1, int: true, ...field(MARKET_CONFIG, 'cyclePeriodWaves') },
  { id: 'market.cyclePeakDelayWaves', label: 'Peak waves after halving', section: 'Market', min: 0, max: 12, step: 1, int: true, ...field(MARKET_CONFIG, 'cyclePeakDelayWaves') },
  { id: 'market.noise', label: 'Random swing per round', section: 'Market', min: 0, max: 0.5, step: 0.01, ...field(MARKET_CONFIG, 'noise') },
  { id: 'market.priceApproachRate', label: 'Fiat flow toward demand per round', section: 'Market', min: 0.05, max: 1, step: 0.01, ...field(MARKET_CONFIG, 'priceApproachRate') },
  // Wave length & pacing
  { id: 'tower.range', label: 'Tower range (hexes)', section: S[0], min: 0.5, max: 5, step: 0.05, level: -1, help: 'Base range before banners. 1 = adjacent cells only.', ...field(BASE_TOWER_CONFIG, 'baseRangeHex') },
  { id: 'creep.speed', label: 'Creep move speed (cells/s)', section: S[0], min: 0.2, max: 6, step: 0.05, level: 1, ...field(WAVE_CONFIG, 'baseMoveSpeedCellsPerSec') },
  { id: 'creep.count', label: 'Wave budget (x)', section: S[0], min: 0.1, max: 6, step: 0.05, level: 1, help: 'More points = more creeps and longer waves.', ...field(TUNING, 'creepCount') },
  { id: 'creep.testWave', label: 'Test wave (0 = off, 1 = on)', section: S[0], min: 0, max: 1, step: 1, int: true, help: 'Every wave becomes the same mix of groups, runners, armor and whales. HP still grows each wave.', ...field(TUNING, 'testWave') },
  { id: 'creep.countGrowth', label: 'Wave budget growth per wave', section: S[0], min: 0, max: 0.5, step: 0.005, slope: 1, help: '+8% = 0.08', ...field(WAVE_CONFIG, 'countGrowthPerWave') },
  { id: 'creep.startCountMult', label: 'Wave 1 size (x)', section: S[0], min: 0.1, max: 1, step: 0.01, help: 'Early waves are smaller; grows to full size.', ...field(WAVE_CONFIG, 'startCountMult') },
  { id: 'creep.countMultGrowth', label: 'Early wave size growth per wave', section: S[0], min: 0, max: 0.5, step: 0.005, ...field(WAVE_CONFIG, 'countMultGrowthPerWave') },
  { id: 'creep.budget', label: 'Wave budget, full size (points)', section: S[0], min: 5, max: 80, step: 1, help: 'A Drone costs 1 point.', ...field(WAVE_CONFIG, 'budgetBase') },
  { id: 'creep.intervalFull', label: 'Seconds per point, later waves', section: S[0], min: 0.05, max: 3, step: 0.01, help: 'Less time = shorter, more crowded waves.', ...field(WAVE_CONFIG, 'spawnFullIntervalSec') },
  { id: 'creep.intervalFullWave', label: 'Later spacing from wave', section: S[0], min: 2, max: 40, step: 1, int: true, ...field(WAVE_CONFIG, 'spawnFullWave') },
  { id: 'creep.interval', label: 'Seconds per point, first waves', section: S[0], min: 0.05, max: 2, step: 0.01, level: -1, ...field(WAVE_CONFIG, 'spawnIntervalSec') },
  { id: 'path.min', label: 'Path cells per tile, wave 1', section: S[0], min: 2, max: 8, step: 1, int: true, ...field(WAVE_CONFIG, 'minPathLength') },
  { id: 'path.max', label: 'Path cells per tile, wave 15+', section: S[0], min: 2, max: 8, step: 1, int: true, ...field(WAVE_CONFIG, 'maxPathLength') },
  { id: 'path.twoEntrances', label: 'Two entrances from wave', section: S[0], min: 1, max: 40, step: 1, int: true, ...field(WAVE_CONFIG, 'twoEntrancesFromWave') },

  // Creep toughness
  { id: 'creep.hp', label: 'Base creep HP', section: S[1], min: 2, max: 400, step: 1, level: 1, ...field(WAVE_CONFIG, 'baseEnemyHp') },
  { id: 'creep.hpGrowth', label: 'HP growth per wave (x)', section: S[1], min: 1, max: 2.5, step: 0.005, kind: 'growth', slope: 1, help: 'Up to the knee wave.', ...field(WAVE_CONFIG, 'hpGrowthPerWave') },
  { id: 'creep.hpKnee', label: 'HP growth knee wave', section: S[1], min: 2, max: 40, step: 1, int: true, help: 'Wave where HP growth switches to the late rate.', ...field(WAVE_CONFIG, 'hpKneeWave') },
  { id: 'creep.hpFlat', label: 'Flat HP waves', section: S[1], min: 1, max: 10, step: 1, int: true, help: 'Waves 1..N use wave-1 HP; growth starts after.', ...field(WAVE_CONFIG, 'hpFlatWaves') },
  { id: 'creep.hpLateGrowth', label: 'Late HP growth per wave (x)', section: S[1], min: 1, max: 1.8, step: 0.005, kind: 'growth', slope: 1, help: 'After the knee wave.', ...field(WAVE_CONFIG, 'hpLateGrowthPerWave') },
  { id: 'creep.hpLateAccel', label: 'Late HP growth speed-up', section: S[1], min: 0, max: 0.02, step: 0.0005, help: 'Makes late growth itself grow each wave. 0 = steady.', ...field(WAVE_CONFIG, 'hpLateAccel') },
  { id: 'creep.armor', label: 'Creep armor (x)', section: S[1], min: 0, max: 4, step: 0.05, level: 1, ...field(TUNING, 'creepArmor') },
  { id: 'creep.evasion', label: 'Creep evasion (x)', section: S[1], min: 0, max: 3, step: 0.05, level: 1, ...field(TUNING, 'creepEvasion') },

  // Tower power
  { id: 'tower.damage', label: 'Base damage', section: S[2], min: 1, max: 200, step: 0.5, level: -1, ...field(BASE_TOWER_CONFIG, 'baseDamage') },
  { id: 'tower.attackSpeed', label: 'Attack speed (shots/s)', section: S[2], min: 0.1, max: 6, step: 0.05, level: -1, ...field(BASE_TOWER_CONFIG, 'baseAttackSpeed') },
  { id: 'tower.critChance', label: 'Crit chance', section: S[2], min: 0, max: 1, step: 0.01, ...field(BASE_TOWER_CONFIG, 'baseCritChance') },
  { id: 'tower.critMult', label: 'Crit multiplier', section: S[2], min: 1, max: 5, step: 0.05, ...field(BASE_TOWER_CONFIG, 'baseCritMultiplier') },
  { id: 'tower.cost', label: 'Tower cost (x)', section: S[2], min: 0.1, max: 5, step: 0.05, level: 1, help: 'Multiplies every tower type base cost.', ...field(TUNING, 'towerCost') },
  { id: 'tower.inflation', label: 'Cost inflation per tower bought', section: S[2], min: 0, max: 1, step: 0.01, slope: 1, ...field(BASE_TOWER_CONFIG, 'costInflationRate') },

  // Progression
  { id: 'exp.mult', label: 'EXP per kill (x)', section: S[3], min: 0, max: 5, step: 0.05, level: -1, ...field(TUNING, 'exp') },
  { id: 'exp.toLevel2', label: 'EXP needed for level 2', section: S[3], min: 5, max: 500, step: 1, level: 1, ...field(BASE_TOWER_CONFIG, 'baseExpToLevel') },
  { id: 'exp.growth', label: 'EXP growth per level (x)', section: S[3], min: 1, max: 3, step: 0.01, kind: 'growth', slope: 1, ...field(BASE_TOWER_CONFIG, 'expGrowthPerLevel') },
  {
    id: 'banner.levelScale', label: 'Banner level spacing (x)', section: S[3], min: 0.3, max: 3, step: 0.05, nextMatch: true,
    help: 'Scales the banner levels [3, 6, 10, 15, then every 5].',
    get: () => TUNING.bannerLevelScale,
    set: (v) => {
      TUNING.bannerLevelScale = v;
      const t = DEFAULT_THRESHOLDS.map((x) => Math.max(2, Math.round(x * v)));
      for (let i = 1; i < t.length; i++) if (t[i] <= t[i - 1]) t[i] = t[i - 1] + 1;
      DIFFICULTY_PRESETS.standard.levelUpThresholds = t;
      DIFFICULTY_PRESETS.standard.levelUpRepeatInterval = Math.max(1, Math.round(DEFAULT_REPEAT * v));
    },
  },
  { id: 'banner.eventMin', label: 'Banner event every (min waves)', section: S[3], min: 1, max: 20, step: 1, int: true, nextMatch: true, ...field(DIFFICULTY_PRESETS.standard, 'bannerEventMinWaves') },
  { id: 'banner.eventMax', label: 'Banner event every (max waves)', section: S[3], min: 1, max: 20, step: 1, int: true, nextMatch: true, ...field(DIFFICULTY_PRESETS.standard, 'bannerEventMaxWaves') },

  // Coin & rewards
  { id: 'coin.bounty', label: 'Coin bounty per kill (x)', section: S[4], min: 0, max: 5, step: 0.05, level: -1, ...field(TUNING, 'bounty') },
  { id: 'coin.blockReward', label: 'Block reward (coin)', section: S[4], min: 0, max: 10, step: 0.01, level: -1, ...field(ECONOMY_CONFIG, 'baseBlockRewardCoin') },
  { id: 'coin.signature', label: 'Signature reward (x block)', section: S[4], min: 0, max: 5, step: 0.05, level: -1, ...field(CONSENSUS_CONFIG, 'signatureRewardMult') },
  { id: 'coin.confirmBase', label: 'First confirmation (x block)', section: S[4], min: 0, max: 3, step: 0.01, ...field(CONSENSUS_CONFIG, 'confirmationBaseMult') },
  { id: 'coin.confirmDecay', label: 'Confirmation decay per order', section: S[4], min: 0, max: 1, step: 0.01, help: 'Each later confirmer gets this fraction of the previous.', ...field(CONSENSUS_CONFIG, 'confirmationDecay') },
  { id: 'coin.hashPotShare', label: 'Coin pot paid to leftover hash', section: S[4], min: 0, max: 0.9, step: 0.05, help: 'The rest pays kills. Placeholder.', ...field(CONSENSUS_CONFIG, 'hashPotShare') },
  { id: 'coin.halvingEvery', label: 'Halving every (waves)', section: S[4], min: 1, max: 60, step: 1, int: true, ...field(ECONOMY_CONFIG, 'halvingEveryWaves') },
  { id: 'coin.halvingFactor', label: 'Halving factor', section: S[4], min: 0.1, max: 1, step: 0.01, ...field(ECONOMY_CONFIG, 'halvingFactor') },

  // Consensus race
  { id: 'race.majority', label: 'Majority share to win', section: S[5], min: 0.2, max: 0.9, step: 0.01, ...field(CONSENSUS_CONFIG, 'majorityShare') },
  { id: 'race.majorityHold', label: 'Waves in a row to hold it', section: S[5], min: 1, max: 10, step: 1, int: true, ...field(CONSENSUS_CONFIG, 'majorityHoldWaves') },
  { id: 'race.failShare', label: 'Network fails below signed share', section: S[5], min: 0, max: 0.9, step: 0.01, help: 'Part of all creeps the table must sign. 0 = never fails.', ...field(CONSENSUS_CONFIG, 'networkFailSignedShare') },
  { id: 'race.failWaves', label: 'Waves in a row to fail', section: S[5], min: 1, max: 10, step: 1, int: true, ...field(CONSENSUS_CONFIG, 'networkFailWaves') },
  { id: 'race.window', label: 'Rolling share window (waves)', section: S[5], min: 1, max: 20, step: 1, int: true, ...field(CONSENSUS_CONFIG, 'shareWindowWaves') },
  { id: 'race.bandLow', label: 'Signer bonus starts at share', section: S[5], min: 0, max: 0.5, step: 0.01, ...field(CONSENSUS_CONFIG, 'bonusBandLow') },
  { id: 'race.bandHigh', label: 'Signer bonus band top', section: S[5], min: 0.05, max: 0.6, step: 0.01, ...field(CONSENSUS_CONFIG, 'bonusBandHigh') },
  { id: 'race.bonusHigh', label: 'Bonus at band top (x)', section: S[5], min: 1, max: 4, step: 0.05, kind: 'growth', ...field(CONSENSUS_CONFIG, 'bonusAtBandHigh') },
  { id: 'race.bonusMajority', label: 'Bonus at majority (x)', section: S[5], min: 1, max: 6, step: 0.05, kind: 'growth', ...field(CONSENSUS_CONFIG, 'bonusAtMajority') },

  { id: 'race.leakPasses', label: 'Leak respawns per transaction', section: S[5], min: 0, max: 5, step: 1, int: true, help: 'How many other boards a leaked creep respawns on before it is dropped unsigned. More = longer waves.', ...field(CONSENSUS_CONFIG, 'leakRespawnPasses') },
  { id: 'race.leakDelay', label: 'Leak respawn delay (s)', section: S[5], min: 0, max: 5, step: 0.1, ...field(CONSENSUS_CONFIG, 'leakRespawnDelaySec') },

  // Bots
  { id: 'bot.towersMin', label: 'Bot towers per round (min)', section: S[6], min: 0, max: 12, step: 1, int: true, nextMatch: true, level: 1, ...field(BOT_CONFIG, 'towersPerRoundMin') },
  { id: 'bot.towersMax', label: 'Bot towers per round (max)', section: S[6], min: 0, max: 12, step: 1, int: true, nextMatch: true, level: 1, ...field(BOT_CONFIG, 'towersPerRoundMax') },
  { id: 'bot.maxSaleDrop', label: 'Bot max price drop per sale', section: S[6], min: 0.01, max: 0.6, step: 0.01, help: 'Bots read market depth and size sales to stay under this drop.', ...field(BOT_CONFIG, 'maxSaleDrop') },
  { id: 'bot.maxSaleDropShort', label: 'Bot max drop when short of fiat', section: S[6], min: 0.01, max: 0.8, step: 0.01, ...field(BOT_CONFIG, 'maxSaleDropShort') },

  // Economy
  { id: 'econ.startHash', label: 'Starting hash', section: S[7], min: 0, max: 1000, step: 1, int: true, nextMatch: true, ...field(ECONOMY_CONFIG, 'startingHash') },
  { id: 'econ.startEnergy', label: 'Starting energy', section: S[7], min: 0, max: 50, step: 1, int: true, nextMatch: true, ...field(ECONOMY_CONFIG, 'startingEnergy') },
  { id: 'econ.startCoin', label: 'Starting coin', section: S[7], min: 0, max: 100, step: 0.1, nextMatch: true, ...field(ECONOMY_CONFIG, 'startingCoin') },
  { id: 'econ.startFiat', label: 'Starting fiat', section: S[7], min: 0, max: 2000, step: 1, int: true, nextMatch: true, ...field(ECONOMY_CONFIG, 'startingFiat') },
  { id: 'econ.blocksPerWave', label: 'Blocks per wave', section: S[7], min: 1, max: 50, step: 1, int: true, ...field(ECONOMY_CONFIG, 'baseBlocksPerWave') },
  { id: 'econ.blocksGrowth', label: 'Blocks added per wave', section: S[7], min: 0, max: 10, step: 0.1, ...field(ECONOMY_CONFIG, 'blocksGrowthPerWave') },
  { id: 'econ.difficulty', label: 'Mining difficulty', section: S[7], min: 1, max: 2000, step: 1, level: 1, ...field(ECONOMY_CONFIG, 'baseDifficulty') },
  { id: 'econ.difficultyStep', label: 'Difficulty step every (waves)', section: S[7], min: 1, max: 30, step: 1, int: true, ...field(ECONOMY_CONFIG, 'difficultyStepWaves') },
  { id: 'econ.difficultyMult', label: 'Difficulty x per step', section: S[7], min: 1, max: 4, step: 0.01, kind: 'growth', slope: 1, help: 'Real Bitcoin caps a retarget at 4x.', ...field(ECONOMY_CONFIG, 'difficultyMultiplierPerStep') },
  { id: 'econ.startPrice', label: 'Starting coin price', section: S[7], min: 0.5, max: 1000, step: 0.5, nextMatch: true, ...field(ECONOMY_CONFIG, 'startingCoinPrice') },
  { id: 'econ.priceRecovery', label: 'Price recovery per wave', section: S[7], min: 0, max: 1, step: 0.01, ...field(ECONOMY_CONFIG, 'priceRecoveryRate') },
  { id: 'econ.sellImpact', label: 'Sell price impact per coin', section: S[7], min: 0, max: 0.5, step: 0.005, ...field(ECONOMY_CONFIG, 'sellPriceImpactPerCoin') },
  { id: 'tier.statPoints', label: 'Stat points per tier (% points)', section: S[7], min: 0, max: 50, step: 1, int: true, help: 'Added to every type stat (1-5) per tier above CPU.', ...field(TOWER_TIER_CONFIG, 'statPointsPerTier') },
  { id: 'tier.1.hash', label: 'Tier 1 (CPU) hash per wave', section: S[7], min: 0, max: 5000, step: 1, int: true, help: 'Hash this tier mines each wave. Not tied to damage.', get: () => TOWER_TIER_CONFIG.hashRate[1], set: (v: number) => { TOWER_TIER_CONFIG.hashRate[1] = v; } },
  { id: 'tier.2.hash', label: 'Tier 2 (GPU) hash per wave', section: S[7], min: 0, max: 5000, step: 1, int: true, help: 'Hash this tier mines each wave. Not tied to damage.', get: () => TOWER_TIER_CONFIG.hashRate[2], set: (v: number) => { TOWER_TIER_CONFIG.hashRate[2] = v; } },
  { id: 'tier.3.hash', label: 'Tier 3 (FPGA) hash per wave', section: S[7], min: 0, max: 5000, step: 1, int: true, help: 'Hash this tier mines each wave. Not tied to damage.', get: () => TOWER_TIER_CONFIG.hashRate[3], set: (v: number) => { TOWER_TIER_CONFIG.hashRate[3] = v; } },
  { id: 'tier.4.hash', label: 'Tier 4 (ASIC) hash per wave', section: S[7], min: 0, max: 5000, step: 1, int: true, help: 'Hash this tier mines each wave. Not tied to damage.', get: () => TOWER_TIER_CONFIG.hashRate[4], set: (v: number) => { TOWER_TIER_CONFIG.hashRate[4] = v; } },
  { id: 'skill.hashCostPerUnit', label: 'Skill hash cost per boost unit', section: S[7], min: 0, max: 500, step: 1, int: true, help: 'Hash per wave each boost unit on a skill costs, before Hash Efficiency. Placeholder.', get: () => SKILL_HASH_CONFIG.costPerUnit, set: (v: number) => { SKILL_HASH_CONFIG.costPerUnit = v; } },
  { id: 'tier.1.energy', label: 'Tier 1 (CPU) energy draw per wave', section: S[7], min: 0, max: 40, step: 0.1, help: 'Energy a tower of this tier draws each wave.', get: () => TOWER_TIER_CONFIG.energy[1], set: (v: number) => { TOWER_TIER_CONFIG.energy[1] = v; } },
  { id: 'tier.2.energy', label: 'Tier 2 (GPU) energy draw per wave', section: S[7], min: 0, max: 40, step: 0.1, help: 'Energy a tower of this tier draws each wave.', get: () => TOWER_TIER_CONFIG.energy[2], set: (v: number) => { TOWER_TIER_CONFIG.energy[2] = v; } },
  { id: 'tier.2.cost', label: 'Tier 2 (GPU) upgrade cost (x tower cost)', section: S[7], min: 0, max: 50, step: 0.5, get: () => TOWER_TIER_CONFIG.upgradeCostMult[2], set: (v: number) => { TOWER_TIER_CONFIG.upgradeCostMult[2] = v; } },
  { id: 'tier.3.energy', label: 'Tier 3 (FPGA) energy draw per wave', section: S[7], min: 0, max: 40, step: 0.1, help: 'Energy a tower of this tier draws each wave.', get: () => TOWER_TIER_CONFIG.energy[3], set: (v: number) => { TOWER_TIER_CONFIG.energy[3] = v; } },
  { id: 'tier.3.cost', label: 'Tier 3 (FPGA) upgrade cost (x tower cost)', section: S[7], min: 0, max: 50, step: 0.5, get: () => TOWER_TIER_CONFIG.upgradeCostMult[3], set: (v: number) => { TOWER_TIER_CONFIG.upgradeCostMult[3] = v; } },
  { id: 'tier.4.energy', label: 'Tier 4 (ASIC) energy draw per wave', section: S[7], min: 0, max: 40, step: 0.1, help: 'Energy a tower of this tier draws each wave.', get: () => TOWER_TIER_CONFIG.energy[4], set: (v: number) => { TOWER_TIER_CONFIG.energy[4] = v; } },
  { id: 'tier.4.cost', label: 'Tier 4 (ASIC) upgrade cost (x tower cost)', section: S[7], min: 0, max: 50, step: 0.5, get: () => TOWER_TIER_CONFIG.upgradeCostMult[4], set: (v: number) => { TOWER_TIER_CONFIG.upgradeCostMult[4] = v; } },

  ...TOWER_TYPE_LETTERS.flatMap(([letter, type]) =>
    ([
      ['damage', '1 damage per hit'],
      ['attackSpeed', '2 shots per second'],
      ['range', '3 range'],
      ['accuracy', '4 accuracy'],
      ['crit', '5 crit chance and damage'],
    ] as const).map(([key, name], i) => ({
      id: `type.${type}.${key}`,
      label: `${letter}${i + 1} ${ATTACK_MODIFIERS[type].name}: ${name} (%)`,
      section: 'Tower types (% of base)',
      min: 0, max: 500, step: 5, int: true,
      help: '100 = the base setting in Tower power / Wave length.',
      get: () => TOWER_TYPE_STATS[type][key],
      set: (v: number) => { TOWER_TYPE_STATS[type][key] = v; },
    })),
  ),

  { id: 'type.chain.bounces', label: 'A6 Arc Rig: bounces (start)', section: 'Tower types (% of base)', min: 0, max: 6, step: 0.05, help: 'Whole part = guaranteed bounces, fraction = chance of one more.', ...field(ATTACK_MODIFIERS.chain.params, 'baseBounces') },
  { id: 'type.chain.bounceDamage', label: 'A7 Arc Rig: bounce damage (start)', section: 'Tower types (% of base)', min: 0, max: 2, step: 0.01, help: 'Share of the previous hit each bounce deals.', ...field(ATTACK_MODIFIERS.chain.params, 'bounceDamageRatio') },

  // Map generation
  { id: 'map.rockShare', label: 'Rock share per tile', section: S[8], min: 0, max: 0.6, step: 0.01, help: 'Share of free tile cells that start as rocks.', ...field(MAZE_CONFIG, 'obstacleShare') },
  { id: 'map.rockCluster', label: 'Rock cluster chance', section: S[8], min: 0, max: 0.9, step: 0.01, help: 'Chance a rock grows into a short wall.', ...field(MAZE_CONFIG, 'clusterChance') },
  { id: 'map.shortestMin', label: 'Shortest route chance, min', section: S[8], min: 0, max: 1, step: 0.01, help: 'Each wave rolls a chance in min..max that a creep takes the shortest route.', ...field(MAZE_CONFIG, 'shortestShareMin') },
  { id: 'map.shortestMax', label: 'Shortest route chance, max', section: S[8], min: 0, max: 1, step: 0.01, ...field(MAZE_CONFIG, 'shortestShareMax') },
  { id: 'map.detourExtra', label: 'Detour extra length, max', section: S[8], min: 0.1, max: 1.5, step: 0.05, help: 'Detours are longer than the shortest route by up to this share.', ...field(MAZE_CONFIG, 'detourMaxExtra') },
  { id: 'map.centerBias', label: 'Center bias weight', section: S[8], min: 0, max: 10, step: 0.1, ...field(CENTER_BIAS, 'weight') },
  { id: 'map.breakawayMin', label: 'Breakaway chance, wave 1', section: S[8], min: 0, max: 1, step: 0.01, ...field(CENTER_BIAS, 'breakawayMin') },
  { id: 'map.breakawayMax', label: 'Breakaway chance, late', section: S[8], min: 0, max: 1, step: 0.01, ...field(CENTER_BIAS, 'breakawayMax') },
  { id: 'map.deadEndMin', label: 'Dead-end chance, wave 1', section: S[8], min: 0, max: 1, step: 0.01, ...field(DEAD_END, 'chanceMin') },
  { id: 'map.deadEndMax', label: 'Dead-end chance, late', section: S[8], min: 0, max: 1, step: 0.01, slope: 1, ...field(DEAD_END, 'chanceMax') },
];

// Buildings: generated from the tables.
for (const id of POWER_SOURCE_ORDER) {
  const src = POWER_SOURCES[id];
  PARAMS.push(
    { id: `power.${id}.production`, label: `${src.name}: output (MW)`, section: S[9], min: 0, max: 1000, step: 1, int: true, advanced: true, ...field(src, 'production') },
    { id: `power.${id}.cost`, label: `${src.name}: upgrade cost`, section: S[9], min: 0, max: 5000, step: 5, advanced: true, ...field(src, 'upgradeCostFiat') },
  );
}

export const PARAM_BY_ID = new Map(PARAMS.map((p) => [p.id, p]));

export interface TuneLink {
  id: string;
  label: string;
  help: string;
  members: Record<string, number>;
  master?: boolean;
}

function fromFlag(flag: 'level' | 'slope'): Record<string, number> {
  const m: Record<string, number> = {};
  for (const p of PARAMS) if (p[flag]) m[p.id] = p[flag]!;
  return m;
}

export const LINKS: TuneLink[] = [
  { id: 'level', label: 'Pressure: Level', master: true, help: 'How hard wave 1 is. Moves every base difficulty value.', members: fromFlag('level') },
  { id: 'slope', label: 'Pressure: Slope', master: true, help: 'How fast it gets harder. Moves every per-wave growth rate.', members: fromFlag('slope') },
  { id: 'creepPressure', label: 'Creep pressure', help: 'More creeps, faster, in a denser stream.', members: { 'creep.count': 1, 'creep.speed': 1, 'creep.interval': -1 } },
  { id: 'waveLength', label: 'Wave density', help: 'More creeps with a shorter interval; spawn time stays the same.', members: { 'creep.count': 1, 'creep.interval': -1 } },
  { id: 'killWindow', label: 'Map scale (kill window)', help: 'Range and speed together, so time in range stays the same.', members: { 'tower.range': 1, 'creep.speed': 1 } },
  { id: 'durability', label: 'Creep durability', help: 'HP, armor and evasion together.', members: { 'creep.hp': 1, 'creep.armor': 1, 'creep.evasion': 1 } },
  { id: 'towerPower', label: 'Tower power (DPS)', help: 'Damage and attack speed together.', members: { 'tower.damage': 1, 'tower.attackSpeed': 1 } },
  { id: 'affordability', label: 'Affordability', help: 'Income up and tower cost down: how many towers a board can afford.', members: { 'coin.bounty': 1, 'coin.blockReward': 1, 'econ.startHash': 1, 'tower.cost': -1 } },
  { id: 'escalation', label: 'Escalation', help: 'All per-wave growth rates together.', members: { 'creep.hpGrowth': 1, 'creep.hpLateGrowth': 1, 'creep.countGrowth': 1, 'econ.difficultyMult': 1, 'map.deadEndMax': 1 } },
  { id: 'snowball', label: 'Snowball', help: 'How much the leader gains from leading.', members: { 'race.bonusHigh': 1, 'race.bonusMajority': 1, 'coin.confirmBase': 1 } },
  { id: 'botStrength', label: 'Bot strength', help: 'Bot towers per round.', members: { 'bot.towersMin': 1, 'bot.towersMax': 1 } },
  { id: 'progression', label: 'Progression speed', help: 'EXP up, level cost down: how fast towers level.', members: { 'exp.mult': 1, 'exp.toLevel2': -1, 'exp.growth': -1 } },
  { id: 'richness', label: 'Reward richness', help: 'All coin income together.', members: { 'coin.bounty': 1, 'coin.blockReward': 1, 'coin.signature': 1 } },
  { id: 'inflation', label: 'Coin scarcity', help: 'Faster halvings and harder mining.', members: { 'coin.halvingFactor': -1, 'econ.difficultyMult': 1 } },
  { id: 'bannerPace', label: 'Banner pace', help: 'Banners come sooner and more often.', members: { 'banner.levelScale': -1, 'banner.eventMin': -1, 'banner.eventMax': -1 } },
];
