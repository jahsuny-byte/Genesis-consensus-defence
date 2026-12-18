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
import {
  getPathLengthRewardMultiplier,
  getWaveEntranceCount,
  getWaveTargetPathLength,
} from '@/data/waves';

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
  pathCellKeys: string[]; // all cells occupied by paths (non-buildable)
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

/** Max path length that fits each triangle shape. */
export const MAX_PATH_UP = 8;
export const MAX_PATH_DOWN = 5;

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

function isValidPath(path: HexCoord[], start: HexCoord, goal: HexCoord): boolean {
  if (path.length < 2) return false;
  if (!hexEquals(path[0], start) || !hexEquals(path[path.length - 1], goal)) return false;
  for (let i = 1; i < path.length; i++) {
    if (hexDistance(path[i - 1], path[i]) !== 1) return false;
  }
  return true;
}

/**
 * Generates a strictly induced (non-self-touching) winding path inside the tile `cells`
 * from `start` to `goal` that aims for `targetLength`.
 *
 * Induced invariant: every interior path hex touches ONLY its predecessor and successor;
 * start and goal touch only 1 other path hex.
 *
 * When `foreign` (path cells of other tiles) is given, no path cell may touch a foreign
 * cell, except the goal touching `link` (the old tile's entrance). If no such path
 * exists, falls back to the unconstrained path.
 */
export function generateWindingPath(
  cells: HexCoord[],
  start: HexCoord,
  goal: HexCoord,
  targetLength: number,
  rng: SeededRng,
  foreign: ReadonlySet<string> = NO_FOREIGN,
  link: HexCoord | null = null,
): HexCoord[] {
  if (foreign.size > 0) {
    const constrained = generateWindingPathCore(cells, start, goal, targetLength, rng, foreign, link);
    if (isValidPath(constrained, start, goal)) return constrained;
  }
  return generateWindingPathCore(cells, start, goal, targetLength, rng, NO_FOREIGN, null);
}

function generateWindingPathCore(
  cells: HexCoord[],
  start: HexCoord,
  goal: HexCoord,
  targetLength: number,
  rng: SeededRng,
  foreign: ReadonlySet<string>,
  link: HexCoord | null,
): HexCoord[] {
  const shortestPath = findShortestPath(cells, start, goal, rng, foreign, link);
  if (!isValidPath(shortestPath, start, goal)) return shortestPath;
  return generateWindingPathFast(cells, start, goal, targetLength, rng, foreign, link, shortestPath);
}

