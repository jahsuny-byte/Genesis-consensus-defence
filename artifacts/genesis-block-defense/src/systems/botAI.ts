import { getPlantUpgradeOptions, highestPlantIdx, plantUpgradeCost, powerBuildCost } from './power';
import { BOT_CONFIG } from '@/data/tuning';
import { BASE_TOWER_CONFIG } from '@/data/towers';
import { hexDistance, hexKey, type HexCoord } from '@/core/hex';
import { getTileCellsOf } from './tileGen';
import type { SeededRng } from '@/core/rng';
import type { GameEngine } from '@/core/state';
import {
  MINING_HARDWARE,
  MINING_HARDWARE_ORDER,
  POWER_SOURCES,
  POWER_SOURCE_ORDER,
} from '@/data/economy';
import { getMarketDepth, getCyclePhase } from '@/systems/market';
import { IMPLEMENTED_ATTACK_MODIFIER_IDS, type AttackModifierId } from '@/data/modifiers';

/**
 * How a bot spends its hash: miners keep skills off, defenders run every skill they can,
 * mixed bots mine until they leak, then switch skills on.
 */
export type BotStyle = 'miner' | 'defender' | 'mixed';
export const BOT_STYLES: BotStyle[] = ['miner', 'defender', 'mixed'];

/** Simple bot personality. Tune freely. */
export interface BotPersonality {
  favorite: AttackModifierId;
  /** Chance each new tower is the favorite type. */
  favoriteChance: number;
  /** Max towers placed per round. */
  towersPerRound: number;
  /** Fraction of coin sold for fiat each round. */
  sellRatio: number;
  /** Fiat kept in reserve before buying upgrades. */
  fiatReserve: number;
  /** Most rig upgrades bought in one round (1 if unset). */
  upgradesPerRound?: number;
  style: BotStyle;
}

export function createBotPersonality(rng: SeededRng): BotPersonality {
  return {
    favorite: rng.pick(IMPLEMENTED_ATTACK_MODIFIER_IDS),
    favoriteChance: 0.55 + rng.next() * 0.35,
    towersPerRound: rng.int(BOT_CONFIG.towersPerRoundMin, Math.max(BOT_CONFIG.towersPerRoundMin, BOT_CONFIG.towersPerRoundMax)),
    sellRatio: 0.1 + rng.next() * 0.25,
    fiatReserve: 30 + rng.int(0, 60),
    style: rng.pick(BOT_STYLES),
  };
}

/** Runs a bot's between-round turn: banners, economy, then towers. */
export function botPrepareRound(engine: GameEngine, p: BotPersonality, rng: SeededRng): void {
  resolveEventBanners(engine, rng);
  manageEconomy(engine, p);
  buildTowers(engine, p, rng);
  powerBrownedTiles(engine);
  upgradeTiers(engine, p);
  resolveEventBanners(engine, rng);
  usePowerBuildings(engine, p);
  setSkillPlan(engine, p);
}

/** One plant upgrade a round, one battery on the busiest tile, and an overclock when it helps this style. */
function usePowerBuildings(engine: GameEngine, p: BotPersonality): void {
  const s = engine.state;
  const econ = s.economy;
  const plants = econ.powerBuildings.filter((b) => b.kind === 'plant' && !b.upgrade);
  const next = plants.find((b) => econ.fiat - plantUpgradeCost(b.plant ?? 'solar') >= p.fiatReserve * 2);
  if (next) {
    const options = getPlantUpgradeOptions(next.plant ?? 'solar');
    engine.upgradePlant(next.id, p.style === 'miner' ? options[0] : options[1]);
  }
  const battery = econ.powerBuildings.find((b) => b.kind === 'battery');
  if (!battery) {
    const count = new Map<string, number>();
    for (const t of s.towers) {
      const tile = s.tiles.find((x) => !x.isBase && getTileCellsOf(x).some((c) => c.q === t.q && c.r === t.r));
      if (tile) count.set(tile.id, (count.get(tile.id) ?? 0) + 1);
    }
    const busiest = [...count].sort((a, b) => b[1] - a[1])[0];
    const sel = { kind: 'battery', batteryLevel: 1 } as const;
    if (busiest && busiest[1] >= 3 && econ.fiat - powerBuildCost(sel) >= p.fiatReserve) {
      const cell = pickPowerCell(engine, busiest[0]);
      if (cell) engine.placePowerBuilding(cell, sel);
    }
  } else if (p.style === 'miner' || s.waveLeaks > s.waveOriginals * MIXED_LEAK_LIMIT) {
    engine.overclockBattery(battery.id);
  }
}

