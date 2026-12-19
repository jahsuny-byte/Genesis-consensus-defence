import { HEX_SIZE, hexKey, hexNeighbors, hexToPixel, pixelToHex, type HexCoord, type Point2D } from '@/core/hex';
import { triCells } from '@/core/tri';
import { ENEMY_DEFINITIONS, type EnemyTypeId } from '@/data/enemies';
import { MAZE_CONFIG } from '@/data/tileBias';
import type { CombatEnemy } from './combat';
import { bfsPath } from './maze';
import { applyClimbingShortcuts } from './pathing';
import { computePathTotalLength } from './spawning';
import { getTileCellsOf, type TileData } from './tileGen';

/**
 * Board-wide free mazing. A player's revealed tiles form one open area (no walls between
 * tiles). Creeps leave the mempool centre and walk to an entrance of the newest tile,
 * around rocks and buildings. Most take the shortest route; the rest take a detour.
 */

export const ORIGIN: HexCoord = { q: 0, r: 0 };

const MEMPOOL_KEYS = new Set([hexKey(ORIGIN), ...triCells({ i: 0, j: 0, up: true }).map(hexKey)]);

export function inMempool(c: HexCoord): boolean {
  return MEMPOOL_KEYS.has(hexKey(c));
}

/**
 * Walkable cells: this wedge's mempool cells (never buildable), plus revealed tile cells
 * minus rocks and buildings. Tiles and the mempool are open to each other, so creeps can
 * leave the mempool on any side.
 */
export function boardOpenCells(tiles: TileData[], blocked: ReadonlySet<string>): Set<string> {
  const open = new Set<string>(MEMPOOL_KEYS);
  for (const t of tiles) {
    if (t.isBase) continue;
    const rocks = new Set(t.obstacleKeys ?? []);
    for (const c of getTileCellsOf(t)) {
      const k = hexKey(c);
      if (!rocks.has(k) && !blocked.has(k)) open.add(k);
    }
  }
  return open;
}

/** Mempool exits: open tile cells next to the mempool. */
export function mempoolExits(open: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const k of MEMPOOL_KEYS) {
    const [q, r] = k.split(',').map(Number);
    for (const n of hexNeighbors({ q, r })) {
      const nk = hexKey(n);
      if (open.has(nk) && !MEMPOOL_KEYS.has(nk)) out.add(nk);
    }
  }
  return [...out];
}

/** The tile creeps leak out of: the active wave tile, or else the newest tile. */
export function goalTile(tiles: TileData[], activeTileId: string | null): TileData | null {
  const byId = activeTileId ? tiles.find((t) => t.id === activeTileId) : undefined;
  if (byId && !byId.isBase) return byId;
  for (let i = tiles.length - 1; i >= 0; i--) if (!tiles[i].isBase) return tiles[i];
  return null;
}

/** Deterministic noise in [0, 1) per (seed, cell). */
function cellNoise(seed: number, key: string): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function bfsDist(open: ReadonlySet<string>, from: HexCoord): Map<string, number> {
  const dist = new Map<string, number>([[hexKey(from), 0]]);
  const q: HexCoord[] = [from];
  for (let h = 0; h < q.length; h++) {
    const d = dist.get(hexKey(q[h]))!;
    for (const n of hexNeighbors(q[h])) {
      const k = hexKey(n);
      if (!open.has(k) || dist.has(k)) continue;
      dist.set(k, d + 1);
      q.push(n);
    }
  }
  return dist;
}

/**
 * A detour: walk via a side cell chosen by `seed`, so the route is strictly longer than
 * the shortest one, by at most MAZE_CONFIG.detourMaxExtra. Start may be blocked.
 */
export function detourPath(open: ReadonlySet<string>, start: HexCoord, goal: HexCoord, seed: number): HexCoord[] | null {
  const fromStart = bfsDist(open, start);
  const L = fromStart.get(hexKey(goal));
  if (L === undefined) return null;
  const fromGoal = bfsDist(open, goal);
  const maxLen = Math.max(L + 2, Math.floor(L * (1 + MAZE_CONFIG.detourMaxExtra)));
  const picks: string[] = [];
  for (const [k, ds] of fromStart) {
    const dg = fromGoal.get(k);
    if (dg === undefined) continue;
    if (ds + dg > L && ds + dg <= maxLen) picks.push(k);
  }
  if (picks.length === 0) return noisyPath(open, start, goal, seed);
  picks.sort();
  const [q, r] = picks[Math.floor(cellNoise(seed, 'via') * picks.length)].split(',').map(Number);
  const via = { q, r };
  const a = bfsPath(open, start, via);
  const b = bfsPath(open, via, goal);
  if (!a || !b) return noisyPath(open, start, goal, seed);
  return [...a, ...b.slice(1)];
}