/** Integer-indexed randomized backtracking DFS over the tile's cells. */
function generateWindingPathFast(
  tileCells: HexCoord[],
  start: HexCoord,
  goal: HexCoord,
  targetLength: number,
  rng: SeededRng,
  foreign: ReadonlySet<string>,
  link: HexCoord | null,
  shortestPath: HexCoord[],
): HexCoord[] {
  const N = tileCells.length;
  const index = new Map<string, number>();
  tileCells.forEach((c, i) => index.set(hexKey(c), i));
  const cells = tileCells;
  const startIdx = index.get(hexKey(start)) ?? -1;
  const goalIdx = index.get(hexKey(goal)) ?? -1;
  if (startIdx < 0 || goalIdx < 0) return shortestPath;

  const nbr: number[][] = new Array(N);
  const distGoal = new Int16Array(N);
  const blocked = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const c = cells[i];
    nbr[i] = [];
    for (const n of hexNeighbors(c)) {
      const j = index.get(hexKey(n));
      if (j !== undefined) nbr[i].push(j);
    }
    distGoal[i] = hexDistance(c, goal);
    if (foreign.size > 0 && touchesForeign(c, foreign, i === goalIdx ? link : null)) blocked[i] = 1;
  }

  const desired = Math.max(shortestPath.length, Math.min(N, targetLength));
  let bestPath: number[] | null = null;
  let bestScore = scorePath(shortestPath.length, desired);

  const inPath = new Uint8Array(N);
  const queue = new Int32Array(N);
  let visitStamp = 0;
  const stamp = new Int32Array(N);

  // Can `from` still reach the goal without touching earlier path cells?
  const canReachGoal = (from: number): boolean => {
    visitStamp++;
    let head = 0;
    let tail = 0;
    queue[tail++] = from;
    stamp[from] = visitStamp;
    while (head < tail) {
      const c = queue[head++];
      if (c === goalIdx) return true;
      for (const n of nbr[c]) {
        if (stamp[n] === visitStamp) continue;
        if (blocked[n]) continue;
        if (n === goalIdx) return true;
        if (inPath[n]) continue;
        let touches = false;
        for (const nn of nbr[n]) {
          if (inPath[nn]) { touches = true; break; }
        }
        if (touches) continue;
        stamp[n] = visitStamp;
        queue[tail++] = n;
      }
    }
    return false;
  };

  const trials = 12;
  for (let trial = 0; trial < trials; trial++) {
    const path: number[] = [startIdx];
    inPath.fill(0);
    inPath[startIdx] = 1;
    let steps = 0;
    const maxSteps = 300;
    let foundExact = false;

    const dfs = (): void => {
      if (foundExact || steps >= maxSteps) return;
      steps++;
      const curr = path[path.length - 1];
      if (curr === goalIdx) {
        const sc = scorePath(path.length, desired);
        if (sc < bestScore) {
          bestScore = sc;
          bestPath = [...path];
        }
        if (path.length === desired) foundExact = true;
        return;
      }
      if (path.length >= desired + 2) return;

      const candidates: number[] = [];
      for (const n of nbr[curr]) {
        if (inPath[n]) continue;
        if (blocked[n]) continue;
        let bad = false;
        for (const nn of nbr[n]) {
          if (nn !== curr && inPath[nn]) { bad = true; break; }
        }
        if (!bad) candidates.push(n);
      }
      if (candidates.length === 0) return;

      if (path.length > 2) {
        inPath[curr] = 0;
        const ok = canReachGoal(curr);
        inPath[curr] = 1;
        if (!ok) return;
      }

      const remainingWanted = desired - path.length;
      const shuffled = rng.shuffle(candidates);
      shuffled.sort((a, b) => {
        const da = distGoal[a];
        const db = distGoal[b];
        if (remainingWanted > da + 1) return db - da;
        return da - db;
      });

      for (const next of shuffled) {
        if (next === goalIdx && path.length + 1 < desired && shuffled.length > 1) continue;
        path.push(next);
        inPath[next] = 1;
        dfs();
        inPath[next] = 0;
        path.pop();
        if (foundExact || steps >= maxSteps) return;
      }

      if (candidates.includes(goalIdx) && !foundExact && steps < maxSteps) {
        path.push(goalIdx);
        inPath[goalIdx] = 1;
        dfs();
        inPath[goalIdx] = 0;
        path.pop();
      }
    };

    dfs();
    if (bestScore === 0) break;
  }

  if (!bestPath) return shortestPath;
  return (bestPath as number[]).map((i) => cells[i]);
}

/** Skips ahead whenever a cell touches a later, non-adjacent path cell, so the path is induced. */
function removeChords(path: HexCoord[]): HexCoord[] {
  const idx = new Map(path.map((c, i) => [hexKey(c), i]));
  const out: HexCoord[] = [];
  let i = 0;
  while (i < path.length) {
    out.push(path[i]);
    let next = i + 1;
    for (const n of hexNeighbors(path[i])) {
      const j = idx.get(hexKey(n));
      if (j !== undefined && j > next) next = j;
    }
    i = next;
  }
  return out;
}

function isInduced(path: HexCoord[]): boolean {
  const idx = new Map(path.map((c, i) => [hexKey(c), i]));
  for (let i = 0; i < path.length; i++) {
    for (const n of hexNeighbors(path[i])) {
      const j = idx.get(hexKey(n));
      if (j !== undefined && Math.abs(j - i) !== 1) return false;
    }
  }
  return true;
}

function scorePath(len: number, desired: number): number {
  if (len === desired) return 0;
  return len < desired ? (desired - len) * 1.2 : (len - desired) * 1.5;
}