/** Leak share of a wave above which a mixed bot turns its skills on. */
const MIXED_LEAK_LIMIT = 0.05;

function setSkillPlan(engine: GameEngine, p: BotPersonality): void {
  const s = engine.state;
  const leaking = s.waveLeaks > s.waveOriginals * MIXED_LEAK_LIMIT;
  const mode = p.style === 'defender' || (p.style === 'mixed' && leaking) ? 'auto' : 'always_off';
  for (const t of s.towers) t.slots.forEach((slot, i) => {
    if (slot.kind === 'skill' && (slot.mode ?? 'auto') !== mode) engine.setSkillMode(t.id, i, mode);
  });
}

/** Upgrades rigs (lowest tier first, then highest level) while fiat stays above the reserve. */
function upgradeTiers(engine: GameEngine, p: BotPersonality): void {
  for (let n = 0; n < (p.upgradesPerRound ?? 1); n++) {
    const next = [...engine.state.towers]
      .sort((a, b) => (a.tier ?? 1) - (b.tier ?? 1) || b.level - a.level)
      .find((t) => engine.getTierUpgradeCost(t) !== null);
    if (!next || engine.state.economy.fiat - engine.getTierUpgradeCost(next)! < p.fiatReserve) return;
    engine.upgradeTowerTier(next.id);
    powerBrownedTiles(engine);
  }
}

/** (Retired) Merges the first eligible pair of rigs when hash covers the merge. */
export function mergeTowers(engine: GameEngine): void {
  if (engine.state.economy.hash < engine.getMergeCost()) return;
  const rigs = engine.state.towers.filter((t) => (t.tier ?? 1) === 1);
  for (const a of rigs) {
    for (const b of rigs) {
      if (a.id >= b.id) continue;
      if (!engine.getMergeBlocker(a, b)) {
        const [target, other] = a.level >= b.level ? [a, b] : [b, a];
        engine.mergeTowers(target.id, other.id);
        return;
      }
    }
  }
}

/** Picks which frontier tile the bot reveals. */
export function botPickFrontier(engine: GameEngine, rng: SeededRng): string | null {
  const f = engine.state.frontier;
  if (f.length === 0) return null;
  return rng.pick(f).id;
}

function resolveEventBanners(engine: GameEngine, rng: SeededRng): void {
  const towers = engine.state.towers;
  if (towers.length === 0) return;
  for (const token of [...engine.state.unassignedBanners]) {
    const eligible = towers.filter(
      (t) => !token.allowedTowerTypes || token.allowedTowerTypes.includes(t.towerType),
    );
    if (eligible.length === 0) continue;
    const tower = rng.pick(eligible);
    const offer = engine.openBannerToken(token.id, tower.id);
    if (offer && offer.cards.length > 0) engine.selectBannerCard(rng.pick(offer.cards).id);
    else engine.dismissBanner();
  }
  // Level-up banners left waiting (towers default to auto-pick, but be safe).
  for (const tower of towers) {
    let guard = 0;
    while (tower.assignedBanners.length > 0 && guard++ < 6) {
      const offer = engine.openTowerBanner(tower.id);
      if (!offer || offer.cards.length === 0) break;
      engine.selectBannerCard(rng.pick(offer.cards).id);
    }
  }
}

/** Every tile needs its own power: put the cheapest plant on any tile with browned-out towers. */
function powerBrownedTiles(engine: GameEngine): void {
  engine.updatePowerShares();
  const econ = engine.state.economy;
  const done = new Set<string>();
  for (const t of engine.state.towers) {
    if ((t.powerShare ?? 1) >= 1) continue;
    const tile = engine.state.tiles.find((x) => !x.isBase && getTileCellsOf(x).some((c) => c.q === t.q && c.r === t.r));
    if (!tile || done.has(tile.id)) continue;
    done.add(tile.id);
    if (econ.fiat < powerBuildCost({ kind: 'plant', plant: 'solar' })) return;
    const cell = pickPowerCell(engine, tile.id);
    if (cell) engine.placePowerBuilding(cell, { kind: 'plant', plant: 'solar' });
  }
}

