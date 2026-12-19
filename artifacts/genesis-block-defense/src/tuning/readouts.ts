import { HEX_SIZE } from '@/core/hex';
import { GameEngine } from '@/core/state';
import { DIFFICULTY_PRESETS } from '@/data/bannerRules';
import { CONSENSUS_CONFIG } from '@/data/consensus';
import { ECONOMY_CONFIG } from '@/data/economy';
import { ENEMY_DEFINITIONS } from '@/data/enemies';
import { COMBAT_CONFIG, SPAWN_AND_ECON_CONFIG } from '@/data/simulation';
import { BASE_TOWER_CONFIG, getExpForNextLevel, getNextTowerCost } from '@/data/towers';
import { TUNING } from '@/data/tuning';
import { WAVE_CONFIG, getPathLengthRewardMultiplier, getWaveBaselineHp } from '@/data/waves';
import { calculateMitigatedDamage } from '@/systems/combat';
import { getPlayerIssuance } from '@/systems/chain';
import { computeWaveProductionPreview, createInitialEconomyState, getWaveBlockReward } from '@/systems/economy';
import { createPathForEnemyType, computePathTotalLength, getWaveCreepTypes } from '@/systems/spawning';
import type { TileData } from '@/systems/tileGen';

const CELL_PX = HEX_SIZE * Math.sqrt(3);

export interface WaveReadout {
  wave: number;
  creeps: number;
  /** Cells from the mempool to the leak exit. */
  pathCells: number;
  tilePathCells: number;
  avgHp: number;
  totalHp: number;
  /** HP after armor and evasion against a base tower. */
  totalEhp: number;
  travelSec: number;
  spawnSec: number;
  waveSec: number;
  /** Seconds a creep spends inside one tower's range. */
  killWindowSec: number;
  towerDps: number;
  towersOwned: number;
  /** Damage the towers can deal during the wave, divided by EHP. >1 means it can clear. */
  powerRatio: number;
  expAvailable: number;
  expExpected: number;
  expPerTower: number;
  towerLevel: number;
  wavesToBanner: number | null;
  coinBounty: number;
  coinSignatures: number;
  coinConfirmations: number;
  coinExpected: number;
  coinAvailable: number;
  fiatExpected: number;
  hashIncome: number;
}

export interface ReadoutOptions {
  waves: number;
  /** Fraction of creeps the player kills. */
  killRate: number;
  /** Fraction the bots kill (affects confirmations). */
  botKillRate: number;
  seed: number;
}

/** Path cells per wave from a sample board with no towers. Uses the live tuning. */
export function samplePathCells(waves: number, seed: number): { full: number[]; tile: number[] } {
  const eng = new GameEngine(seed);
  const full: number[] = [];
  const tile: number[] = [];
  for (let w = 1; w <= waves; w++) {
    const f = eng.state.frontier[0];
    if (!f) break;
    eng.revealFrontierTile(f.id);
    const map = new Map<string, TileData>(eng.state.tiles.map((t) => [t.id, t]));
    const active = eng.state.activeWaveTileId ? map.get(eng.state.activeWaveTileId) : undefined;
    if (active) {
      const path = createPathForEnemyType('drone', active, 0, map);
      full.push(Math.max(1, computePathTotalLength(path) / CELL_PX));
      tile.push(active.pathLength ?? 0);
    }
    eng.state.spawnQueue = [];
    eng.state.enemies = [];
    let guard = 0;
    while (eng.state.phase === 'wave_active' && guard++ < 10) eng.stepTick(1);
    if (eng.state.phase !== 'between_waves') break;
  }
  while (full.length < waves) {
    full.push(full[full.length - 1] ?? 4);
    tile.push(tile[tile.length - 1] ?? 3);
  }
  return { full, tile };
}

function bannerLevelsAbove(level: number): number {
  const d = DIFFICULTY_PRESETS.standard;
  for (const t of d.levelUpThresholds) if (t > level) return t;
  const last = d.levelUpThresholds[d.levelUpThresholds.length - 1] ?? 1;
  const step = Math.max(1, d.levelUpRepeatInterval);
  return last + Math.ceil((level + 1 - last) / step) * step;
}

