/**
 * Placement-based difficulty check: plays real waves on a solo board with towers
 * placed well (most path coverage) or poorly (least coverage that still reaches
 * the path), and reports leaks. Used to tune the wave ramp.
 */
import { GameEngine } from '@/core/state';
import { hexDistance, hexKey, type HexCoord } from '@/core/hex';
import { getTileCellsOf } from '@/systems/tileGen';
import { computeRoutes, goalTile } from '@/systems/board';
const isMempool = (c: HexCoord) => hexDistance(c, { q: 0, r: 0 }) <= TRI_SIDE;
import { TRI_SIDE } from '@/core/tri';
import { ATTACK_MODIFIERS, type AttackModifierId } from '@/data/modifiers';
import { BASE_TOWER_CONFIG } from '@/data/towers';

export type Placement = 'well' | 'poor';

export interface PlacementPlan {
  /** Towers to place on each wave (index 0 = wave 1). Missing = 0. */
  towersPerWave: number[];
  placement: Placement;
  /** Tower types, cycled. */
  types: AttackModifierId[];
  /** Give unlimited hash (difficulty only) instead of the real economy. */
  freeHash?: boolean;
}

export interface PlacementWaveResult {
  wave: number;
  towers: number;
  originals: number;
  signatures: number;
  leaks: number;
  /** Towers wanted but not affordable with real hash. */
  unaffordable: number;
}

function coverRadius(type: AttackModifierId): number {
  const bonus = ATTACK_MODIFIERS[type]?.params.longRangeBonusHex ?? 0;
  return Math.max(1, Math.floor(BASE_TOWER_CONFIG.baseRangeHex + bonus));
}

/** Path coverage of every buildable cell for a tower type. */
export function scoreCells(engine: GameEngine, type: AttackModifierId): { cell: HexCoord; cover: number }[] {
  const tiles = engine.state.tiles.filter((t) => !t.isBase);
  const pathCells: HexCoord[] = [];
  for (const t of tiles) for (const p of t.paths) pathCells.push(...p);
  const pathKeys = new Set(pathCells.map(hexKey));
  const blocked = engine.blockedKeys();
  const r = coverRadius(type);
  // Building on the route reroutes creeps; score against the route the tower would make.
  const goal = goalTile(engine.state.tiles, engine.state.activeWaveTileId);
  const routeAfter = (cell: HexCoord): HexCoord[] => {
    if (!pathKeys.has(hexKey(cell))) return pathCells;
    const next = new Set(blocked);
    next.add(hexKey(cell));
    return computeRoutes(engine.state.tiles, goal, next).flat().filter((c) => !isMempool(c));
  };
  // Most routes leave the mempool through the first tile, so cover there counts double.
  const first = engine.state.tiles.find((t) => !t.isBase && engine.state.tiles.find((p) => p.id === t.parentTileId)?.isBase);
  const firstKeys = new Set(first ? getTileCellsOf(first).map(hexKey) : []);
  const out: { cell: HexCoord; cover: number }[] = [];
  const seen = new Set<string>();
  for (const t of engine.state.tiles) {
    for (const cell of getTileCellsOf(t)) {
      const k = hexKey(cell);
      if (seen.has(k)) continue;
      seen.add(k);
      if (!engine.canPlaceTowerAt(cell)) continue;
      let cover = 0;
      for (const pc of routeAfter(cell)) if (hexDistance(pc, cell) <= r) cover += firstKeys.has(hexKey(pc)) ? 2 : 1;
      if (cover > 0) out.push({ cell, cover });
    }
  }
  return out;
}

function pickCell(engine: GameEngine, type: AttackModifierId, placement: Placement): HexCoord | null {
  const cells = scoreCells(engine, type);
  if (cells.length === 0) return null;
  // Ties: prefer cells nearer the mempool (deterministic).
  // Poor = about half the best coverage (the worst cell touches one path cell
  // and barely fires, which is no placement at all).
  const d = (c: HexCoord) => hexDistance(c, { q: 0, r: 0 });
  const best = Math.max(...cells.map((c) => c.cover));
  const target = placement === 'well' ? best : Math.max(1, Math.floor(best / 2));
  cells.sort((a, b) => Math.abs(a.cover - target) - Math.abs(b.cover - target) || a.cover - b.cover || d(a.cell) - d(b.cell) || a.cell.q - b.cell.q || a.cell.r - b.cell.r);
  return cells[0].cell;
}

function resolveBanners(engine: GameEngine): void {
  const towers = engine.state.towers;
  if (towers.length === 0) return;
  for (const token of [...engine.state.unassignedBanners]) {
    const t = towers.find((x) => !token.allowedTowerTypes || token.allowedTowerTypes.includes(x.towerType));
    if (!t) continue;
    const offer = engine.openBannerToken(token.id, t.id);
    if (offer && offer.cards.length > 0) engine.selectBannerCard(offer.cards[0].id);
    else engine.dismissBanner();
  }
  for (const tower of towers) {
    let guard = 0;
    while (tower.assignedBanners.length > 0 && guard++ < 6) {
      const offer = engine.openTowerBanner(tower.id);
      if (!offer || offer.cards.length === 0) break;
      engine.selectBannerCard(offer.cards[0].id);
    }
  }
}

export function runPlacementPlan(seed: number, waves: number, plan: PlacementPlan): PlacementWaveResult[] {
  const engine = new GameEngine(seed);
  // Wave counters reset when the wave settles; keep the peak seen this wave.
  const peak = { leaks: 0, signatures: 0, originals: 0 };
  for (const key of ['waveLeaks', 'waveSignatures', 'waveOriginals'] as const) {
    let v = engine.state[key];
    const pk = key === 'waveLeaks' ? 'leaks' : key === 'waveSignatures' ? 'signatures' : 'originals';
    Object.defineProperty(engine.state, key, {
      get: () => v,
      set: (n: number) => {
        v = n;
        if (n > peak[pk]) peak[pk] = n;
      },
      configurable: true,
      enumerable: true,
    });
  }
  const out: PlacementWaveResult[] = [];
  let typeIdx = 0;
  for (let w = 1; w <= waves; w++) {
    if (engine.state.phase === 'game_over') break;
    resolveBanners(engine);
    peak.leaks = 0;
    peak.signatures = 0;
    peak.originals = 0;
    const f = engine.state.frontier[0];
    if (!f || !engine.revealFrontierTile(f.id)) break;
    // Place this wave's towers as the tile opens (creeps start at the mempool).
    let unaffordable = 0;
    const want = plan.towersPerWave[w - 1] ?? 0;
    for (let k = 0; k < want; k++) {
      const type = plan.types[typeIdx % plan.types.length];
      const cost = engine.getNextTowerCost(type);
      if (plan.freeHash) engine.state.economy.hash = Math.max(engine.state.economy.hash, cost);
      if (engine.state.economy.hash < cost) {
        unaffordable++;
        continue;
      }
      const cell = pickCell(engine, type, plan.placement);
      if (!cell) break;
      const t = engine.placeTower(cell, type);
      if (t) {
        engine.setTowerAutoPickFallback(t.id, 'random');
        typeIdx++;
      }
    }
    let guard = 0;
    while (engine.state.phase === 'wave_active' && guard++ < 60 * 900) engine.step(1 / 60);
    out.push({
      wave: w,
      towers: engine.state.towers.length,
      originals: peak.originals,
      signatures: peak.signatures,
      leaks: peak.leaks,
      unaffordable,
    });
  }
  return out;
}
