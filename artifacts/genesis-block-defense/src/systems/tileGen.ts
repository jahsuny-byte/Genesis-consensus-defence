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
  exit: HexCoord | null; // edge cell connecting toward parent tile
  paths: HexCoord[][]; // one path per entrance -> exit
  pathLength: number; // primary path length
  pathCellKeys: string[]; // all cells occupied by paths (non-buildable)
  rewardMultiplier: number;
  modifier: TileModifier | null;
  waveNumber: number; // wave that spawned on this tile
}

export interface FrontierCandidate {
  id: string;
  center: HexCoord;
  parentTileId: string;
  directionIdx: number;
  /** Pre-generated tile data so previewing stats (when >50% blocks found) matches exactly what gets revealed. */
  previewTile: TileData;
}

const TILE_MODIFIER_POOL: TileModifier[] = [
  { id: 'standard', label: 'Standard Sector', rewardMultiplier: 1.0, enemyHpMultiplier: 1.0 },
  { id: 'rich_vein', label: 'Rich Mempool (+20% Coin)', rewardMultiplier: 1.2, enemyHpMultiplier: 1.05 },
  { id: 'congested', label: 'High Fee Zone (+30% Coin, +15% HP)', rewardMultiplier: 1.3, enemyHpMultiplier: 1.15 },
  { id: 'clean_routing', label: 'Low Latency (-10% HP)', rewardMultiplier: 0.95, enemyHpMultiplier: 0.9 },
];

/**
 * Generates a simple non-self-overlapping path inside a radius-4 tile from `start` to `goal`
 * that winds to hit approximately `targetLength`.
 */
export function generateWindingPath(
  center: HexCoord,
  start: HexCoord,
  goal: HexCoord,
  targetLength: number,
  rng: SeededRng,
): HexCoord[] {
  const inTile = (h: HexCoord) => hexDistance(h, center) <= TILE_RADIUS;

  // 1. BFS shortest path from start to goal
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

  const occupied = new Set<string>(path.map(hexKey));
  const clampedTarget = Math.min(44, Math.max(path.length, targetLength));

  // 2. Iteratively insert 2-cell or 1-cell detours to hit clampedTarget
  let attempts = 0;
  const maxAttempts = 400;
  while (path.length < clampedTarget && attempts < maxAttempts) {
    attempts++;
    const idx = rng.int(0, path.length - 2);
    const a = path[idx];
    const b = path[idx + 1];

    // Try 2-cell detour: a -> u -> v -> b (increases length by 2)
    if (path.length + 2 <= clampedTarget + 1) {
      const aNeighbors = rng.shuffle(
        hexNeighbors(a).filter((n) => inTile(n) && !occupied.has(hexKey(n))),
      );
      let inserted = false;
      for (const u of aNeighbors) {
        // Count how many existing path cells touch u (prefer open space)
        const uPathTouches = hexNeighbors(u).filter((n) => occupied.has(hexKey(n))).length;
        if (uPathTouches > 2) continue;

        const uNeighbors = rng.shuffle(
          hexNeighbors(u).filter(
            (v) =>
              inTile(v) &&
              !occupied.has(hexKey(v)) &&
              hexDistance(v, b) === 1,
          ),
        );
        for (const v of uNeighbors) {
          const vPathTouches = hexNeighbors(v).filter((n) => occupied.has(hexKey(n))).length;
          if (vPathTouches > 2) continue;

          path.splice(idx + 1, 0, u, v);
          occupied.add(hexKey(u));
          occupied.add(hexKey(v));
          inserted = true;
          break;
        }
        if (inserted) break;
      }
      if (inserted) continue;
    }

    // Try 1-cell bump: a -> u -> b (increases length by 1)
    const commonFree = rng.shuffle(
      hexNeighbors(a).filter(
        (u) => inTile(u) && !occupied.has(hexKey(u)) && hexDistance(u, b) === 1,
      ),
    );
    if (commonFree.length > 0) {
      const u = commonFree[0];
      path.splice(idx + 1, 0, u);
      occupied.add(hexKey(u));
      continue;
    }

    // Relaxed 2-cell detour if still below target after half attempts
    if (attempts > 120 && path.length < clampedTarget) {
      const aNeighbors = rng.shuffle(
        hexNeighbors(a).filter((n) => inTile(n) && !occupied.has(hexKey(n))),
      );
      for (const u of aNeighbors) {
        const uNeighbors = rng.shuffle(
          hexNeighbors(u).filter(
            (v) =>
              inTile(v) &&
              !occupied.has(hexKey(v)) &&
              hexDistance(v, b) === 1,
          ),
        );
        if (uNeighbors.length > 0) {
          const v = uNeighbors[0];
          path.splice(idx + 1, 0, u, v);
          occupied.add(hexKey(u));
          occupied.add(hexKey(v));
          break;
        }
      }
    }
  }

  return path;
}

