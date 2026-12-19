/**
 * Wave balance from the hash budget.
 *
 * Difficulty is defined against what hash can buy, not against tower levels or
 * banners: levels and banners are the player's edge on top of the budget.
 *
 *   max hash      best-case hash per wave (all fiat into the best mining setup)
 *   potential DPS DPS of every tower that hash can buy, at base stats
 *   pressure      wave EHP / potential damage during the wave
 *                 1.0 = base towers bought with all max hash only just clear it
 */
import { DIFFICULTY_PRESETS, getDifficultyHpMultiplier, type DifficultyPresetId } from '@/data/bannerRules';
import {
  ECONOMY_CONFIG,
  MINING_HARDWARE,
  MINING_HARDWARE_ORDER,
  POWER_SOURCES,
  POWER_SOURCE_ORDER,
  STORAGE_TIERS,
} from '@/data/economy';
import { ATTACK_MODIFIERS, IMPLEMENTED_ATTACK_MODIFIER_IDS, type AttackModifierId } from '@/data/modifiers';
import { BASE_TOWER_CONFIG, TOWER_UPKEEP_CONFIG, getTowerTypeCost } from '@/data/towers';
import { WAVE_CONFIG, getWaveBaselineHp } from '@/data/waves';
import { computeWaveProductionPreview, createInitialEconomyState, type EconomyState } from '@/systems/economy';
import { BALANCE_CONFIG } from '@/data/balance';
import { computeReadouts, type ReadoutOptions, type WaveReadout } from './readouts';

export { BALANCE_CONFIG };

export function getWavePressureTarget(difficulty: DifficultyPresetId, wave: number): number {
  const base = DIFFICULTY_PRESETS[difficulty].wavePressure;
  return base * (1 + BALANCE_CONFIG.pressureSlope * Math.max(0, wave - 1));
}

// ---------- Tower DPS ----------

/** Single-target DPS of one tower at base stats, crits included. */
export function getBaseTowerDps(): number {
  const T = BASE_TOWER_CONFIG;
  const critFactor = 1 + T.baseCritChance * (T.baseCritMultiplier - 1);
  return T.baseDamage * critFactor * T.baseAttackSpeed;
}

/**
 * How much one tower type multiplies base single-target DPS against a creep stream.
 * `others` = other creeps inside the tower's range at the same time.
 */
export function getTowerTypeDpsFactor(type: AttackModifierId, others: number): number {
  const p = ATTACK_MODIFIERS[type].params;
  const n = Math.max(0, others);
  switch (type) {
    case 'chain':
      return 1 + Math.min(p.baseBounces ?? 1, n) * (p.bounceDamageRatio ?? 0.75);
    case 'penetration':
      return 1 + Math.min(1, n) * (p.pierceDamageRatio ?? 0.5);
    case 'splash': {
      const r = p.splashRadiusHex ?? 1;
      const inBlast = Math.min(n, n * (r / Math.max(0.5, BASE_TOWER_CONFIG.baseRangeHex)));
      return 1 + inBlast * (p.splashDamageRatio ?? 0.5);
    }
    case 'aura':
      // Pulses hit everything in range at the tick ratio.
      return (p.auraTickDamageRatio ?? 0.35) * (1 + n);
    case 'long_range': {
      // Slow heavy shots; extra reach keeps creeps in range longer
      // (half credit, since range past the path is wasted).
      const base = (p.relayDamageMult ?? 1.8) * (p.relaySpeedMult ?? 0.55);
      const reach = (BASE_TOWER_CONFIG.baseRangeHex + (p.longRangeBonusHex ?? 1.5)) / Math.max(0.5, BASE_TOWER_CONFIG.baseRangeHex);
      return base * (1 + (reach - 1) * 0.5);
    }
    case 'dot':
      // Burn ticks a % of hit damage per second while it refreshes.
      return 1 + (p.dotPercentPerSec ?? 0.2) / Math.max(0.1, BASE_TOWER_CONFIG.baseAttackSpeed);
    default:
      return 1;
  }
}

/** Average type factor over the implemented towers (a mixed build). */
export function getMixedTypeDpsFactor(others: number): number {
  const ids = IMPLEMENTED_ATTACK_MODIFIER_IDS;
  return ids.reduce((a, id) => a + getTowerTypeDpsFactor(id, others), 0) / Math.max(1, ids.length);
}