/** Cheapest path with random cell costs. Start may be blocked. */
function noisyPath(open: ReadonlySet<string>, start: HexCoord, goal: HexCoord, seed: number): HexCoord[] | null {
  const goalKey = hexKey(goal);
  if (!open.has(goalKey)) return null;
  const amp = 3;
  const dist = new Map<string, number>([[hexKey(start), 0]]);
  const came = new Map<string, HexCoord | null>([[hexKey(start), null]]);
  // Binary heap of [cost, cell].
  const heap: [number, HexCoord][] = [[0, start]];
  const push = (item: [number, HexCoord]) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = (): [number, HexCoord] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length > 0) {
    const [d, cur] = pop();
    const ck = hexKey(cur);
    if (d > (dist.get(ck) ?? Infinity)) continue;
    if (ck === goalKey) break;
    for (const n of hexNeighbors(cur)) {
      const k = hexKey(n);
      if (!open.has(k)) continue;
      const nd = d + 1 + amp * cellNoise(seed, k);
      if (nd < (dist.get(k) ?? Infinity)) {
        dist.set(k, nd);
        came.set(k, cur);
        push([nd, n]);
      }
    }
  }
  if (!came.has(goalKey)) return null;
  const path: HexCoord[] = [];
  let cur: HexCoord | null = goal;
  while (cur) {
    path.push(cur);
    cur = came.get(hexKey(cur)) ?? null;
  }
  return path.reverse();
}

/** Route from `start` to `goal`: shortest when seed is null, else a seeded detour. */
export function routeFrom(open: ReadonlySet<string>, start: HexCoord, goal: HexCoord, seed: number | null): HexCoord[] | null {
  return seed === null ? bfsPath(open, start, goal) : detourPath(open, start, goal, seed);
}

/** Shortest route per goal entrance, mempool centre -> entrance. Falls back to ignoring buildings. */
export function computeRoutes(tiles: TileData[], goal: TileData | null, blocked: ReadonlySet<string>): HexCoord[][] {
  if (!goal) return [];
  const open = boardOpenCells(tiles, blocked);
  const loose = boardOpenCells(tiles, new Set());
  return goal.entrances.map((en) => bfsPath(open, ORIGIN, en) ?? bfsPath(loose, ORIGIN, en) ?? [ORIGIN, en]);
}

/**
 * No-blocking rule, for every exit: building on `cell` may close an exit only by standing
 * on it. Every other mempool exit that could reach a leak entrance must still reach it.
 */
export function keepsBoardOpen(cell: HexCoord, tiles: TileData[], goal: TileData | null, blocked: ReadonlySet<string>): boolean {
  if (!goal) return true;
  const k = hexKey(cell);
  if (goal.entrances.some((e) => hexKey(e) === k)) return false;
  const before = boardOpenCells(tiles, blocked);
  const next = new Set(blocked);
  next.add(k);
  const after = boardOpenCells(tiles, next);
  const exitsAfter = mempoolExits(after);
  if (exitsAfter.length === 0) return false;
  for (const en of goal.entrances) {
    const reachBefore = bfsDist(before, en);
    const reachAfter = bfsDist(after, en);
    if (!reachAfter.has(hexKey(ORIGIN))) return false;
    for (const ex of exitsAfter) if (reachBefore.has(ex) && !reachAfter.has(ex)) return false;
  }
  return true;
}

