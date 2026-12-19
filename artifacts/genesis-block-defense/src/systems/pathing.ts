import {
  HEX_SIZE,
  hexDistance,
  hexKey,
  hexNeighbors,
  hexToPixel,
  type HexCoord,
  type Point2D,
} from '@/core/hex';
import type { TileData } from './tileGen';

/**
 * Builds the full chain of waypoints (in world pixel coordinates) from a given entrance
 * on `startTile` all the way through parent tiles to the base center.
 */
export function buildFullPixelPath(
  startTile: TileData,
  entranceIndex: number,
  tileMap: Map<string, TileData>,
  mode: 'ground' | 'flying' | 'climbing',
): Point2D[] {
  const hexWaypoints = buildFullHexPath(startTile, entranceIndex, tileMap, mode);
  return hexWaypoints.map((h) => hexToPixel(h, HEX_SIZE));
}

export function buildFullHexPath(
  startTile: TileData,
  entranceIndex: number,
  tileMap: Map<string, TileData>,
  mode: 'ground' | 'flying' | 'climbing',
): HexCoord[] {
  const result: HexCoord[] = [];
  let current: TileData | undefined = startTile;
  let useEntranceIdx = entranceIndex;

  while (current) {
    if (current.isBase) {
      result.push(current.center);
      break;
    }
    const tilePath = current.paths[useEntranceIdx] ?? current.paths[0];
    if (!tilePath || tilePath.length === 0) {
      if (current.exit) result.push(current.exit);
    } else if (mode === 'flying') {
      // Flyers ignore the maze: straight from entrance to exit.
      result.push(tilePath[0], tilePath[tilePath.length - 1]);
    } else if (mode === 'climbing') {
      result.push(...applyClimbingShortcuts(tilePath));
    } else {
      result.push(...tilePath);
    }
    if (!current.parentTileId) break;
    const parent = tileMap.get(current.parentTileId);
    if (!parent) break;
    // Enter the parent through the entrance on the shared side.
    useEntranceIdx = Math.max(0, parent.entranceDirs.indexOf(current.parentDirectionIdx ?? -1));
    current = parent;
  }

  return deduplicateConsecutive(result);
}

/**
 * Climbing enemies can cut corners across a single non-path cell adjacent to the path
 * whenever doing so skips at least 2 path cells.
 */
export function applyClimbingShortcuts(path: HexCoord[]): HexCoord[] {
  if (path.length < 4) return [...path];
  const out: HexCoord[] = [];
  let i = 0;

  while (i < path.length) {
    out.push(path[i]);
    // Look ahead for a 2-step corner cut via an adjacent non-path bridge cell
    let jumped = false;
    const maxLook = Math.min(path.length - 1, i + 6);
    for (let j = maxLook; j >= i + 3; j--) {
      const d = hexDistance(path[i], path[j]);
      if (d === 1) {
        i = j;
        jumped = true;
        break;
      }
      if (d === 2) {
        // Find a shared neighbor (can be a non-path cell) to cut the corner
        const nA = hexNeighbors(path[i]);
        const bridge = nA.find((c) => hexDistance(c, path[j]) === 1);
        if (bridge) {
          out.push(bridge);
          i = j;
          jumped = true;
          break;
        }
      }
    }
    if (!jumped) {
      i += 1;
    }
  }

  return out;
}

function deduplicateConsecutive(coords: HexCoord[]): HexCoord[] {
  const out: HexCoord[] = [];
  for (const c of coords) {
    if (out.length === 0 || hexKey(out[out.length - 1]) !== hexKey(c)) {
      out.push(c);
    }
  }
  return out;
}