/** Creeps per cell of path in a wave stream (spacing from spawn interval and speed). */
export function getStreamDensity(avgSpeedMult = 1): number {
  const spacing = WAVE_CONFIG.spawnIntervalSec * WAVE_CONFIG.baseMoveSpeedCellsPerSec * avgSpeedMult;
  return 1 / Math.max(0.05, spacing);
}

/**
 * Tower slots that can reach the path: cells within range of it.
 * Range 1 on a hex path gives roughly 2 free neighbours per path cell.
 */
export function getUsefulTowerSlots(pathCells: number): number {
  return Math.max(1, Math.round(pathCells * BALANCE_CONFIG.towerSlotsPerPathCell * Math.max(1, BASE_TOWER_CONFIG.baseRangeHex)));
}

// ---------- Hash to towers ----------

export interface TowerBuy {
  towers: number;
  hashSpent: number;
  hashLeft: number;
  byType: Partial<Record<AttackModifierId, number>>;
}

/**
 * Buys as many towers as `hash` allows, always taking the cheapest next tower
 * across the implemented types (each type inflates on its own).
 */
export function buyTowersWithHash(hash: number, owned: Partial<Record<AttackModifierId, number>> = {}): TowerBuy {
  const byType: Partial<Record<AttackModifierId, number>> = { ...owned };
  let left = hash;
  let spent = 0;
  let towers = 0;
  for (let guard = 0; guard < 2000; guard++) {
    let best: AttackModifierId | null = null;
    let bestCost = Infinity;
    for (const id of IMPLEMENTED_ATTACK_MODIFIER_IDS) {
      const c = getTowerTypeCost(id, byType[id] ?? 0);
      if (c < bestCost) {
        bestCost = c;
        best = id;
      }
    }
    if (!best || bestCost > left) break;
    left -= bestCost;
    spent += bestCost;
    towers++;
    byType[best] = (byType[best] ?? 0) + 1;
  }
  return { towers, hashSpent: spent, hashLeft: left, byType };
}

/** Potential DPS from a pool of hash: every tower it can buy, at base stats. */
export function getPotentialDpsFromHash(
  hash: number,
  others = 0,
  maxTowers = Infinity,
): { towers: number; dps: number; singleTargetDps: number } {
  const towers = Math.min(maxTowers, buyTowersWithHash(hash).towers);
  const single = towers * getBaseTowerDps();
  return { towers, dps: single * getMixedTypeDpsFactor(others), singleTargetDps: single };
}

// ---------- Max hash ----------

export interface HashBudgetRow {
  wave: number;
  /** Hash produced this wave with the best setup owned so far. */
  hashIncome: number;
  /** Upkeep for the towers owned at level 1 (levels are not counted). */
  upkeep: number;
  /** Hash held at the start of this wave (starting hash + all income so far − upkeep). */
  hashTotal: number;
  towers: number;
  potentialDps: number;
  singleTargetDps: number;
  fiat: number;
  setup: string;
}

function upgradeOptions(econ: EconomyState) {
  const opts: { kind: 'hw' | 'power' | 'storage'; cost: number; apply: (e: EconomyState) => void }[] = [];
  const hi = MINING_HARDWARE_ORDER.indexOf(econ.miningHardware);
  if (hi >= 0 && hi < MINING_HARDWARE_ORDER.length - 1) {
    const next = MINING_HARDWARE_ORDER[hi + 1];
    opts.push({ kind: 'hw', cost: MINING_HARDWARE[next].upgradeCostFiat, apply: (e) => (e.miningHardware = next) });
  }
  const pi = POWER_SOURCE_ORDER.indexOf(econ.powerSource);
  if (pi >= 0 && pi < POWER_SOURCE_ORDER.length - 1) {
    const next = POWER_SOURCE_ORDER[pi + 1];
    opts.push({ kind: 'power', cost: POWER_SOURCES[next].upgradeCostFiat, apply: (e) => (e.powerSource = next) });
  }
  if (econ.storageLevel < STORAGE_TIERS.length) {
    const next = STORAGE_TIERS[econ.storageLevel];
    opts.push({ kind: 'storage', cost: next.upgradeCostFiat, apply: (e) => (e.storageLevel = next.level) });
  }
  return opts;
}

function maxCap(e: EconomyState): void {
  const storage = STORAGE_TIERS[Math.max(0, Math.min(STORAGE_TIERS.length - 1, e.storageLevel - 1))];
  e.energyUseCapPerWave = storage.maxDischargePerWave;
  e.idleHashSellRatio = 0;
}