/** Splits the routes into per-tile runs so each tile knows which of its cells are on a route. */
export function applyRoutesToTiles(tiles: TileData[], routes: HexCoord[][]): TileData[] {
  const owner = new Map<string, string>();
  for (const t of tiles) if (!t.isBase) for (const c of getTileCellsOf(t)) owner.set(hexKey(c), t.id);
  const runs = new Map<string, HexCoord[][]>();
  for (const route of routes) {
    let cur: HexCoord[] = [];
    let curTile: string | undefined;
    const flush = () => {
      if (curTile && cur.length > 0) {
        const list = runs.get(curTile) ?? [];
        list.push(cur);
        runs.set(curTile, list);
      }
      cur = [];
    };
    for (const c of route) {
      const t = owner.get(hexKey(c));
      if (t !== curTile) {
        flush();
        curTile = t;
      }
      if (t) cur.push(c);
    }
    flush();
  }
  return tiles.map((t) => {
    if (t.isBase) return t;
    const paths = runs.get(t.id) ?? [];
    const keys = new Set<string>();
    for (const p of paths) for (const c of p) keys.add(hexKey(c));
    return { ...t, paths, pathCellKeys: Array.from(keys) };
  });
}

/** Flyers skip the maze: mempool, then each tile's exit and link entrance, out to the goal. */
export function flyingRoute(goal: TileData, entranceIdx: number, tiles: TileData[]): HexCoord[] {
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const inward: HexCoord[] = [];
  let cur: TileData | undefined = goal;
  let idx = entranceIdx;
  while (cur && !cur.isBase) {
    const en = cur.entrances[idx] ?? cur.entrances[0];
    if (en) inward.push(en);
    if (cur.exit) inward.push(cur.exit);
    const parent: TileData | undefined = cur.parentTileId ? byId.get(cur.parentTileId) : undefined;
    if (parent && !parent.isBase) idx = Math.max(0, parent.entranceDirs.indexOf(cur.parentDirectionIdx ?? -1));
    cur = parent;
  }
  inward.push(ORIGIN);
  return inward.reverse();
}

function modeOf(type: EnemyTypeId): 'ground' | 'flying' | 'climbing' {
  const f = ENEMY_DEFINITIONS[type].flags;
  return f.flying ? 'flying' : f.climbing ? 'climbing' : 'ground';
}

/** Rolls whether a creep takes the shortest route; returns a detour seed otherwise. */
export function rollDetourSeed(shortestShare: number, roll: number, seedSource: number): number | null {
  return roll < shortestShare ? null : (seedSource >>> 0) || 1;
}

/** Outward hex route for one creep from `start` (the mempool at spawn). */
export function creepHexRoute(
  type: EnemyTypeId,
  tiles: TileData[],
  goal: TileData,
  entranceIdx: number,
  blocked: ReadonlySet<string>,
  detourSeed: number | null,
  start: HexCoord = ORIGIN,
): HexCoord[] {
  const mode = modeOf(type);
  const idx = Math.max(0, Math.min(entranceIdx, goal.entrances.length - 1));
  if (mode === 'flying') return flyingRoute(goal, idx, tiles);
  const target = goal.entrances[idx];
  const open = boardOpenCells(tiles, blocked);
  let route = routeFrom(open, start, target, detourSeed) ?? bfsPath(boardOpenCells(tiles, new Set()), start, target) ?? [start, target];
  if (mode === 'climbing') route = applyClimbingShortcuts(route);
  return route;
}

export function hexRouteToPixels(route: HexCoord[]): Point2D[] {
  return route.map((c) => hexToPixel(c, HEX_SIZE));
}

/**
 * After buildings change, a live ground creep re-plans from where it stands to its goal,
 * keeping its own choice of shortest route or detour.
 */
export function repathEnemy(enemy: CombatEnemy, tiles: TileData[], goal: TileData, blocked: ReadonlySet<string>): void {
  if (!enemy.alive || enemy.leaked) return;
  if (modeOf(enemy.type) === 'flying') return;
  let idx = enemy.goalIdx;
  if (idx === undefined) {
    const end = enemy.path[enemy.path.length - 1];
    const endKey = end ? hexKey(pixelToHex(end, HEX_SIZE)) : '';
    idx = Math.max(0, goal.entrances.findIndex((e) => hexKey(e) === endKey));
  }
  const here = pixelToHex({ x: enemy.x, y: enemy.y }, HEX_SIZE);
  const route = creepHexRoute(enemy.type, tiles, goal, idx, blocked, enemy.detourSeed ?? null, here);
  const path = [{ x: enemy.x, y: enemy.y }, ...hexRouteToPixels(route.slice(1))];
  enemy.path = path;
  enemy.waypointIdx = Math.min(1, path.length - 1);
  enemy.totalPathLength = enemy.distanceTraveled + computePathTotalLength(path);
}
