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
      // Flying enemies ignore the winding path and go straight from entrance to exit
      result.push(tilePath[0]);
      result.push(tilePath[tilePath.length - 1]);
    } else if (mode === 'climbing') {
      // Climbing enemies cut corners across non-path cells adjacent to the path
      const cut = applyClimbingShortcuts(tilePath);
      result.push(...cut);
    } else {
      result.push(...tilePath);
    }

    if (!current.parentTileId) break;
    const parent = tileMap.get(current.parentTileId);
    if (!parent) break;

    if (parent.isBase) {
      result.push(parent.center);
      break;
    }

    // When entering the parent tile from current's exit, pick the closest entrance/path point on parent
    const lastCell = result[result.length - 1];
    let bestPathIdx = 0;
    let bestStartOffset = 0;
    let bestDist = Infinity;

    parent.paths.forEach((p, pIdx) => {
      p.forEach((cell, cIdx) => {
        const d = hexDistance(lastCell, cell);
        if (d < bestDist) {
          bestDist = d;
          bestPathIdx = pIdx;
          bestStartOffset = cIdx;
        }
      });
    });

    const parentPath = parent.paths[bestPathIdx] ?? parent.paths[0];
    if (parentPath) {
      const sliced = parentPath.slice(bestStartOffset);
      if (mode === 'flying') {
        result.push(sliced[sliced.length - 1]);
      } else if (mode === 'climbing') {
        result.push(...applyClimbingShortcuts(sliced));
      } else {
        result.push(...sliced);
      }
    }

    current = parent.parentTileId ? tileMap.get(parent.parentTileId) : undefined;
    useEntranceIdx = 0;
  }

  return deduplicateConsecutive(result);
}

/**
 * Climbing enemies can cut corners across a single non-path cell adjacent to the path
 * whenever doing so skips at least 2 path cells.
 */
function applyClimbingShortcuts(path: HexCoord[]): HexCoord[] {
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