/**
 * Finds a secondary path from an additional entrance that merges into the primary path
 * or reaches the exit directly.
 */
function generateSecondaryPath(
  center: HexCoord,
  entrance: HexCoord,
  primaryPath: HexCoord[],
  rng: SeededRng,
): HexCoord[] {
  const inTile = (h: HexCoord) => hexDistance(h, center) <= TILE_RADIUS;
  const primaryIndex = new Map<string, number>();
  primaryPath.forEach((c, idx) => primaryIndex.set(hexKey(c), idx));

  if (primaryIndex.has(hexKey(entrance))) {
    return primaryPath.slice(primaryIndex.get(hexKey(entrance))!);
  }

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
 */
export function generateTile(
  tileId: string,
  index: number,
  parentTile: TileData,
  directionIdx: number,
  waveNumber: number,
  rng: SeededRng,
  frontierQualityBonus: number = 0,
): TileData {
  const offset = TILE_NEIGHBOR_OFFSETS[directionIdx];
  const center = hexAdd(parentTile.center, offset);

  // Exit is on the border facing parentTile
  const borderToParent = getSharedBorderCells(center, parentTile.center);
  const exit =
    borderToParent.length > 0
      ? borderToParent[Math.floor(borderToParent.length / 2)]
      : getTileEdgeCells(center)[0];

  // Candidate entrance directions: the 3 outward directions (not back toward parent)
  const oppositeDir = (directionIdx + 3) % 6;
  const outwardDirs = [
    directionIdx,
    (directionIdx + 1) % 6,
    (directionIdx + 5) % 6,
    (directionIdx + 2) % 6,
    (directionIdx + 4) % 6,
  ].filter((d) => d !== oppositeDir);

  const entranceCount = Math.min(outwardDirs.length, getWaveEntranceCount(waveNumber));
  const entrances: HexCoord[] = [];
  const usedEntranceKeys = new Set<string>([hexKey(exit)]);

  for (let i = 0; i < entranceCount; i++) {
    const dir = outwardDirs[i];
    const neighborCenter = hexAdd(center, TILE_NEIGHBOR_OFFSETS[dir]);
    const borderCells = getSharedBorderCells(center, neighborCenter).filter(
      (c) => !usedEntranceKeys.has(hexKey(c)),
    );
    const chosen =
      borderCells.length > 0
        ? borderCells[Math.floor(borderCells.length / 2)]
        : rng.pick(
            getTileEdgeCells(center).filter((c) => !usedEntranceKeys.has(hexKey(c))),
          );
    entrances.push(chosen);
    usedEntranceKeys.add(hexKey(chosen));
  }

  const baseTargetLen = getWaveTargetPathLength(waveNumber);
  const jitter = rng.int(-2, 3) + Math.round(frontierQualityBonus * 2);
  const targetLen = Math.max(12, Math.min(40, baseTargetLen + jitter));

  const primaryPath = generateWindingPath(center, entrances[0], exit, targetLen, rng);
  const paths: HexCoord[][] = [primaryPath];

  for (let i = 1; i < entrances.length; i++) {
    paths.push(generateSecondaryPath(center, entrances[i], primaryPath, rng));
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
    exit,
    paths,
    pathLength,
    pathCellKeys: Array.from(pathCellSet),
    rewardMultiplier,
    modifier,
    waveNumber,
  };
}

/**
 * Computes the 3 frontier positions outward of the furthest tile on its non-base edges.
 */
export function generateFrontierCandidates(
  existingTiles: TileData[],
  furthestTile: TileData,
  nextWaveNumber: number,
  rng: SeededRng,
  frontierQualityBonus: number = 0,
): FrontierCandidate[] {
  const occupiedCenters = new Set(existingTiles.map((t) => hexKey(t.center)));
  const parentDir = furthestTile.parentDirectionIdx ?? 0;

  // Prefer the 3 forward/outward directions: straight ahead, +60 deg, -60 deg
  const preferredDirs = [
    parentDir,
    (parentDir + 1) % 6,
    (parentDir + 5) % 6,
    (parentDir + 2) % 6,
    (parentDir + 4) % 6,
  ];

  const candidates: FrontierCandidate[] = [];
  for (const dir of preferredDirs) {
    if (candidates.length >= 3) break;
    const center = hexAdd(furthestTile.center, TILE_NEIGHBOR_OFFSETS[dir]);
    if (occupiedCenters.has(hexKey(center))) continue;

    const previewTile = generateTile(
      `tile-${existingTiles.length}`,
      existingTiles.length,
      furthestTile,
      dir,
      nextWaveNumber,
      rng,
      frontierQualityBonus,
    );

    candidates.push({
      id: `frontier-${dir}-${hexKey(center)}`,
      center,
      parentTileId: furthestTile.id,
      directionIdx: dir,
      previewTile,
    });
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
