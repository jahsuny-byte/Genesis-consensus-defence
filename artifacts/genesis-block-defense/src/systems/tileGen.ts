import {
  TILE_NEIGHBOR_OFFSETS,
  TILE_RADIUS,
  getSharedBorderCells,
  getTileCells,
  getTileEdgeCells,
  hexAdd,
  hexDistance,
  hexEquals,
  hexKey,
  hexNeighbors,
  type HexCoord,
} from '@/core/hex';
import type { SeededRng } from '@/core/rng';
import { isInWedge } from '@/core/wedge';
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
  center: HexCoord;
  parentTileId: string | null;
  parentDirectionIdx: number | null; // direction index from parent to this tile
  isBase: boolean;
  entrances: HexCoord[];
  /** Super-lattice direction index (0..5) for each entrance on this tile. */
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

const MEMPOOL: HexCoord = { q: 0, r: 0 };
const NO_FOREIGN: ReadonlySet<string> = new Set<string>();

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
 * Generates a strictly induced (non-self-touching) winding path inside a radius-4 tile
 * from `start` to `goal` that aims for `targetLength`.
 *
 * Induced invariant: every interior path hex touches ONLY its predecessor and successor
 * (exactly 2 other path hexes); start and goal touch only 1 other path hex.
 *
 * When `foreign` (path cells of other tiles) is given, no path cell may touch a foreign
 * cell, except the goal touching `link` (the old tile's entrance). If no such path
 * exists, falls back to the unconstrained path.
 */
export function generateWindingPath(
  center: HexCoord,
  start: HexCoord,
  goal: HexCoord,
  targetLength: number,
  rng: SeededRng,
  foreign: ReadonlySet<string> = NO_FOREIGN,
  link: HexCoord | null = null,
): HexCoord[] {
  if (foreign.size > 0) {
    const constrained = generateWindingPathCore(center, start, goal, targetLength, rng, foreign, link);
    if (isValidPath(constrained, start, goal)) return constrained;
  }
  return generateWindingPathCore(center, start, goal, targetLength, rng, NO_FOREIGN, null);
}

function generateWindingPathCore(
  center: HexCoord,
  start: HexCoord,
  goal: HexCoord,
  targetLength: number,
  rng: SeededRng,
  foreign: ReadonlySet<string>,
  link: HexCoord | null,
): HexCoord[] {
  if (hexDistance(start, center) > TILE_RADIUS || hexDistance(goal, center) > TILE_RADIUS) {
    return generateWindingPathCoreRef(center, start, goal, targetLength, rng, foreign, link);
  }
  const shortestPath = findShortestPath(center, start, goal, rng, foreign, link);
  if (foreign.size > 0 && !isValidPath(shortestPath, start, goal)) return shortestPath;
  return generateWindingPathFast(center, start, goal, targetLength, rng, foreign, link, shortestPath);
}

function generateWindingPathCoreRef(
  center: HexCoord,
  start: HexCoord,
  goal: HexCoord,
  targetLength: number,
  rng: SeededRng,
  foreign: ReadonlySet<string>,
  link: HexCoord | null,
): HexCoord[] {
  const inTile = (h: HexCoord) => hexDistance(h, center) <= TILE_RADIUS;
  const goalKey = hexKey(goal);
  const blockedMemo = new Map<string, boolean>();
  const blockedByForeign = (h: HexCoord) => {
    if (foreign.size === 0) return false;
    const k = hexKey(h);
    let v = blockedMemo.get(k);
    if (v === undefined) {
      v = touchesForeign(h, foreign, hexEquals(h, goal) ? link : null);
      blockedMemo.set(k, v);
    }
    return v;
  };

  // Compute shortest BFS path as a guaranteed induced fallback
  const shortestPath = findShortestPath(center, start, goal, rng, foreign, link);
  // No legal route at all under the no-touch rule: the stricter DFS can't find one either.
  if (foreign.size > 0 && !isValidPath(shortestPath, start, goal)) return shortestPath;
  const desired = Math.max(shortestPath.length, Math.min(34, targetLength));

  let bestPath: HexCoord[] = shortestPath;
  let bestScore = scorePath(shortestPath.length, desired);

  // Fast reachability check: can `from` still reach `goal` without touching `blocked`?
  const canReachGoal = (from: HexCoord, blocked: Set<string>): boolean => {
    const visited = new Set<string>([hexKey(from)]);
    const queue: HexCoord[] = [from];
    while (queue.length > 0) {
      const c = queue.shift()!;
      if (hexEquals(c, goal)) return true;
      for (const n of hexNeighbors(c)) {
        if (!inTile(n)) continue;
        const nk = hexKey(n);
        if (visited.has(nk)) continue;
        if (blockedByForeign(n)) continue;
        if (nk === goalKey) return true;
        if (blocked.has(nk)) continue;
        // Must not touch any earlier path cell in `blocked`
        const touchesBlocked = hexNeighbors(n).some((nn) => blocked.has(hexKey(nn)));
        if (touchesBlocked) continue;
        visited.add(nk);
        queue.push(n);
      }
    }
    return false;
  };

  // Run randomized backtracking DFS trials
  const trials = 16;
  for (let trial = 0; trial < trials; trial++) {
    const path: HexCoord[] = [start];
    const inPath = new Set<string>([hexKey(start)]);
    let steps = 0;
    const maxSteps = 500;
    let foundExact = false;

    const dfs = (): void => {
      if (foundExact || steps >= maxSteps) return;
      steps++;

      const curr = path[path.length - 1];
      const currKey = hexKey(curr);

      if (hexEquals(curr, goal)) {
        const sc = scorePath(path.length, desired);
        if (sc < bestScore) {
          bestScore = sc;
          bestPath = [...path];
        }
        if (Math.abs(path.length - desired) <= 1) {
          foundExact = true;
        }
        return;
      }

      // If already longer than desired + 2, stop winding further
      if (path.length >= desired + 2) return;

      const candidates = hexNeighbors(curr).filter((n) => {
        if (!inTile(n)) return false;
        const nk = hexKey(n);
        if (inPath.has(nk)) return false;
        if (blockedByForeign(n)) return false;
        // Enter and leave the tile straight through the border: the cells right after the
        // entrance and right before the exit sit off the outer ring, so joins stay clean.
        const onRim = hexDistance(n, center) >= TILE_RADIUS;
        if (nk === goalKey) {
          if (path.length > 1 && hexDistance(curr, center) >= TILE_RADIUS) return false;
        } else if (onRim && path.length === 1) {
          return false;
        }
        // Induced check: `n` cannot touch any earlier cell in the path (all except curr)
        for (const nn of hexNeighbors(n)) {
          const k = hexKey(nn);
          if (k !== currKey && inPath.has(k)) return false;
        }
        return true;
      });

      if (candidates.length === 0) return;

      // Prune if goal is unreachable through legal cells
      if (path.length > 2) {
        const earlier = new Set<string>(inPath);
        earlier.delete(currKey);
        if (!canReachGoal(curr, earlier)) return;
      }

      // Order candidates: wind away from goal early, head toward goal once close to desired length
      const remainingWanted = desired - path.length;
      const shuffled = rng.shuffle(candidates);
      shuffled.sort((a, b) => {
        const da = hexDistance(a, goal);
        const db = hexDistance(b, goal);
        if (remainingWanted > da + 3) {
          // Prefer stepping slightly away or sideways to build length
          return db - da;
        }
        return da - db;
      });

      for (const next of shuffled) {
        const nk = hexKey(next);
        // Don't step onto goal prematurely if we still want a much longer path and have alternatives
        if (nk === goalKey && path.length + 1 < desired - 2 && shuffled.length > 1) {
          continue;
        }
        path.push(next);
        inPath.add(nk);
        dfs();
        inPath.delete(nk);
        path.pop();
        if (foundExact || steps >= maxSteps) return;
      }

      // If we skipped stepping directly onto goal above, try it now as fallback
      if (candidates.some((c) => hexKey(c) === goalKey) && !foundExact && steps < maxSteps) {
        path.push(goal);
        inPath.add(goalKey);
        dfs();
        inPath.delete(goalKey);
        path.pop();
      }
    };

    dfs();
    if (bestScore === 0) break;
  }

  return bestPath;
}

/**
 * Integer-indexed version of the winding DFS. Same rules and the same RNG calls as the
 * string-keyed version, so seeds produce the same paths, but far fewer allocations.
 */
function generateWindingPathFast(
  center: HexCoord,
  start: HexCoord,
  goal: HexCoord,
  targetLength: number,
  rng: SeededRng,
  foreign: ReadonlySet<string>,
  link: HexCoord | null,
  shortestPath: HexCoord[],
): HexCoord[] {
  const R = TILE_RADIUS;
  const W = 2 * R + 1;
  const N = W * W;
  const toIdx = (h: HexCoord): number => {
    const dq = h.q - center.q;
    const dr = h.r - center.r;
    if (hexDistance(h, center) > R) return -1;
    return (dq + R) * W + (dr + R);
  };
  const cells: (HexCoord | null)[] = new Array(N).fill(null);
  for (let dq = -R; dq <= R; dq++) {
    for (let dr = -R; dr <= R; dr++) {
      const h = { q: center.q + dq, r: center.r + dr };
      if (hexDistance(h, center) <= R) cells[(dq + R) * W + (dr + R)] = h;
    }
  }
  const startIdx = toIdx(start);
  const goalIdx = toIdx(goal);
  // Neighbor lists (in-tile only, in hexNeighbors order), rim flags, goal distances.
  const nbr: number[][] = new Array(N);
  const rim = new Uint8Array(N);
  const distGoal = new Int16Array(N);
  const blocked = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const c = cells[i];
    if (!c) continue;
    nbr[i] = [];
    for (const n of hexNeighbors(c)) {
      const j = toIdx(n);
      if (j >= 0) nbr[i].push(j);
    }
    rim[i] = hexDistance(c, center) >= R ? 1 : 0;
    distGoal[i] = hexDistance(c, goal);
    if (foreign.size > 0 && touchesForeign(c, foreign, i === goalIdx ? link : null)) blocked[i] = 1;
  }

  const desired = Math.max(shortestPath.length, Math.min(34, targetLength));
  let bestPath: number[] | null = null;
  let bestScore = scorePath(shortestPath.length, desired);

  const inPath = new Uint8Array(N);

  const queue = new Int32Array(N);
  let visitStamp = 0;
  const stamp = new Int32Array(N);

  // Can `from` still reach the goal without touching earlier path cells (inPath minus `curr`)?
  const canReachGoal = (from: number, curr: number): boolean => {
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
        if (inPath[n] && n !== curr) continue;
        let touches = false;
        for (const nn of nbr[n]) {
          if (inPath[nn] && nn !== curr) { touches = true; break; }
        }
        if (touches) continue;
        stamp[n] = visitStamp;
        queue[tail++] = n;
      }
    }
    return false;
  };


  const trials = 16;
  for (let trial = 0; trial < trials; trial++) {
    const path: number[] = [startIdx];
    inPath.fill(0);
    inPath[startIdx] = 1;
    let steps = 0;
    const maxSteps = 500;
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
        if (Math.abs(path.length - desired) <= 1) foundExact = true;
        return;
      }
      if (path.length >= desired + 2) return;

      const candidates: number[] = [];
      for (const n of nbr[curr]) {
        if (inPath[n]) continue;
        if (blocked[n]) continue;
        if (n === goalIdx) {
          if (path.length > 1 && rim[curr]) continue;
        } else if (rim[n] && path.length === 1) {
          continue;
        }
        let bad = false;
        for (const nn of nbr[n]) {
          if (nn !== curr && inPath[nn]) { bad = true; break; }
        }
        if (!bad) candidates.push(n);
      }
      if (candidates.length === 0) return;

      if (path.length > 2) {
        // Original semantics: `earlier` excludes curr, so curr itself counts as free.
        inPath[curr] = 0;
        const ok = canReachGoal(curr, -1);
        inPath[curr] = 1;
        if (!ok) return;
      }

      const remainingWanted = desired - path.length;
      const shuffled = rng.shuffle(candidates);
      shuffled.sort((a, b) => {
        const da = distGoal[a];
        const db = distGoal[b];
        if (remainingWanted > da + 3) return db - da;
        return da - db;
      });

      for (const next of shuffled) {
        if (next === goalIdx && path.length + 1 < desired - 2 && shuffled.length > 1) continue;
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
  return (bestPath as number[]).map((i) => cells[i]!);
}

