import {
  HEX_SIZE,
  hexDistance,
  hexEquals,
  hexKey,
  hexNeighbors,
  type HexCoord,
} from '@/core/hex';
import type { SeededRng } from '@/core/rng';
import {
  FIRST_TRI,
  MEMPOOL_CELLS,
  TRI_SIDE,
  cellToTri,
  isMempoolTri,
  isTriInWedge,
  triAnchor,
  triBorderCells,
  triCells,
  triCentroid,
  triEquals,
  triKey,
  triNeighbors,
  trisShareSide,
  type TriId,
} from '@/core/tri';
import { CENTER_BIAS, CURL_RULE, getBreakawayChance, getDeadEndChance } from '@/data/tileBias';
import { getPathLengthRewardMultiplier, getWaveEntranceCount } from '@/data/waves';
import { bfsPath, generateObstacles, openCells, routeTile } from './maze';

export interface TileModifier {
  id: string;
  label: string;
  rewardMultiplier: number;
  enemyHpMultiplier: number;
}

export interface TileData {
  id: string;
  index: number; // 0 = base, 1+ = revealed tiles
  /** Anchor cell: the mempool center for the base, the cell nearest the centroid otherwise. */
  center: HexCoord;
  /** Triangle this tile occupies (null for the base / mempool). */
  tri: TriId | null;
  parentTileId: string | null;
  parentDirectionIdx: number | null; // side index (0..2) from parent to this tile
  isBase: boolean;
  entrances: HexCoord[];
  /** Side index (0..2, see triNeighbors) for each entrance on this tile. */
  entranceDirs: number[];
  exit: HexCoord | null; // edge cell connecting toward parent tile
  paths: HexCoord[][]; // one path per entrance -> exit
  pathLength: number; // primary path length
  /** Cells on the current creep routes (recomputed whenever buildings change). */
  pathCellKeys: string[];
  /** Rock cells: never walkable or buildable. */
  obstacleKeys?: string[];
  rewardMultiplier: number;
  modifier: TileModifier | null;
  waveNumber: number; // wave that spawned on this tile
  /** True if this tile's direction was pulled toward the mempool; false if it broke away. */
  centerBiased?: boolean;
  /** True if this tile has no free in-wedge side to grow from (a dead-end pocket). */
  deadEnd?: boolean;
}

export interface TileGenerationOverrides {
  entranceCount?: number | null;
  pathLength?: number | null;
}

export interface FrontierCandidate {
  id: string;
  center: HexCoord;
  parentTileId: string;
  directionIdx: number;
  /** Pre-generated tile data so previewing stats (when >50% blocks found) matches exactly what gets revealed. */
  previewTile: TileData;
  /** Set when the frontier backed up out of a dead end: the parent with its new exit. */
  parentPatch?: TileData;
}

const TILE_MODIFIER_POOL: TileModifier[] = [
  { id: 'standard', label: 'Standard Sector', rewardMultiplier: 1.0, enemyHpMultiplier: 1.0 },
  { id: 'rich_vein', label: 'Rich Mempool (+20% Coin)', rewardMultiplier: 1.2, enemyHpMultiplier: 1.05 },
  { id: 'congested', label: 'High Fee Zone (+30% Coin, +15% HP)', rewardMultiplier: 1.3, enemyHpMultiplier: 1.15 },
  { id: 'clean_routing', label: 'Low Latency (-10% HP)', rewardMultiplier: 0.95, enemyHpMultiplier: 0.9 },
];

const MEMPOOL_TRI: TriId = { i: 0, j: 0, up: true };
const NO_FOREIGN: ReadonlySet<string> = new Set<string>();
/** Triangle height in pixels, the unit for the center bias. */
const TRI_STEP_PX = TRI_SIDE * HEX_SIZE * 1.5;


/** All cells of a tile (the mempool hexagon for the base). */
export function getTileCellsOf(tile: TileData): HexCoord[] {
  if (tile.isBase || !tile.tri) return MEMPOOL_CELLS;
  return triCells(tile.tri);
}

/** Side-sharing triangles of a tile, indexed by side. The base only opens onto FIRST_TRI. */
export function tileNeighborTris(tile: TileData): TriId[] {
  if (tile.isBase || !tile.tri) return [FIRST_TRI];
  return triNeighbors(tile.tri);
}