function manageEconomy(engine: GameEngine, p: BotPersonality): void {
  powerBrownedTiles(engine);
  const econ = engine.state.economy;
  // Sell into strength, hold through weakness, unless fiat is short.
  const phase = getCyclePhase(engine.getSendWave());
  const mood = phase === 'Peak' ? 1.8 : phase === 'Bull' ? 1.2 : phase === 'Bear' ? 0.6 : 0.3;
  const short = econ.fiat < p.fiatReserve ? 1.5 : 1;
  // Liquidity: never sell more than the market can absorb within a set price drop.
  // Constant-product pool: price after = p (C / (C + s))^2, so s <= C (1 / sqrt(1 - d) - 1).
  engine.refreshMarket();
  const d = short > 1 ? BOT_CONFIG.maxSaleDropShort : BOT_CONFIG.maxSaleDrop;
  const depth = getMarketDepth(econ.market);
  const perSale = depth * (1 / Math.sqrt(1 - d) - 1);
  // And keep the round's total drop (everyone's sales) small,
  // so bots don't crash the price unless they are short of fiat.
  const floor = econ.market.roundOpenPrice * (1 - (short > 1 ? BOT_CONFIG.maxSaleDropShort : BOT_CONFIG.maxRoundDrop));
  const room = econ.coinPrice > floor && floor > 0 ? depth * (Math.sqrt(econ.coinPrice / floor) - 1) : 0;
  const absorb = Math.min(perSale, room);
  const want = econ.coin * Math.min(0.9, p.sellRatio * mood * short);
  if (econ.coin > 0.2) engine.sellCoinAmount(Math.min(want, absorb));
  const nextPower = POWER_SOURCE_ORDER[highestPlantIdx(econ.powerBuildings, econ.powerSource) + 1];
  if (nextPower && econ.fiat - powerBuildCost({ kind: 'plant', plant: nextPower }) >= p.fiatReserve) {
    const cell = pickPowerCell(engine);
    if (cell) engine.placePowerBuilding(cell, { kind: 'plant', plant: nextPower });
  }
}

/** Power goes on the open cell farthest from the creep routes (worst tower cell). */
function pickPowerCell(engine: GameEngine, onlyTileId?: string): HexCoord | null {
  const pathCells: HexCoord[] = [];
  for (const t of engine.state.tiles) if (!t.isBase) for (const path of t.paths) pathCells.push(...path);
  let best: HexCoord | null = null;
  let bestD = -1;
  for (const t of engine.state.tiles) {
    if (t.isBase) continue;
    if (onlyTileId && t.id !== onlyTileId) continue;
    for (const cell of getTileCellsOf(t)) {
      if (!engine.canPlacePowerAt(cell)) continue;
      let d = Infinity;
      for (const pc of pathCells) d = Math.min(d, hexDistance(pc, cell));
      if (d > bestD) { bestD = d; best = cell; }
    }
  }
  return best;
}

function buildTowers(engine: GameEngine, p: BotPersonality, rng: SeededRng): void {
  const tiles = engine.state.tiles.filter((t) => !t.isBase);
  const pathCells: HexCoord[] = [];
  for (const t of tiles) {
    for (const path of t.paths) pathCells.push(...path);
  }
  if (pathCells.length === 0) return;

  for (let placed = 0; placed < p.towersPerRound; placed++) {
    const type: AttackModifierId = rng.chance(p.favoriteChance)
      ? p.favorite
      : rng.pick(IMPLEMENTED_ATTACK_MODIFIER_IDS);
    const cost = engine.getNextTowerCost(type);
    if (engine.state.economy.fiat < cost) return;

    // Score buildable cells by path coverage, favoring cells near the mempool
    // (towers that kill early sign first).
    let best: { cell: HexCoord; score: number } | null = null;
    const coverRadius = Math.max(1, Math.floor(BASE_TOWER_CONFIG.baseRangeHex));
    const seen = new Set<string>();
    for (const t of tiles) {
      for (const cell of getTileCellsOf(t)) {
        const k = hexKey(cell);
        if (seen.has(k)) continue;
        seen.add(k);
        if (!engine.canPlaceTowerAt(cell)) continue;
        let cover = 0;
        for (const pc of pathCells) if (hexDistance(pc, cell) <= coverRadius) cover += 1;
        if (cover === 0) continue;
        const nearCenter = 1 / (1 + hexDistance(cell, { q: 0, r: 0 }) / 10);
        const score = cover + nearCenter * 4 + rng.next();
        if (!best || score > best.score) best = { cell, score };
      }
    }
    if (!best) return;
    const tower = engine.placeTower(best.cell, type);
    if (!tower) return;
    engine.setTowerAutoPickFallback(tower.id, 'random');
  }
}
