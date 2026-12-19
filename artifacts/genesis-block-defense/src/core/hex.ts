export interface HexCoord {
  q: number;
  r: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export const TILE_RADIUS = 6;
export const TILE_CELL_COUNT = 1 + 3 * TILE_RADIUS * (TILE_RADIUS + 1); // 127
export const HEX_SIZE = 18; // pixel radius of a single hex cell

/** Axial neighbor unit vectors (pointy-top). */
export const HEX_DIRECTIONS: readonly HexCoord[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
] as const;

/**
 * Super-lattice neighbor offsets for radius-R hex tiles: (R+1, R) rotated, which tiles
 * the plane exactly with 1 + 3R(R+1) cells per tile.
 */
const R = TILE_RADIUS;
export const TILE_NEIGHBOR_OFFSETS: readonly HexCoord[] = [
  { q: R + 1, r: R },
  { q: -R, r: 2 * R + 1 },
  { q: -2 * R - 1, r: R + 1 },
  { q: -R - 1, r: -R },
  { q: R, r: -2 * R - 1 },
  { q: 2 * R + 1, r: -R - 1 },
] as const;

export function hexKey(h: HexCoord): string {
  return `${h.q},${h.r}`;
}

export function parseHexKey(key: string): HexCoord {
  const [qStr, rStr] = key.split(',');
  return { q: Number(qStr), r: Number(rStr) };
}

export function hexEquals(a: HexCoord, b: HexCoord): boolean {
  return a.q === b.q && a.r === b.r;
}

export function hexAdd(a: HexCoord, b: HexCoord): HexCoord {
  return { q: a.q + b.q, r: a.r + b.r };
}

export function hexSub(a: HexCoord, b: HexCoord): HexCoord {
  return { q: a.q - b.q, r: a.r - b.r };
}

export function hexScale(h: HexCoord, factor: number): HexCoord {
  return { q: h.q * factor, r: h.r * factor };
}

export function hexDistance(a: HexCoord, b: HexCoord): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = -dq - dr;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(ds)) / 2;
}

export function hexNeighbors(h: HexCoord): HexCoord[] {
  return HEX_DIRECTIONS.map((d) => ({ q: h.q + d.q, r: h.r + d.r }));
}

/** Rotate an axial vector by steps * 60 degrees (positive = CCW in axial space). */
export function hexRotate60(h: HexCoord, steps: number): HexCoord {
  let q = h.q;
  let r = h.r;
  const normalized = ((steps % 6) + 6) % 6;
  for (let i = 0; i < normalized; i++) {
    const s = -q - r;
    const nq = -r;
    const nr = -s;
    q = nq;
    r = nr;
  }
  return { q, r };
}

/** Returns all hex coordinates within distance `radius` of `center`. */
export function hexSpiral(center: HexCoord, radius: number): HexCoord[] {
  const results: HexCoord[] = [];
  for (let dq = -radius; dq <= radius; dq++) {
    const rMin = Math.max(-radius, -dq - radius);
    const rMax = Math.min(radius, -dq + radius);
    for (let dr = rMin; dr <= rMax; dr++) {
      results.push({ q: center.q + dq, r: center.r + dr });
    }
  }
  return results;
}

/** Returns all hex coordinates at exact distance `radius` from `center`. */
export function hexRing(center: HexCoord, radius: number): HexCoord[] {
  if (radius === 0) return [{ ...center }];
  const results: HexCoord[] = [];
  let current = hexAdd(center, hexScale(HEX_DIRECTIONS[4], radius));
  for (let side = 0; side < 6; side++) {
    for (let step = 0; step < radius; step++) {
      results.push({ ...current });
      current = hexAdd(current, HEX_DIRECTIONS[side]);
    }
  }
  return results;
}

/** All 61 cells belonging to a super-tile centered at `center`. */
export function getTileCells(center: HexCoord): HexCoord[] {
  return hexSpiral(center, TILE_RADIUS);
}

/** Outer ring (24 edge cells) of a radius-4 super-tile. */
export function getTileEdgeCells(center: HexCoord): HexCoord[] {
  return hexRing(center, TILE_RADIUS);
}

/**
 * Returns the edge cells of tile `tileCenter` that directly border tile `neighborCenter`.
 */
export function getSharedBorderCells(
  tileCenter: HexCoord,
  neighborCenter: HexCoord,
): HexCoord[] {
  const edges = getTileEdgeCells(tileCenter);
  return edges.filter((cell) =>
    hexNeighbors(cell).some((n) => hexDistance(n, neighborCenter) <= TILE_RADIUS),
  );
}

/** Pointy-top axial to 2D pixel coordinates. */
export function hexToPixel(h: HexCoord, size: number = HEX_SIZE): Point2D {
  const x = size * (Math.sqrt(3) * h.q + (Math.sqrt(3) / 2) * h.r);
  const y = size * ((3 / 2) * h.r);
  return { x, y };
}

/** Pointy-top 2D pixel coordinates to nearest axial hex coordinate. */
export function pixelToHex(p: Point2D, size: number = HEX_SIZE): HexCoord {
  const q = ((Math.sqrt(3) / 3) * p.x - (1 / 3) * p.y) / size;
  const r = ((2 / 3) * p.y) / size;
  return axialRound(q, r);
}

export function axialRound(fq: number, fr: number): HexCoord {
  const fs = -fq - fr;
  let rq = Math.round(fq);
  let rr = Math.round(fr);
  const rs = Math.round(fs);

  const qDiff = Math.abs(rq - fq);
  const rDiff = Math.abs(rr - fr);
  const sDiff = Math.abs(rs - fs);

  if (qDiff > rDiff && qDiff > sDiff) {
    rq = -rr - rs;
  } else if (rDiff > sDiff) {
    rr = -rq - rs;
  }
  return { q: rq === 0 ? 0 : rq, r: rr === 0 ? 0 : rr };
}

/** Returns the 6 corner points of a pointy-top hex centered at (cx, cy). */
export function hexCorners(cx: number, cy: number, size: number = HEX_SIZE): Point2D[] {
  const corners: Point2D[] = [];
  for (let i = 0; i < 6; i++) {
    const angleRad = (Math.PI / 180) * (60 * i - 30);
    corners.push({
      x: cx + size * Math.cos(angleRad),
      y: cy + size * Math.sin(angleRad),
    });
  }
  return corners;
}