function tileTri(tile: TileData): TriId {
  return tile.isBase || !tile.tri ? MEMPOOL_TRI : tile.tri;
}

/**
 * True if `h` is adjacent to a path cell of another tile, other than the single
 * allowed link cell (the old tile's entrance that the new exit connects to).
 */
function touchesForeign(
  h: HexCoord,
  foreign: ReadonlySet<string>,
  allowed: HexCoord | null,
): boolean {
  if (foreign.size === 0) return false;
  return hexNeighbors(h).some(
    (n) => foreign.has(hexKey(n)) && !(allowed && hexEquals(n, allowed)),
  );
}

/**
 * Closes every exit on `tile` except the one facing `keepDir`, so unused branches
 * don't dead-end into tiles revealed later. Freed cells become buildable.
 */
export function trimUnusedExits(tile: TileData, keepDir: number): TileData {
  if (tile.isBase) return tile;
  const i = tile.entranceDirs.indexOf(keepDir);
  if (i < 0 || tile.entranceDirs.length <= 1) return tile;
  const path = tile.paths[i] ?? tile.paths[0];
  return {
    ...tile,
    entrances: [tile.entrances[i]],
    entranceDirs: [keepDir],
    paths: [path],
    pathCellKeys: Array.from(new Set(path.map((c) => hexKey(c)))),
  };
}

function middleOf<T>(arr: T[]): T {
  return arr[Math.floor(arr.length / 2)];
}

/**
 * Opens a new exit on `tile` facing side `dir`. The new entrance is a border cell that
 * the tile's exit can still reach around rocks and `blocked` buildings; if rocks seal the
 * side, the rocks on the shortest way in are cleared.
 */
export function addExit(
  tile: TileData,
  dir: number,
  _allTiles: TileData[],
  _rng: SeededRng,
  blocked: ReadonlySet<string> = new Set(),
): TileData {
  const cells = getTileCellsOf(tile);
  const slot = tileNeighborTris(tile)[dir];
  const used = new Set([...(tile.exit ? [tile.exit] : []), ...tile.entrances].map(hexKey));
  const border = triBorderCells(tileTri(tile), slot).filter((c) => !used.has(hexKey(c)) && !blocked.has(hexKey(c)));
  const mid = (border.length - 1) / 2;
  const ordered = [...border].sort((a, b) => Math.abs(border.indexOf(a) - mid) - Math.abs(border.indexOf(b) - mid));
  const open = openCells(cells, tile.obstacleKeys, blocked);
  let obstacleKeys = [...(tile.obstacleKeys ?? [])];
  let entrance = ordered.find((c) => open.has(hexKey(c)) && tile.exit && bfsPath(open, c, tile.exit) !== null) ?? null;
  if (!entrance) {
    entrance = ordered[0] ?? triBorderCells(tileTri(tile), slot)[0];
    // Clear rocks along the shortest way in, ignoring rocks.
    const noRocks = openCells(cells, [], blocked);
    noRocks.add(hexKey(entrance));
    const way = tile.exit ? bfsPath(noRocks, entrance, tile.exit) : null;
    const clear = new Set((way ?? [entrance]).map(hexKey));
    obstacleKeys = obstacleKeys.filter((k) => !clear.has(k));
  }
  const next: TileData = {
    ...tile,
    entrances: [...tile.entrances, entrance],
    entranceDirs: [...tile.entranceDirs, dir],
    obstacleKeys,
  };
  return withRoutes(next, blocked);
}

/** Recomputes a tile's routes (shortest open path per entrance) around `blocked` cells. */
export function withRoutes(tile: TileData, blocked: ReadonlySet<string> = new Set()): TileData {
  if (tile.isBase || !tile.exit) return tile;
  const cells = getTileCellsOf(tile);
  let routes = routeTile(tile, cells, blocked);
  // Never strand a tile: if buildings cut a route (shouldn't happen), route around rocks only.
  if (routes.some((r) => r === null)) routes = routeTile(tile, cells, new Set());
  const paths = routes.map((r, i) => r ?? [tile.entrances[i], tile.exit!]);
  const keys = new Set<string>();
  for (const p of paths) for (const c of p) keys.add(hexKey(c));
  return { ...tile, paths, pathCellKeys: Array.from(keys) };
}