function findShortestPath(
  cells: HexCoord[],
  start: HexCoord,
  goal: HexCoord,
  rng: SeededRng,
  foreign: ReadonlySet<string> = NO_FOREIGN,
  link: HexCoord | null = null,
): HexCoord[] {
  const keys = new Set(cells.map(hexKey));
  const inTile = (h: HexCoord) =>
    keys.has(hexKey(h)) && !touchesForeign(h, foreign, hexEquals(h, goal) ? link : null);
  if (!inTile(start) || !inTile(goal)) return [start, goal];
  const queue: HexCoord[] = [start];
  const cameFrom = new Map<string, HexCoord | null>();
  cameFrom.set(hexKey(start), null);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (hexEquals(curr, goal)) break;
    const neighbors = rng.shuffle(hexNeighbors(curr).filter(inTile));
    for (const next of neighbors) {
      const k = hexKey(next);
      if (!cameFrom.has(k)) {
        cameFrom.set(k, curr);
        queue.push(next);
      }
    }
  }
  if (!cameFrom.has(hexKey(goal))) return [start, goal];

  const path: HexCoord[] = [];
  let cur: HexCoord | null = goal;
  while (cur) {
    path.push(cur);
    cur = cameFrom.get(hexKey(cur)) ?? null;
  }
  path.reverse();
  return path;
}

/**
 * Finds a secondary path from an additional entrance that merges into the primary path.
 * Avoids cells touching other tiles' paths when possible.
 */
function generateSecondaryPath(
  cells: HexCoord[],
  entrance: HexCoord,
  primaryPath: HexCoord[],
  rng: SeededRng,
  foreign: ReadonlySet<string> = NO_FOREIGN,
): HexCoord[] {
  const keys = new Set(cells.map(hexKey));
  const primaryIndex = new Map<string, number>();
  primaryPath.forEach((c, idx) => primaryIndex.set(hexKey(c), idx));

  if (primaryIndex.has(hexKey(entrance))) {
    return primaryPath.slice(primaryIndex.get(hexKey(entrance))!);
  }

  const search = (avoidForeign: boolean) => {
    const inTile = (h: HexCoord) =>
      keys.has(hexKey(h)) &&
      (!avoidForeign || primaryIndex.has(hexKey(h)) || !touchesForeign(h, foreign, null));
    const queue: HexCoord[] = [entrance];
    const cameFrom = new Map<string, HexCoord | null>();
    cameFrom.set(hexKey(entrance), null);
    let mergeCell: HexCoord | null = null;

    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (primaryIndex.has(hexKey(curr))) {
        mergeCell = curr;
        break;
      }
      const neighbors = rng.shuffle(hexNeighbors(curr).filter(inTile));
      for (const next of neighbors) {
        const k = hexKey(next);
        if (!cameFrom.has(k)) {
          cameFrom.set(k, curr);
          queue.push(next);
        }
      }
    }
    return { mergeCell, cameFrom };
  };

  let found = foreign.size > 0 ? search(true) : search(false);
  if (!found.mergeCell && foreign.size > 0) found = search(false);
  const { mergeCell, cameFrom } = found;

  if (!mergeCell) {
    return [entrance, ...primaryPath];
  }

  const prefix: HexCoord[] = [];
  let cur: HexCoord | null = mergeCell;
  while (cur) {
    prefix.push(cur);
    cur = cameFrom.get(hexKey(cur)) ?? null;
  }
  prefix.reverse();

  const mergeIdx = primaryIndex.get(hexKey(mergeCell))!;
  return [...prefix, ...primaryPath.slice(mergeIdx + 1)];
}

/**
 * Closes every exit on `tile` except the one facing `keepDir`, so unused branches
 * don't dead-end into tiles revealed later. Freed cells become buildable.
 */