/**
 * Best-case hash per wave. Every wave: use all the energy the battery can discharge,
 * then put fiat into whichever upgrade gives the most extra hash per fiat.
 * `fiatPerWave[i]` is fiat earned in wave i+1 (coin sold at the start price).
 */
export function computeMaxHashBudget(
  waves: number,
  fiatPerWave: number[] = [],
  others = 0,
  /** Useful tower slots per wave (cells within range of the path). */
  maxTowersPerWave: number[] = [],
): HashBudgetRow[] {
  const econ = createInitialEconomyState();
  maxCap(econ);
  let hashTotal = ECONOMY_CONFIG.startingHash;
  const rows: HashBudgetRow[] = [];
  for (let w = 1; w <= waves; w++) {
    // Spend fiat on upgrades between waves, best hash gain per fiat first.
    for (let guard = 0; guard < 10; guard++) {
      const base = computeWaveProductionPreview(econ).hashProduced;
      let best: { gain: number; apply: (e: EconomyState) => void; cost: number } | null = null;
      for (const o of upgradeOptions(econ)) {
        if (o.cost > econ.fiat) continue;
        const trial = { ...econ };
        o.apply(trial);
        maxCap(trial);
        const gain = computeWaveProductionPreview(trial).hashProduced - base;
        const bill = POWER_SOURCES[trial.powerSource].fiatCostPerWave - POWER_SOURCES[econ.powerSource].fiatCostPerWave;
        if (gain <= 0 || bill > econ.fiat - o.cost) continue;
        const score = gain / Math.max(1, o.cost);
        if (!best || score > best.gain / Math.max(1, best.cost)) best = { gain, apply: o.apply, cost: o.cost };
      }
      if (!best) break;
      econ.fiat -= best.cost;
      best.apply(econ);
      maxCap(econ);
    }

    const prev = computeWaveProductionPreview(econ);
    const generated = Math.min(prev.storageCapacity, econ.energy + prev.energyGenerated);
    econ.energy = Math.max(0, generated - prev.energyAllocated);
    econ.fiat = Math.max(0, econ.fiat + (fiatPerWave[w - 1] ?? 0) - prev.energyBillFiat);

    // Towers for this wave are bought with the hash held before it starts.
    const pot = getPotentialDpsFromHash(hashTotal, others, maxTowersPerWave[w - 1] ?? Infinity);
    const upkeep = pot.towers * TOWER_UPKEEP_CONFIG.baseHashPerWave;
    const hashAtStart = hashTotal;
    hashTotal += prev.hashProduced - upkeep;
    rows.push({
      wave: w,
      hashIncome: prev.hashProduced,
      upkeep,
      hashTotal: hashAtStart,
      towers: pot.towers,
      potentialDps: pot.dps,
      singleTargetDps: pot.singleTargetDps,
      fiat: econ.fiat,
      setup: `${MINING_HARDWARE[econ.miningHardware].name} / ${POWER_SOURCES[econ.powerSource].name} / battery ${econ.storageLevel}`,
    });
  }
  return rows;
}

// ---------- Wave balance ----------

export interface WaveBalanceRow {
  wave: number;
  maxHash: number;
  hashIncome: number;
  towers: number;
  potentialDps: number;
  /** Seconds the towers can fire at this wave (creeps in range). */
  busySec: number;
  potentialDamage: number;
  waveEhp: number;
  /** Actual pressure: wave EHP / potential damage. */
  pressure: number;
  targetPressure: number;
  /** Wave baseline HP that would hit the target pressure. */
  targetBaseHp: number;
  currentBaseHp: number;
  setup: string;
}

/**
 * Compares every wave's EHP with what the max hash budget can kill, and gives
 * the creep HP that would hit the difficulty's target pressure.
 */