/** Creates the base tile (the mempool) at origin (0, 0). */
export function createBaseTile(): TileData {
  const center: HexCoord = { q: 0, r: 0 };
  return {
    id: 'tile-0',
    index: 0,
    center,
    tri: null,
    parentTileId: null,
    parentDirectionIdx: null,
    isBase: true,
    entrances: [],
    entranceDirs: [],
    exit: center,
    paths: [],
    pathLength: 0,
    pathCellKeys: [hexKey(center)],
    rewardMultiplier: 1,
    modifier: null,
    waveNumber: 0,
  };
}

/** Distance of a triangle from the mempool, in triangle heights. */
function triDistance(t: TriId): number {
  const c = triCentroid(t);
  return Math.hypot(c.x, c.y) / TRI_STEP_PX;
}

/**
 * Generates a full TileData attached to `parentTile` across its side `directionIdx`.
 *
 * `existingTiles` are all tiles already on the board; their paths may only be touched at
 * the single link between this tile's exit and the parent's entrance.
 */
export function generateTile(
  tileId: string,
  index: number,
  parentTile: TileData,
  directionIdx: number,
  waveNumber: number,
  rng: SeededRng,
  frontierQualityBonus: number = 0,
  overrides?: TileGenerationOverrides,
  existingTiles?: TileData[],
): TileData {
  const tri = tileNeighborTris(parentTile)[directionIdx] ?? FIRST_TRI;
  const cells = triCells(tri);
  const center = triAnchor(tri);
  const parentTri = tileTri(parentTile);

  // Path cells of every existing non-base tile
  const foreign = new Set<string>();
  for (const t of existingTiles ?? [parentTile]) {
    if (t.isBase) continue;
    for (const k of t.pathCellKeys) foreign.add(k);
  }

  // The parent's entrance cell that this tile's exit connects to (if any)
  const linkIdx = parentTile.entranceDirs.indexOf(directionIdx);
  const link: HexCoord | null = linkIdx >= 0 ? parentTile.entrances[linkIdx] : null;

  // Exit is on the border facing the parent; it must touch the parent's entrance.
  const borderToParent = triBorderCells(tri, parentTri);
  let exit = borderToParent.length > 0 ? middleOf(borderToParent) : cells[0];
  const exitOptions: HexCoord[] = [];
  if (link) {
    const adj = borderToParent.filter((c) => hexNeighbors(c).some((n) => hexEquals(n, link)));
    exitOptions.push(
      ...adj.filter((c) => !touchesForeign(c, foreign, link)),
      ...adj.filter((c) => touchesForeign(c, foreign, link)),
    );
    if (exitOptions.length > 0) exit = exitOptions[0];
  } else {
    // First tile: any mempool-facing cell, middle first.
    const mid = Math.floor(borderToParent.length / 2);
    exitOptions.push(...[...borderToParent].sort((a, b) =>
      Math.abs(borderToParent.indexOf(a) - mid) - Math.abs(borderToParent.indexOf(b) - mid)));
  }

  const neighbors = triNeighbors(tri);
  const occupied = new Set<string>([triKey(parentTri), triKey(tri), triKey(MEMPOOL_TRI)]);
  for (const t of existingTiles ?? []) occupied.add(triKey(tileTri(t)));
  const isFree = (n: TriId) => isTriInWedge(n) && !occupied.has(triKey(n));
  const outwardDirs = [0, 1, 2].filter((d) => !triEquals(neighbors[d], parentTri));

  // Strong pull toward the mempool, unless this tile breaks away. Mirror-image ties
  // are broken at random.
  const breakaway = rng.chance(getBreakawayChance(waveNumber));
  const bias = breakaway ? 0 : 1;
  const jitter = [rng.next(), rng.next(), rng.next()];
  const dirCost = (d: number): number => bias * CENTER_BIAS.weight * triDistance(neighbors[d]) + jitter[d] * 0.5;
  const freeAround = (slot: TriId): number => triNeighbors(slot).filter(isFree).length;
  // Steer around dead-end pockets unless this tile rolls the (wave-scaled) pocket chance.
  const allowPocket = rng.chance(getDeadEndChance(waveNumber));
  const slotCost = (d: number): number =>
    dirCost(d) + (!allowPocket && freeAround(neighbors[d]) === 0 ? 1000 : 0);

  let allowed = outwardDirs.filter((d) => isFree(neighbors[d]));
  // Boxed-in slots (no free side of their own) are only offered on a pocket roll.
  if (!allowPocket) {
    const open = allowed.filter((d) => freeAround(neighbors[d]) > 0);
    if (open.length > 0) allowed = open;
  }

  // Curl rule: exits on the tile before CURL_RULE.tileIndex lead to a slot that shares
  // at least CURL_RULE.minSharedSides sides with the player's tiles, when one exists.
  if (index === CURL_RULE.tileIndex - 1 && existingTiles) {
    const mine = [...existingTiles.filter((t) => !t.isBase && t.tri).map((t) => t.tri!), tri];
    const shared = (slot: TriId) => mine.filter((m) => trisShareSide(slot, m)).length;
    const curled = allowed.filter((d) => shared(neighbors[d]) >= CURL_RULE.minSharedSides);
    if (curled.length > 0) allowed = curled;
  }

  // Dead end: no free in-wedge side. Keep a single leak point, preferring a side that
  // isn't another tile; the frontier will back up to an older tile.
  const deadEnd = allowed.length === 0;
  let dirs: number[];
  if (deadEnd) {
    const fallback = [...outwardDirs].sort(
      (a, b) => Number(occupied.has(triKey(neighbors[a]))) - Number(occupied.has(triKey(neighbors[b]))),
    );
    dirs = fallback.slice(0, 1);
  } else {
    dirs = [...allowed].sort((a, b) => slotCost(a) - slotCost(b));
  }

  const requestedEntrances =
    overrides?.entranceCount != null
      ? Math.max(1, Math.min(2, Math.round(overrides.entranceCount)))
      : getWaveEntranceCount(waveNumber);
  const entranceCount = Math.max(1, Math.min(dirs.length, requestedEntrances));

  // Entrances: one per outward side used, near the middle of the side and not next to
  // the exit. Rocks are then scattered so every entrance still reaches the exit.
  exit = exitOptions[0] ?? exit;
  const borderFor = (d: number) => triBorderCells(tri, neighbors[d]);
  const pickEntrance = (d: number, avoid: HexCoord[]): HexCoord | null => {
    const border = borderFor(d).filter((c) => !avoid.some((a) => hexEquals(a, c)));
    if (border.length === 0) return null;
    const mid = (border.length - 1) / 2;
    const score = (c: HexCoord) => Math.abs(border.indexOf(c) - mid) + (hexDistance(c, exit) <= 1 ? 10 : 0);
    return [...border].sort((a, b) => score(a) - score(b))[0];
  };
  const entrances: HexCoord[] = [];
  const entranceDirs: number[] = [];
  for (let i = 0; i < entranceCount; i++) {
    const en = pickEntrance(dirs[i], [exit, ...entrances]);
    if (!en) break;
    entrances.push(en);
    entranceDirs.push(dirs[i]);
  }
  const obstacleKeys = generateObstacles(cells, exit, entrances, rng);
  const routed = withRoutes({
    id: tileId, index, center, tri, parentTileId: parentTile.id, parentDirectionIdx: directionIdx,
    isBase: false, entrances, entranceDirs, exit, paths: [], pathLength: 0, pathCellKeys: [],
    obstacleKeys, rewardMultiplier: 1, modifier: null, waveNumber,
  });
  const paths = routed.paths;
  const primary = paths[0];

  const pathCellSet = new Set<string>();
  for (const p of paths) for (const c of p) pathCellSet.add(hexKey(c));

  const modifier = waveNumber <= 1 ? TILE_MODIFIER_POOL[0] : rng.pick(TILE_MODIFIER_POOL);

  const pathLength = primary.length;
  const rewardMultiplier = Number(
    (getPathLengthRewardMultiplier(pathLength) * modifier.rewardMultiplier).toFixed(2),
  );

  return {
    id: tileId,
    index,
    center,
    tri,
    parentTileId: parentTile.id,
    parentDirectionIdx: directionIdx,
    isBase: false,
    entrances,
    entranceDirs,
    exit,
    paths,
    pathLength,
    pathCellKeys: Array.from(pathCellSet),
    obstacleKeys,
    rewardMultiplier,
    modifier,
    waveNumber,
    centerBiased: !breakaway,
    deadEnd,
  };
}

