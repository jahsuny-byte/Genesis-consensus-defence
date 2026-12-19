import { hexKey, hexNeighbors, type HexCoord } from '@/core/hex';
import type { SeededRng } from '@/core/rng';
import { MAZE_CONFIG } from '@/data/tileBias';

/**
 * Free mazing. Each tile is walled off from its neighbours except where its exit meets
 * the parent's entrance, so creeps route inside a tile from its exit (mempool side) to
 * the entrance leading outward. Rocks and buildings block cells; creeps take the
 * shortest open route. A placement that would cut a tile's exit from any of its
 * entrances is refused, so every tile has a finite maximum maze length.
 */

export interface MazeTile {
  isBase: boolean;
  entrances: HexCoord[];
  exit: HexCoord | null;
  obstacleKeys?: string[];
}

/** Shortest path over `open` cell keys from start to goal (start may be blocked). */
export function bfsPath(
  open: ReadonlySet<string>,
  start: HexCoord,
  goal: HexCoord,
): HexCoord[] | null {
  const goalKey = hexKey(goal);
  if (!open.has(goalKey)) return null;
  const startKey = hexKey(start);
  const came = new Map<string, HexCoord | null>([[startKey, null]]);
  const queue: HexCoord[] = [start];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (hexKey(cur) === goalKey) break;
    for (const n of hexNeighbors(cur)) {
      const k = hexKey(n);
      if (came.has(k) || !open.has(k)) continue;
      came.set(k, cur);
      queue.push(n);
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

/** Open cells of a tile: its cells minus rocks and `blocked` (buildings). */
export function openCells(
  cells: HexCoord[],
  obstacleKeys: readonly string[] | undefined,
  blocked: ReadonlySet<string>,
): Set<string> {
  const rocks = new Set(obstacleKeys ?? []);
  const open = new Set<string>();
  for (const c of cells) {
    const k = hexKey(c);
    if (!rocks.has(k) && !blocked.has(k)) open.add(k);
  }
  return open;
}

/** Shortest route per entrance, entrance -> exit. Null where an entrance is cut off. */
export function routeTile(
  tile: MazeTile,
  cells: HexCoord[],
  blocked: ReadonlySet<string>,
): (HexCoord[] | null)[] {
  if (tile.isBase || !tile.exit) return [];
  const open = openCells(cells, tile.obstacleKeys, blocked);
  return tile.entrances.map((en) => bfsPath(open, en, tile.exit!));
}

/** True when every entrance of the tile can still reach its exit. */
export function tileConnected(tile: MazeTile, cells: HexCoord[], blocked: ReadonlySet<string>): boolean {
  if (tile.isBase || !tile.exit) return true;
  return routeTile(tile, cells, blocked).every((p) => p !== null);
}

/**
 * Scatters rocks over a tile, in small clusters, keeping every entrance connected to
 * the exit. `reserved` cells (exit, entrances) never get rocks.
 */
export function generateObstacles(
  cells: HexCoord[],
  exit: HexCoord,
  entrances: HexCoord[],
  rng: SeededRng,
  share: number = MAZE_CONFIG.obstacleShare,
): string[] {
  const reserved = new Set([exit, ...entrances].map(hexKey));
  const free = cells.filter((c) => !reserved.has(hexKey(c)));
  const target = Math.round(free.length * Math.max(0, Math.min(0.6, share)));
  const rocks = new Set<string>();
  const tile: MazeTile = { isBase: false, entrances, exit, obstacleKeys: [] };
  const ok = () => {
    tile.obstacleKeys = [...rocks];
    return tileConnected(tile, cells, new Set());
  };
  const tryAdd = (c: HexCoord): boolean => {
    const k = hexKey(c);
    if (rocks.has(k) || reserved.has(k)) return false;
    rocks.add(k);
    if (ok()) return true;
    rocks.delete(k);
    return false;
  };
  const cellKeys = new Set(cells.map(hexKey));
  let guard = 0;
  for (const seed of rng.shuffle(free)) {
    if (rocks.size >= target || guard++ > free.length * 3) break;
    if (!tryAdd(seed)) continue;
    // Grow a short wall from the seed.
    let tip = seed;
    while (rocks.size < target && rng.chance(MAZE_CONFIG.clusterChance)) {
      const nbs = rng.shuffle(hexNeighbors(tip).filter((n) => cellKeys.has(hexKey(n))));
      const next = nbs.find((n) => tryAdd(n));
      if (!next) break;
      tip = next;
    }
  }
  return [...rocks];
}