export function computeReadouts(opt: ReadoutOptions): WaveReadout[] {
  const paths = samplePathCells(opt.waves, opt.seed);
  const econ = createInitialEconomyState();
  const hashIncome = computeWaveProductionPreview(econ).hashProduced;
  const T = BASE_TOWER_CONFIG;
  const critFactor = 1 + T.baseCritChance * (T.baseCritMultiplier - 1);
  const rangeCells = T.baseRangeHex;

  let hash = ECONOMY_CONFIG.startingHash;
  let towers = 0;
  let expPerTowerTotal = 0;
  let level = 1;
  const out: WaveReadout[] = [];
  const recentExpPerTower: number[] = [];

  for (let w = 1; w <= opt.waves; w++) {
    // Spend hash on towers between rounds.
    while (hash >= getNextTowerCost(towers)) {
      hash -= getNextTowerCost(towers);
      towers++;
    }
    const types = getWaveCreepTypes(w);
    const n = types.length;
    const baseHp = getWaveBaselineHp(w);
    let totalHp = 0;
    let totalEhp = 0;
    let speedSum = 0;
    let expAvail = 0;
    let bounty = 0;
    const rawDmg = T.baseDamage * critFactor;
    for (const t of types) {
      const d = ENEMY_DEFINITIONS[t];
      const hp = baseHp * d.hpMultiplier;
      const armor = d.armor * TUNING.creepArmor;
      const ev = Math.min(COMBAT_CONFIG.maxEffectiveEvasion, Math.max(0, Math.min(0.95, d.evasion * TUNING.creepEvasion) - T.baseAccuracy));
      const perHit = calculateMitigatedDamage(rawDmg, armor) * (1 - ev);
      totalHp += hp;
      totalEhp += hp * (rawDmg / Math.max(0.01, perHit));
      speedSum += d.speed;
      expAvail += d.expReward * TUNING.exp;
      bounty += d.bounty * TUNING.bounty;
    }
    const speedCells = (speedSum / Math.max(1, n)) * WAVE_CONFIG.baseMoveSpeedCellsPerSec;
    const pathCells = paths.full[w - 1];
    const travelSec = pathCells / Math.max(0.01, speedCells);
    const spawnSec = SPAWN_AND_ECON_CONFIG.initialSpawnDelaySec + Math.max(0, n - 1) * WAVE_CONFIG.spawnIntervalSec;
    const waveSec = spawnSec + travelSec;
    const killWindowSec = Math.min(travelSec, (2 * rangeCells) / Math.max(0.01, speedCells));
    const towerDps = rawDmg * T.baseAttackSpeed;
    // Each tower fires only while creeps are in its range: at most the wave length,
    // and only while some creep is inside (n creeps x window, overlapping).
    const busySec = Math.min(waveSec, n * killWindowSec);
    // Levels add no damage on their own; banners (not modeled) do.
    const capacity = towers * towerDps * busySec;
    const powerRatio = totalEhp > 0 ? capacity / totalEhp : 0;

    const expExpected = expAvail * opt.killRate;
    const expPerTower = towers > 0 ? expExpected / towers : 0;
    expPerTowerTotal += expPerTower;
    while (expPerTowerTotal >= getExpForNextLevel(level) && level < 99) {
      expPerTowerTotal -= getExpForNextLevel(level);
      level++;
    }
    recentExpPerTower.push(expPerTower);
    let wavesToBanner: number | null = null;
    const nextBanner = bannerLevelsAbove(level);
    if (expPerTower > 0) {
      let need = getExpForNextLevel(level) - expPerTowerTotal;
      for (let l = level + 1; l < nextBanner; l++) need += getExpForNextLevel(l);
      wavesToBanner = Math.ceil(need / expPerTower);
    }

    const blockReward = getWaveBlockReward(w);
    const tileMult = getPathLengthRewardMultiplier(paths.tile[w - 1] ?? WAVE_CONFIG.minPathLength);
    const coinBountyAvail = bounty * tileMult;
    // Signatures: own kills plus a share of other pools' leaks (6 even pools).
    const pools = CONSENSUS_CONFIG.poolCount;
    const sigs = n * opt.killRate + n * (1 - opt.botKillRate) * (opt.killRate / Math.max(0.01, opt.killRate + (pools - 2) * opt.botKillRate)) * (pools - 1);
    const coinSig = sigs * blockReward * CONSENSUS_CONFIG.signatureRewardMult;
    // Confirmations: each other pool's signatures, confirmed by the player at an average order.
    const confirmersAvg = 1 + (pools - 2) * opt.botKillRate;
    let orderAvg = 0;
    for (let k = 1; k <= Math.max(1, Math.round(confirmersAvg)); k++) orderAvg += Math.pow(CONSENSUS_CONFIG.confirmationDecay, k - 1);
    orderAvg /= Math.max(1, Math.round(confirmersAvg));
    const botSigs = n * opt.botKillRate * (pools - 1);
    const coinConf = botSigs * opt.killRate * blockReward * CONSENSUS_CONFIG.confirmationBaseMult * orderAvg;
    const coinBounty = coinBountyAvail * opt.killRate;
    // Signatures and confirmations split the wave's new coin (supply cap). Estimate every
    // original as signed once and confirmed at the average order, then scale to the pot.
    const confPerSig = CONSENSUS_CONFIG.confirmationBaseMult * orderAvg * Math.max(1, Math.round(confirmersAvg));
    const allWeight = n * pools * blockReward * (CONSENSUS_CONFIG.signatureRewardMult + confPerSig);
    const potScale = allWeight > 0 ? getPlayerIssuance(w) / allWeight : 0;
    const coinExpected = coinBounty + (coinSig + coinConf) * potScale;
    const coinAvailable = coinBountyAvail + (n * blockReward * CONSENSUS_CONFIG.signatureRewardMult + n * (pools - 1) * blockReward * CONSENSUS_CONFIG.confirmationBaseMult) * potScale;

    out.push({
      wave: w,
      creeps: n,
      pathCells,
      tilePathCells: paths.tile[w - 1] ?? 0,
      avgHp: totalHp / Math.max(1, n),
      totalHp,
      totalEhp,
      travelSec,
      spawnSec,
      waveSec,
      killWindowSec,
      towerDps,
      towersOwned: towers,
      powerRatio,
      expAvailable: expAvail,
      expExpected,
      expPerTower,
      towerLevel: level,
      wavesToBanner,
      coinBounty,
      coinSignatures: coinSig * potScale,
      coinConfirmations: coinConf * potScale,
      coinExpected,
      coinAvailable,
      fiatExpected: coinExpected * ECONOMY_CONFIG.startingCoinPrice,
      hashIncome,
    });
    hash += hashIncome;
  }
  return out;
}