export function computeWaveBalance(
  waves: number,
  difficulty: DifficultyPresetId = 'standard',
  readoutOpt: Omit<ReadoutOptions, 'waves'> = { killRate: 1, botKillRate: 0.7, seed: 1 },
  readouts?: WaveReadout[],
): WaveBalanceRow[] {
  const r = readouts && readouts.length >= waves ? readouts : computeReadouts({ ...readoutOpt, waves });
  const others = Math.max(0, Math.min(6, getStreamDensity() * 2 * BASE_TOWER_CONFIG.baseRangeHex - 1));
  const budget = computeMaxHashBudget(
    waves,
    // All coin the player earns is sold for fiat at the starting price.
    r.map((x) => x.coinExpected * ECONOMY_CONFIG.startingCoinPrice),
    others,
    r.map((x) => getUsefulTowerSlots(x.pathCells)),
  );
  const hpMult = getDifficultyHpMultiplier(DIFFICULTY_PRESETS[difficulty]);
  return budget.map((b, i) => {
    const w = r[i];
    // Towers only fire while creeps are in their range.
    const busySec = Math.min(w.waveSec, w.creeps * w.killWindowSec);
    const potentialDamage = b.potentialDps * busySec;
    const waveEhp = w.totalEhp * hpMult;
    const pressure = potentialDamage > 0 ? waveEhp / potentialDamage : Infinity;
    const target = getWavePressureTarget(difficulty, b.wave);
    const currentBaseHp = getWaveBaselineHp(b.wave);
    // EHP scales linearly with HP. Result is the shared baseline (before the difficulty multiplier).
    const targetBaseHp = pressure > 0 && Number.isFinite(pressure) ? currentBaseHp * (target / pressure) : currentBaseHp;
    return {
      wave: b.wave,
      maxHash: b.hashTotal,
      hashIncome: b.hashIncome,
      towers: b.towers,
      potentialDps: b.potentialDps,
      busySec,
      potentialDamage,
      waveEhp,
      pressure,
      targetPressure: target,
      targetBaseHp,
      currentBaseHp,
      setup: b.setup,
    };
  });
}

export interface HpCurveFit {
  baseHp: number;
  /** Growth per wave up to the knee. */
  growth: number;
  kneeWave: number;
  /** Growth per wave after the knee. */
  lateGrowth: number;
  /** RMS error in log HP (0.1 ≈ 10% off on average). */
  rmsLogError: number;
}

/** Solves a 3x3 linear system (Cramer's rule). */
function solve3(m: number[][], v: number[]): number[] | null {
  const det = (a: number[][]) =>
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
    a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
    a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const d = det(m);
  if (Math.abs(d) < 1e-12) return null;
  return [0, 1, 2].map((c) => det(m.map((row, r) => row.map((x, j) => (j === c ? v[r] : x)))) / d);
}

/**
 * Fits the two-phase creep HP curve (base HP, early growth, knee wave, late growth)
 * to the target HP for each wave: least squares on log HP, best knee by search.
 * Growth is kept at 1 or above so HP never shrinks.
 */
export function fitHpCurve(rows: WaveBalanceRow[], from = BALANCE_CONFIG.fitFromWave, to = BALANCE_CONFIG.fitToWave): HpCurveFit {
  const pts = rows
    .filter((r) => r.wave >= from && r.wave <= to && r.targetBaseHp > 0 && Number.isFinite(r.targetBaseHp))
    .map((r) => ({ x: Math.max(0, r.wave - Math.max(1, WAVE_CONFIG.hpFlatWaves)), y: Math.log(r.targetBaseHp) }));
  const fallback: HpCurveFit = {
    baseHp: WAVE_CONFIG.baseEnemyHp,
    growth: WAVE_CONFIG.hpGrowthPerWave,
    kneeWave: WAVE_CONFIG.hpKneeWave,
    lateGrowth: WAVE_CONFIG.hpLateGrowthPerWave,
    rmsLogError: 0,
  };
  if (pts.length < 3) return fallback;
  const rms = (a: number, g1: number, g2: number, k: number) =>
    Math.sqrt(pts.reduce((e, p) => e + (a + g1 * Math.min(p.x, k) + g2 * Math.max(0, p.x - k) - p.y) ** 2, 0) / pts.length);
  let best: HpCurveFit | null = null;
  const maxX = pts[pts.length - 1].x;
  for (let k = pts[0].x + 1; k <= maxX; k++) {
    // Features: 1, min(x,k), max(0,x-k)
    const f = pts.map((p) => [1, Math.min(p.x, k), Math.max(0, p.x - k)]);
    const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => f.reduce((s2, r) => s2 + r[i] * r[j], 0)));
    const v = [0, 1, 2].map((i) => f.reduce((s2, r, n) => s2 + r[i] * pts[n].y, 0));
    const sol = solve3(m, v);
    if (!sol) continue;
    let [a, g1, g2] = sol;
    g1 = Math.max(0, g1);
    g2 = Math.max(0, g2);
    const err = rms(a, g1, g2, k);
    if (!best || err < best.rmsLogError) {
      best = { baseHp: Math.exp(a), growth: Math.exp(g1), kneeWave: k + Math.max(1, WAVE_CONFIG.hpFlatWaves), lateGrowth: Math.exp(g2), rmsLogError: err };
    }
  }
  return best ?? fallback;
}