export function trimUnusedExits(tile: TileData, keepDir: number): TileData {
  if (tile.isBase) return tile;
  const i = tile.entranceDirs.indexOf(keepDir);
  if (i < 0 || tile.entranceDirs.length <= 1) return tile;
  // A merged branch can touch itself near the merge; cut those shortcuts once it's alone.
  const path = removeChords(tile.paths[i] ?? tile.paths[0]);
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

/** Opens a new exit on `tile` facing side `dir`, with a branch that merges into its main path. */
export function addExit(tile: TileData, dir: number, allTiles: TileData[], rng: SeededRng): TileData {
  const foreign = new Set<string>();
  for (const o of allTiles) if (!o.isBase && o.id !== tile.id) o.pathCellKeys.forEach((k) => foreign.add(k));
  const own = new Set(tile.pathCellKeys);
  const slot = tileNeighborTris(tile)[dir];
  const fullBorder = triBorderCells(tileTri(tile), slot);
  const border = fullBorder.filter((c) => !own.has(hexKey(c)));
  const clean = border.filter((c) => !touchesForeign(c, foreign, null));
  const pool = clean.length > 0 ? clean : border;
  const entrance = pool.length > 0 ? middleOf(pool) : middleOf(fullBorder);
  const branch = generateSecondaryPath(getTileCellsOf(tile), entrance, tile.paths[0], rng, foreign);
  const keys = new Set(tile.pathCellKeys);
  branch.forEach((c) => keys.add(hexKey(c)));
  return {
    ...tile,
    entrances: [...tile.entrances, entrance],
    entranceDirs: [...tile.entranceDirs, dir],
    paths: [...tile.paths, branch],
    pathCellKeys: Array.from(keys),
  };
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

  const maxLen = tri.up ? MAX_PATH_UP : MAX_PATH_DOWN;
  let targetLen: number;
  if (overrides?.pathLength != null) {
    targetLen = Math.max(2, Math.min(maxLen, Math.round(overrides.pathLength)));
  } else {
    const base = getWaveTargetPathLength(waveNumber) + (tri.up ? 1 : -1);
    const j = rng.int(-1, 1) + Math.round(frontierQualityBonus);
    targetLen = Math.max(2, Math.min(maxLen, base + j));
  }

  // Primary entrance options on the first outward side: clean, not the exit, not next to it.
  const borderFor = (d: number) => triBorderCells(tri, neighbors[d]);
  const entranceOptionsFor = (d: number, avoid: HexCoord[]): HexCoord[] => {
    const border = borderFor(d).filter((c) => !avoid.some((a) => hexEquals(a, c)));
    const mid = (border.length - 1) / 2;
    return [...border].sort((a, b) => {
      const score = (c: HexCoord) =>
        (touchesForeign(c, foreign, null) ? 10 : 0) + Math.abs(border.indexOf(c) - mid);
      return score(a) - score(b);
    });
  };

  // Try every exit/entrance pair; keep the clean path closest to the target length.
  const exits = exitOptions.length > 0 ? exitOptions : [exit];
  let primaryPath: HexCoord[] | null = null;
  let entrance0: HexCoord | null = null;
  let bestScore = Infinity;
  let fallback: { p: HexCoord[]; en: HexCoord; ex: HexCoord; score: number } | null = null;
  exits.forEach((ex, xi) => {
    entranceOptionsFor(dirs[0], [ex]).forEach((en, ni) => {
      const p = generateWindingPathCore(cells, en, ex, targetLen, rng, foreign, link);
      if (!isValidPath(p, en, ex) || !isInduced(p)) return;
      const score = scorePath(p.length, targetLen) + 0.2 * (xi + ni);
      const clean = !p.some((c) => touchesForeign(c, foreign, hexEquals(c, ex) ? link : null));
      if (clean && score < bestScore) {
        bestScore = score;
        primaryPath = p;
        entrance0 = en;
        exit = ex;
      } else if (!clean && (!fallback || score < fallback.score)) {
        fallback = { p, en, ex, score };
      }
    });
  });
  if (!primaryPath) {
    const fb = fallback as { p: HexCoord[]; en: HexCoord; ex: HexCoord } | null;
    if (fb) {
      primaryPath = fb.p;
      entrance0 = fb.en;
      exit = fb.ex;
    } else {
      const ex = exits[0];
      const en = entranceOptionsFor(dirs[0], [ex])[0] ?? borderFor(dirs[0])[0];
      entrance0 = en;
      exit = ex;
      primaryPath = generateWindingPath(cells, en, ex, targetLen, rng, NO_FOREIGN, null);
    }
  }
  const primary: HexCoord[] = primaryPath!;

  const entrances: HexCoord[] = [entrance0!];
  const entranceDirs: number[] = [dirs[0]];
  const paths: HexCoord[][] = [primary];

  for (let i = 1; i < entranceCount; i++) {
    const d = dirs[i];
    const used = [...entrances, exit];
    const onPath = new Set(primary.map(hexKey));
    const options = entranceOptionsFor(d, used);
    // Prefer a cell off the primary path so the branch is visible.
    const en = options.find((c) => !onPath.has(hexKey(c))) ?? options[0];
    if (!en) break;
    entrances.push(en);
    entranceDirs.push(d);
    paths.push(generateSecondaryPath(cells, en, primary, rng, foreign));
  }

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
    rewardMultiplier,
    modifier,
    waveNumber,
    centerBiased: !breakaway,
    deadEnd,
  };
}