const MEMPOOL_KEY_SET = new Set(MEMPOOL_CELLS.map(hexKey));

/**
 * True if a slot would have a side to leak from once revealed: a free in-wedge neighbour
 * slot, or open space past the wedge edge that no other player's tile holds (`closed`).
 */
export function slotHasOpenSide(tiles: TileData[], slot: TriId, closed: ReadonlySet<string> = new Set()): boolean {
  const occupied = new Set(tiles.map((t) => triKey(tileTri(t))));
  occupied.add(triKey(MEMPOOL_TRI));
  if (triNeighbors(slot).some((n) => isTriInWedge(n) && !occupied.has(triKey(n)))) return true;
  return triCells(slot).some((c) =>
    hexNeighbors(c).some((n) => {
      const k = hexKey(n);
      return !cellToTri(n) && !MEMPOOL_KEY_SET.has(k) && !closed.has(k);
    }),
  );
}

/**
 * Frontier: every free in-wedge slot that shares a side with one of the player's tiles,
 * newest tiles first. A slot is skipped if it would be an enclosed hole (all three sides
 * closed by the player's tiles or the mempool), because creeps couldn't leak from it.
 * A side on the wedge edge counts as open for leaking, except where another player's tile
 * touches it. `_furthestTile` is unused.
 */