function scorePath(len: number, desired: number): number {
  if (len === desired) return 0;
  // Slightly prefer hitting >= desired over falling short
  return len < desired ? (desired - len) * 1.2 : (len - desired) * 1.5;
}

function findShortestPath(
  center: HexCoord,
  start: HexCoord,
  goal: HexCoord,
  rng: SeededRng,
  foreign: ReadonlySet<string> = NO_FOREIGN,
  link: HexCoord | null = null,
): HexCoord[] {
  const inTile = (h: HexCoord) =>
    hexDistance(h, center) <= TILE_RADIUS &&
    !touchesForeign(h, foreign, hexEquals(h, goal) ? link : null);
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

  const path: HexCoord[] = [];
  let cur: HexCoord | null = goal;
  while (cur) {
    path.push(cur);
    cur = cameFrom.get(hexKey(cur)) ?? null;
  }
  path.reverse();
  if (path.length === 0 || !hexEquals(path[0], start)) {
    return [start, goal];
  }
  return path;
}

/**
 * Finds a secondary path from an additional entrance that merges into the primary path
 * or reaches the exit directly. Avoids cells touching other tiles' paths when possible.
 */
function generateSecondaryPath(
  center: HexCoord,
  entrance: HexCoord,
  primaryPath: HexCoord[],
  rng: SeededRng,
  foreign: ReadonlySet<string> = NO_FOREIGN,
): HexCoord[] {
  const primaryIndex = new Map<string, number>();
  primaryPath.forEach((c, idx) => primaryIndex.set(hexKey(c), idx));

  if (primaryIndex.has(hexKey(entrance))) {
    return primaryPath.slice(primaryIndex.get(hexKey(entrance))!);
  }

  const search = (avoidForeign: boolean) => {
    const inTile = (h: HexCoord) =>
      hexDistance(h, center) <= TILE_RADIUS &&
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
 * don't dead-end into tiles revealed later. Each path already runs exit-to-entrance
 * on its own, so the kept path stays complete. Freed cells become buildable.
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

/** Opens a new exit on `tile` facing `dir`, with a branch that merges into its main path. */
export function addExit(tile: TileData, dir: number, allTiles: TileData[], rng: SeededRng): TileData {
  const foreign = new Set<string>();
  for (const o of allTiles) if (!o.isBase && o.id !== tile.id) o.pathCellKeys.forEach((k) => foreign.add(k));
  const own = new Set(tile.pathCellKeys);
  const slot = hexAdd(tile.center, TILE_NEIGHBOR_OFFSETS[dir]);
  const border = getSharedBorderCells(tile.center, slot).filter((c) => !own.has(hexKey(c)));
  const clean = border.filter((c) => !touchesForeign(c, foreign, null));
  const pool = clean.length > 0 ? clean : border;
  const entrance = pool.length > 0 ? pool[Math.floor(pool.length / 2)] : getSharedBorderCells(tile.center, slot)[0];
  const branch = generateSecondaryPath(tile.center, entrance, tile.paths[0], rng, foreign);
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

/** Creates the base tile at origin (0, 0). */
export function createBaseTile(): TileData {
  const center: HexCoord = { q: 0, r: 0 };
  return {
    id: 'tile-0',
    index: 0,
    center,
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

/**
 * Generates a full TileData attached to `parentTile` in super-lattice direction `directionIdx`.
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
  const offset = TILE_NEIGHBOR_OFFSETS[directionIdx];
  const center = hexAdd(parentTile.center, offset);

  // Path cells of every existing non-base tile
  const foreign = new Set<string>();
  for (const t of existingTiles ?? [parentTile]) {
    if (t.isBase) continue;
    for (const k of t.pathCellKeys) foreign.add(k);
  }

  // The parent's entrance cell that this tile's exit connects to (if any)
  const linkIdx = parentTile.entranceDirs.indexOf(directionIdx);
  const link: HexCoord | null = linkIdx >= 0 ? parentTile.entrances[linkIdx] : null;

  // Exit is on the border facing parentTile; prefer the cell adjacent to the parent's entrance
  const borderToParent = getSharedBorderCells(center, parentTile.center);
  const middleExit =
    borderToParent.length > 0
      ? borderToParent[Math.floor(borderToParent.length / 2)]
      : getTileEdgeCells(center)[0];
  let exit = middleExit;
  // Exits touching the link, cleanest first. The link always wins over the no-touch rule.
  const exitOptions: HexCoord[] = [];
  if (link) {
    const adj = borderToParent.filter((c) => hexNeighbors(c).some((n) => hexEquals(n, link)));
    exitOptions.push(
      ...adj.filter((c) => !touchesForeign(c, foreign, link)),
      ...adj.filter((c) => touchesForeign(c, foreign, link)),
    );
    if (exitOptions.length > 0) exit = exitOptions[0];
  }

  // Candidate entrance directions: outward directions (not back toward parent)
  const oppositeDir = (directionIdx + 3) % 6;
  const outwardDirs = [
    directionIdx,
    (directionIdx + 1) % 6,
    (directionIdx + 5) % 6,
    (directionIdx + 2) % 6,
    (directionIdx + 4) % 6,
  ].filter((d) => d !== oppositeDir);

  // Strong pull toward the mempool, unless this tile breaks away.
  // Stay inside the hexagon wedge first, then prefer straighter turns; the bias adds
  // the distance of the neighboring tile from the mempool, in tile steps.
  const breakaway = rng.chance(getBreakawayChance(waveNumber));
  const bias = breakaway ? 0 : 1;
  const stepLen = hexDistance(TILE_NEIGHBOR_OFFSETS[0], MEMPOOL);
  const dirCost = (d: number): number => {
    const c = hexAdd(center, TILE_NEIGHBOR_OFFSETS[d]);
    const wedgePenalty = isInWedge(c) ? 0 : 100;
    const turn = Math.min((d - directionIdx + 6) % 6, (directionIdx - d + 6) % 6);
    return wedgePenalty + turn + bias * CENTER_BIAS.weight * (hexDistance(c, MEMPOOL) / stepLen);
  };
  // Exits may only face empty tile slots. Slots that would box the next tile in
  // (no free neighbors of their own) are pushed to the back of the order.
  const occupied = new Set<string>([hexKey(parentTile.center), hexKey(center)]);
  for (const t of existingTiles ?? []) occupied.add(hexKey(t.center));
  const freeAround = (slot: HexCoord): number =>
    TILE_NEIGHBOR_OFFSETS.filter((o) => {
      const n = hexAdd(slot, o);
      return !occupied.has(hexKey(n)) && isInWedge(n);
    }).length;
  // Steer around dead-end pockets unless this tile rolls the (wave-scaled) pocket chance.
  const allowPocket = rng.chance(getDeadEndChance(waveNumber));
  const slotCost = (d: number): number => {
    const c = hexAdd(center, TILE_NEIGHBOR_OFFSETS[d]);
    return dirCost(d) + (!allowPocket && freeAround(c) === 0 ? 1000 : 0);
  };
  const slotOf = (d: number) => hexAdd(center, TILE_NEIGHBOR_OFFSETS[d]);
  const freeInWedge = outwardDirs.filter(
    (d) => !occupied.has(hexKey(slotOf(d))) && isInWedge(slotOf(d)),
  );
  let allowed = freeInWedge;

  // Curl rule: exits on the tile before CURL_RULE.tileIndex must lead to a slot that
  // shares at least CURL_RULE.minSharedSides sides with the player's tiles.
  if (index === CURL_RULE.tileIndex - 1 && existingTiles) {
    const mine = [...existingTiles.filter((t) => !t.isBase).map((t) => t.center), center];
    const shared = (slot: HexCoord) =>
      mine.filter((m) => TILE_NEIGHBOR_OFFSETS.some((o) => hexEquals(hexAdd(slot, o), m))).length;
    const curled = allowed.filter((d) => shared(slotOf(d)) >= CURL_RULE.minSharedSides);
    if (curled.length > 0) allowed = curled;
  }

  // Dead end: no free in-wedge side. Keep a single leak point, preferring a side
  // that isn't another tile; the frontier will back up to an older tile.
  const deadEnd = allowed.length === 0;
  if (deadEnd) {
    const fallback = [...outwardDirs].sort(
      (a, b) => Number(occupied.has(hexKey(slotOf(a)))) - Number(occupied.has(hexKey(slotOf(b)))),
    );
    outwardDirs.splice(0, outwardDirs.length, fallback[0]);
  } else {
    outwardDirs.splice(0, outwardDirs.length, ...allowed);
    outwardDirs.sort((a, b) => slotCost(a) - slotCost(b));
  }

  const requestedEntrances =
    overrides?.entranceCount != null
      ? Math.max(1, Math.min(4, Math.round(overrides.entranceCount)))
      : getWaveEntranceCount(waveNumber);
  const entranceCount = Math.min(outwardDirs.length, requestedEntrances);
  const entrances: HexCoord[] = [];
  const entranceDirs: number[] = [];
  const usedEntranceKeys = new Set<string>([hexKey(exit)]);

  for (let i = 0; i < entranceCount; i++) {
    const dir = outwardDirs[i];
    const neighborCenter = hexAdd(center, TILE_NEIGHBOR_OFFSETS[dir]);
    const allBorder = getSharedBorderCells(center, neighborCenter).filter(
      (c) => !usedEntranceKeys.has(hexKey(c)),
    );
    // Entrances must not touch other tiles' paths when an alternative exists
    const clean = allBorder.filter((c) => !touchesForeign(c, foreign, null));
    const borderCells = clean.length > 0 ? clean : allBorder;
    const chosen =
      borderCells.length > 0
        ? borderCells[Math.floor(borderCells.length / 2)]
        : rng.pick(
            getTileEdgeCells(center).filter((c) => !usedEntranceKeys.has(hexKey(c))),
          );
    entrances.push(chosen);
    entranceDirs.push(dir);
    usedEntranceKeys.add(hexKey(chosen));
  }

  let targetLen: number;
  if (overrides?.pathLength != null) {
    targetLen = Math.max(9, Math.min(34, Math.round(overrides.pathLength)));
  } else {
    const baseTargetLen = getWaveTargetPathLength(waveNumber);
    const jitter = rng.int(-2, 3) + Math.round(frontierQualityBonus * 2);
    targetLen = Math.max(12, Math.min(34, baseTargetLen + jitter));
  }

  // Try a few entrance/exit cells under the no-touch rule before giving it up.
  let primaryPath: HexCoord[] | null = null;
  if (foreign.size > 0) {
    const nb = hexAdd(center, TILE_NEIGHBOR_OFFSETS[entranceDirs[0]]);
    const entranceOptions = [
      entrances[0],
      ...getSharedBorderCells(center, nb).filter(
        (c) => !hexEquals(c, entrances[0]) && !usedEntranceKeys.has(hexKey(c)) && !touchesForeign(c, foreign, null),
      ),
    ].slice(0, 7);
    const exits = exitOptions.length > 0 ? exitOptions : [exit];
    search: for (const ex of exits) {
      for (const en of entranceOptions) {
        if (hexEquals(en, ex)) continue;
        const p = generateWindingPathCore(center, en, ex, targetLen, rng, foreign, link);
        if (isValidPath(p, en, ex) && !p.some((c) => touchesForeign(c, foreign, hexEquals(c, ex) ? link : null))) {
          primaryPath = p;
          entrances[0] = en;
          exit = ex;
          break search;
        }
      }
    }
  }
  if (!primaryPath) primaryPath = generateWindingPath(center, entrances[0], exit, targetLen, rng, foreign, link);
  const paths: HexCoord[][] = [primaryPath];

  for (let i = 1; i < entrances.length; i++) {
    paths.push(generateSecondaryPath(center, entrances[i], primaryPath, rng, foreign));
  }

  const pathCellSet = new Set<string>();
  for (const p of paths) {
    for (const c of p) {
      pathCellSet.add(hexKey(c));
    }
  }

  const modifier =
    waveNumber <= 1 ? TILE_MODIFIER_POOL[0] : rng.pick(TILE_MODIFIER_POOL);

  const pathLength = primaryPath.length;
  const rewardMultiplier = Number(
    (getPathLengthRewardMultiplier(pathLength) * modifier.rewardMultiplier).toFixed(2),
  );

  return {
    id: tileId,
    index,
    center,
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
 * Computes frontier positions matching the actual spawn-point (entrance) sides of `furthestTile`.
 * When `furthestTile` has 1 entrance on 1 side, there is 1 frontier tile to reveal on that side.
 */
export function generateFrontierCandidates(
  existingTiles: TileData[],
  furthestTile: TileData,
  nextWaveNumber: number,
  rng: SeededRng,
  frontierQualityBonus: number = 0,
  overrides?: TileGenerationOverrides,
): FrontierCandidate[] {
  const occupiedCenters = new Set(existingTiles.map((t) => hexKey(t.center)));
  const parentDir = furthestTile.parentDirectionIdx ?? 0;

  // Use the exact outward sides that have entrances on `furthestTile`
  const entranceDirections =
    furthestTile.entranceDirs && furthestTile.entranceDirs.length > 0
      ? furthestTile.entranceDirs
      : [parentDir];

  const candidates: FrontierCandidate[] = [];
  for (const dir of entranceDirections) {
    const center = hexAdd(furthestTile.center, TILE_NEIGHBOR_OFFSETS[dir]);
    if (occupiedCenters.has(hexKey(center))) continue;
    if (!isInWedge(center)) continue;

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
      id: `frontier-${dir}-${hexKey(center)}`,
      center,
      parentTileId: furthestTile.id,
      directionIdx: dir,
      previewTile,
    });
  }

  // Dead end: back up to the newest tile with a free in-wedge side and open an exit there.
  if (candidates.length === 0) {
    const ordered = [...existingTiles].filter((t) => !t.isBase).sort((x, y) => y.index - x.index);
    for (const t of ordered) {
      const dirs = [0, 1, 2, 3, 4, 5].filter((d) => {
        const c = hexAdd(t.center, TILE_NEIGHBOR_OFFSETS[d]);
        return !occupiedCenters.has(hexKey(c)) && isInWedge(c);
      });
      if (dirs.length === 0) continue;
      for (const dir of dirs.slice(0, 3)) {
        const center = hexAdd(t.center, TILE_NEIGHBOR_OFFSETS[dir]);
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
          id: `frontier-${dir}-${hexKey(center)}`,
          center,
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

/** Checks whether a hex cell on a revealed non-base tile is buildable for a tower. */
export function isCellBuildable(
  cell: HexCoord,
  tiles: TileData[],
  occupiedTowerKeys: Set<string>,
): boolean {
  const key = hexKey(cell);
  if (occupiedTowerKeys.has(key)) return false;

  for (const tile of tiles) {
    if (tile.isBase) continue;
    if (hexDistance(cell, tile.center) <= TILE_RADIUS) {
      return !tile.pathCellKeys.includes(key);
    }
  }
  return false;
}

/** Helper to verify all 61 cells of a tile center. */
export function getTileCellKeys(center: HexCoord): string[] {
  return getTileCells(center).map(hexKey);
}