/**
 * Computes frontier slots matching the entrance sides of `furthestTile`.
 * Falls back to backing up out of a dead end when no side is free.
 */
export function generateFrontierCandidates(
  existingTiles: TileData[],
  furthestTile: TileData,
  nextWaveNumber: number,
  rng: SeededRng,
  frontierQualityBonus: number = 0,
  overrides?: TileGenerationOverrides,
): FrontierCandidate[] {
  const occupied = new Set(existingTiles.map((t) => triKey(tileTri(t))));
  occupied.add(triKey(MEMPOOL_TRI));
  const isFree = (n: TriId) => isTriInWedge(n) && !occupied.has(triKey(n));
  const entranceDirections =
    furthestTile.entranceDirs && furthestTile.entranceDirs.length > 0
      ? furthestTile.entranceDirs
      : [0];

  const candidates: FrontierCandidate[] = [];
  for (const dir of entranceDirections) {
    const slot = tileNeighborTris(furthestTile)[dir];
    if (!slot || !isFree(slot)) continue;
    const previewTile = generateTile(
      `tile-${existingTiles.length}`,
      existingTiles.length,
      furthestTile,
      dir,
      nextWaveNumber,
      rng,
      frontierQualityBonus,
      overrides,
      existingTiles,
    );
    candidates.push({
      id: `frontier-${dir}-${triKey(slot)}`,
      center: previewTile.center,
      parentTileId: furthestTile.id,
      directionIdx: dir,
      previewTile,
    });
  }

  // Dead end: back up to the newest tile with a free in-wedge side and open an exit there.
  if (candidates.length === 0) {
    const ordered = [...existingTiles].filter((t) => !t.isBase).sort((x, y) => y.index - x.index);
    for (const t of ordered) {
      const nbs = tileNeighborTris(t);
      const dirs = [0, 1, 2].filter((d) => isFree(nbs[d]));
      if (dirs.length === 0) continue;
      for (const dir of dirs) {
        const patched = addExit(t, dir, existingTiles, rng);
        const others = existingTiles.map((o) => (o.id === t.id ? patched : o));
        const previewTile = generateTile(
          `tile-${existingTiles.length}`,
          existingTiles.length,
          patched,
          dir,
          nextWaveNumber,
          rng,
          frontierQualityBonus,
          overrides,
          others,
        );
        candidates.push({
          id: `frontier-${dir}-${triKey(nbs[dir])}`,
          center: previewTile.center,
          parentTileId: t.id,
          directionIdx: dir,
          previewTile,
          parentPatch: patched,
        });
      }
      break;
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
  if (hexDistance(cell, { q: 0, r: 0 }) <= 4) return tiles.find((x) => x.isBase) ?? null;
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
  return !tile.pathCellKeys.includes(key);
}

/** Cell keys of a tile. */
export function getTileCellKeys(tile: TileData): string[] {
  return getTileCellsOf(tile).map(hexKey);
}