export function generateFrontierCandidates(
  existingTiles: TileData[],
  _furthestTile: TileData,
  nextWaveNumber: number,
  rng: SeededRng,
  frontierQualityBonus: number = 0,
  overrides?: TileGenerationOverrides,
  closed: ReadonlySet<string> = new Set(),
): FrontierCandidate[] {
  const occupied = new Set(existingTiles.map((t) => triKey(tileTri(t))));
  occupied.add(triKey(MEMPOOL_TRI));
  const isFree = (n: TriId) => isTriInWedge(n) && !occupied.has(triKey(n));
  const hasOpenSide = (slot: TriId) => slotHasOpenSide(existingTiles, slot, closed);
  const ordered = [...existingTiles].filter((t) => !t.isBase).sort((x, y) => y.index - x.index);
  const seen = new Set<string>();
  const candidates: FrontierCandidate[] = [];
  for (const t of ordered) {
    const nbs = tileNeighborTris(t);
    for (let dir = 0; dir < nbs.length; dir++) {
      const slot = nbs[dir];
      const k = triKey(slot);
      if (seen.has(k) || !isFree(slot) || !hasOpenSide(slot)) continue;
      seen.add(k);
      const previewTile = generateTile(
        `tile-${existingTiles.length}`,
        existingTiles.length,
        t,
        dir,
        nextWaveNumber,
        rng,
        frontierQualityBonus,
        overrides,
        existingTiles,
      );
      candidates.push({
        id: `frontier-${dir}-${k}`,
        center: previewTile.center,
        parentTileId: t.id,
        directionIdx: dir,
        previewTile,
      });
    }
  }
  return candidates;
}

/** Finds the revealed tile that contains `cell` (the base for mempool cells). */
export function findTileAt(cell: HexCoord, tiles: TileData[]): TileData | null {
  const t = cellToTri(cell);
  if (t) {
    const k = triKey(t);
    for (const tile of tiles) if (tile.tri && triKey(tile.tri) === k) return tile;
  }
  if (hexDistance(cell, { q: 0, r: 0 }) <= TRI_SIDE) return tiles.find((x) => x.isBase) ?? null;
  return null;
}

/** Checks whether a hex cell on a revealed non-base tile is buildable for a tower. */
export function isCellBuildable(
  cell: HexCoord,
  tiles: TileData[],
  occupiedTowerKeys: Set<string>,
): boolean {
  const key = hexKey(cell);
  if (occupiedTowerKeys.has(key)) return false;
  const tile = findTileAt(cell, tiles);
  if (!tile || tile.isBase) return false;
  // Rocks only. Goal entrances and the no-blocking rule are checked by the engine.
  return !tile.obstacleKeys?.includes(key);
}

/** Cell keys of a tile. */
export function getTileCellKeys(tile: TileData): string[] {
  return getTileCellsOf(tile).map(hexKey);
}
