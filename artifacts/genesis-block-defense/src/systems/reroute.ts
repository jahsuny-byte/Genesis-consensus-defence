import { HEX_SIZE, hexDistance, hexKey, hexToPixel, pixelToHex, type HexCoord } from '@/core/hex';
import { ENEMY_DEFINITIONS } from '@/data/enemies';
import type { CombatEnemy } from './combat';
import { bfsPath, openCells } from './maze';
import { buildFullHexPath } from './pathing';
import { computePathTotalLength } from './spawning';
import { findTileAt, getTileCellsOf, withRoutes, type TileData } from './tileGen';

/** Recomputes every tile's routes around `blocked` (building) cells. */
export function rerouteTiles(tiles: TileData[], blocked: ReadonlySet<string>): TileData[] {
  return tiles.map((t) => withRoutes(t, blocked));
}

/**
 * True when building on `cell` keeps every entrance of its tile connected to the exit
 * (the no-blocking rule).
 */
export function keepsTileOpen(cell: HexCoord, tiles: TileData[], blocked: ReadonlySet<string>): boolean {
  const tile = findTileAt(cell, tiles);
  if (!tile || tile.isBase || !tile.exit) return true;
  const next = new Set(blocked);
  next.add(hexKey(cell));
  const open = openCells(getTileCellsOf(tile), tile.obstacleKeys, next);
  return tile.entrances.every((e) => bfsPath(open, e, tile.exit!) !== null);
}

/**
 * Moves a live ground creep onto the new outward route after buildings change. It walks
 * from where it stands, around rocks and buildings in its current tile, to the nearest
 * cell of the new route, then follows the route out.
 */
export function repathEnemy(
  enemy: CombatEnemy,
  activeTile: TileData,
  tileMap: Map<string, TileData>,
  tiles: TileData[],
  blocked: ReadonlySet<string>,
): void {
  if (!enemy.alive || enemy.leaked) return;
  const def = ENEMY_DEFINITIONS[enemy.type];
  if (def.flags.flying) return;
  const mode = def.flags.climbing ? 'climbing' : 'ground';
  // Outward routes (mempool -> entrance), one per entrance; keep the one this creep was on.
  const end = enemy.path[enemy.path.length - 1];
  const routes = activeTile.entrances.map((_, i) => buildFullHexPath(activeTile, i, tileMap, mode).reverse());
  if (routes.length === 0) return;
  let route = routes[0];
  if (end) {
    const endHex = pixelToHex(end, HEX_SIZE);
    route = routes.find((r) => hexKey(r[r.length - 1]) === hexKey(endHex)) ?? route;
  }
  const here = pixelToHex({ x: enemy.x, y: enemy.y }, HEX_SIZE);
  const idx = new Map<string, number>();
  route.forEach((c, i) => { if (!idx.has(hexKey(c))) idx.set(hexKey(c), i); });

  let bridge: HexCoord[] = [];
  let joinAt = idx.get(hexKey(here));
  if (joinAt === undefined) {
    const tile = findTileAt(here, tiles);
    if (tile && !tile.isBase) {
      const open = openCells(getTileCellsOf(tile), tile.obstacleKeys, blocked);
      // Nearest route cell inside this tile, by walking distance.
      let best: HexCoord[] | null = null;
      for (const c of route) {
        if (!open.has(hexKey(c))) continue;
        if (best && hexDistance(here, c) >= best.length) continue;
        const p = bfsPath(open, here, c);
        if (p && (!best || p.length < best.length)) best = p;
      }
      if (best) {
        joinAt = idx.get(hexKey(best[best.length - 1]));
        bridge = best.slice(1, -1);
      }
    }
    if (joinAt === undefined) {
      let bestD = Infinity;
      route.forEach((c, i) => {
        const d = hexDistance(here, c);
        if (d < bestD) { bestD = d; joinAt = i; }
      });
    }
  }
  const cells = [...bridge, ...route.slice(joinAt ?? 0)];
  const path = [{ x: enemy.x, y: enemy.y }, ...cells.map((c) => hexToPixel(c, HEX_SIZE))];
  enemy.path = path;
  enemy.waypointIdx = Math.min(1, path.length - 1);
  enemy.totalPathLength = enemy.distanceTraveled + computePathTotalLength(path);
}
