import { HEX_SIZE, TILE_RADIUS, getTileCells, hexKey, hexNeighbors, hexToPixel, type HexCoord, type Point2D } from './hex';

/**
 * Triangle tiles. Every board grows inside wedge 0 = cells { q >= 1, r >= 0 }, which,
 * rotated by 60 degrees k times, partitions the plane around the mempool exactly.
 *
 * Wedge-local coords: a = q - 1, b = r. The wedge is cut into parallelograms of side
 * TRI_SIDE, each split into an "up" triangle (x + y < TRI_SIDE, 21 cells) and a "down"
 * triangle (x + y >= TRI_SIDE, 15 cells). up(0,0) plus the origin is the mempool slice.
 * The first player tile is always down(0,0) and also takes the slice's two outer corners
 * (17 cells), so the mempool is a 127-cell hexagon minus 12 corner cells (115).
 */
export const TRI_SIDE = TILE_RADIUS; // 6: up tiles 21 cells, down tiles 15, mempool 127

export interface TriId {
  i: number;
  j: number;
  up: boolean;
}

export function triKey(t: TriId): string {
  return `${t.i},${t.j},${t.up ? 'u' : 'd'}`;
}

export function triEquals(a: TriId, b: TriId): boolean {
  return a.i === b.i && a.j === b.j && a.up === b.up;
}

export function isMempoolTri(t: TriId): boolean {
  return t.up && t.i === 0 && t.j === 0;
}

export function isTriInWedge(t: TriId): boolean {
  return t.i >= 0 && t.j >= 0;
}

/** First player tile, adjacent to the mempool. */
export const FIRST_TRI: TriId = { i: 0, j: 0, up: false };

/**
 * The mempool slice up(0,0) has sides of TRI_SIDE cells but the first tile down(0,0) only
 * TRI_SIDE - 1, so two mempool corner cells would stick out onto the outer edge, where
 * creeps can pass but nobody can build. They belong to the first tile instead.
 */
export const FIRST_TILE_CORNERS: HexCoord[] = [
  { q: TRI_SIDE, r: 0 },
  { q: 1, r: TRI_SIDE - 1 },
];

function isFirstTileCorner(h: HexCoord): boolean {
  return FIRST_TILE_CORNERS.some((c) => c.q === h.q && c.r === h.r);
}

/** Triangle containing a wedge-0 cell, or null if the cell is outside wedge 0. */
export function cellToTri(h: HexCoord): TriId | null {
  if (isFirstTileCorner(h)) return FIRST_TRI;
  const a = h.q - 1;
  const b = h.r;
  if (a < 0 || b < 0) return null;
  const i = Math.floor(a / TRI_SIDE);
  const j = Math.floor(b / TRI_SIDE);
  const x = a - TRI_SIDE * i;
  const y = b - TRI_SIDE * j;
  return { i, j, up: x + y < TRI_SIDE };
}

const cellCache = new Map<string, HexCoord[]>();

export function triCells(t: TriId): HexCoord[] {
  const k = triKey(t);
  let cells = cellCache.get(k);
  if (!cells) {
    cells = [];
    for (let y = 0; y < TRI_SIDE; y++) {
      for (let x = 0; x < TRI_SIDE; x++) {
        if ((x + y < TRI_SIDE) !== t.up) continue;
        const c = { q: TRI_SIDE * t.i + x + 1, r: TRI_SIDE * t.j + y };
        if (isMempoolTri(t) && isFirstTileCorner(c)) continue;
        cells.push(c);
      }
    }
    if (triEquals(t, FIRST_TRI)) cells.push(...FIRST_TILE_CORNERS);
    cellCache.set(k, cells);
  }
  return cells;
}

/** The 3 side-sharing triangles, in a fixed order (may include out-of-wedge ids). */
export function triNeighbors(t: TriId): TriId[] {
  if (t.up) {
    return [
      { i: t.i, j: t.j, up: false },
      { i: t.i - 1, j: t.j, up: false },
      { i: t.i, j: t.j - 1, up: false },
    ];
  }
  return [
    { i: t.i, j: t.j, up: true },
    { i: t.i + 1, j: t.j, up: true },
    { i: t.i, j: t.j + 1, up: true },
  ];
}

export function trisShareSide(a: TriId, b: TriId): boolean {
  return triNeighbors(a).some((n) => triEquals(n, b));
}

/** Pixel centroid of a triangle (wedge 0, unrotated). */
export function triCentroid(t: TriId): Point2D {
  const cells = triCells(t);
  let x = 0;
  let y = 0;
  for (const c of cells) {
    const p = hexToPixel(c, HEX_SIZE);
    x += p.x;
    y += p.y;
  }
  return { x: x / cells.length, y: y / cells.length };
}

/** The tile cell nearest the centroid, used as the tile's anchor ("center"). */
export function triAnchor(t: TriId): HexCoord {
  const c = triCentroid(t);
  let best = triCells(t)[0];
  let bestD = Infinity;
  for (const h of triCells(t)) {
    const p = hexToPixel(h, HEX_SIZE);
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d < bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}

/** Cells of `t` that touch a cell of `n` (the border facing `n`). */
export function triBorderCells(t: TriId, n: TriId): HexCoord[] {
  const other = new Set(
    isMempoolTri(n) ? MEMPOOL_CELLS.map(hexKey) : triCells(n).map(hexKey),
  );
  return triCells(t).filter((c) => hexNeighbors(c).some((nb) => other.has(hexKey(nb))));
}

/** Rotates a cell 60 degrees about the origin (wedge k -> k + 1). */
function rot60(h: HexCoord): HexCoord {
  return { q: -h.r, r: h.q + h.r };
}

/** First-tile corner cells of all six wedges. */
const ALL_CORNER_KEYS = (() => {
  const out = new Set<string>();
  for (let c of FIRST_TILE_CORNERS) {
    for (let k = 0; k < 6; k++) {
      out.add(hexKey(c));
      c = rot60(c);
    }
  }
  return out;
})();

/** The mempool: the radius-TILE_RADIUS hexagon around the origin, minus every wedge's first-tile corners. */
export const MEMPOOL_CELLS: HexCoord[] = getTileCells({ q: 0, r: 0 }).filter((c) => !ALL_CORNER_KEYS.has(hexKey(c)));
export const MEMPOOL_RADIUS = TILE_RADIUS;
