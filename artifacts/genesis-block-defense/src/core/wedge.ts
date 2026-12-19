import { TILE_NEIGHBOR_OFFSETS, hexToPixel, type HexCoord, type Point2D } from './hex';

/**
 * Hexagon wedges. Every board is built in wedge 0 and other pools are drawn as
 * rotated copies, so the six boards tile the plane around the shared mempool.
 *
 * Wedge 0 = super-lattice points a*O0 + b*O1 with a >= 1, b >= 0, where O0 and O1
 * are the first two tile neighbor offsets. Rotating by 60 degrees maps wedge k to k+1.
 */
const O0 = TILE_NEIGHBOR_OFFSETS[0];
const O1 = TILE_NEIGHBOR_OFFSETS[1];
const DET = O0.q * O1.r - O0.r * O1.q; // 61

/** Super-lattice coordinates (a, b) of a tile center. */
export function wedgeCoords(center: HexCoord): { a: number; b: number } {
  return {
    a: (center.q * O1.r - center.r * O1.q) / DET,
    b: (O0.q * center.r - O0.r * center.q) / DET,
  };
}

/** True if a tile center lies inside wedge 0 (the base tile at the origin is shared). */
export function isInWedge(center: HexCoord): boolean {
  const { a, b } = wedgeCoords(center);
  return a >= 1 - 1e-9 && b >= -1e-9;
}

const P0 = hexToPixel(O0);
const P1 = hexToPixel(O1);
/** Pixel rotation angle that maps wedge k onto wedge k+1. */
export const WEDGE_STEP_RAD = Math.atan2(P1.y, P1.x) - Math.atan2(P0.y, P0.x);

/** Rotates a pixel point about the mempool (origin) into wedge `k`. */
export function rotateToWedge(p: Point2D, k: number): Point2D {
  if (k === 0) return p;
  const a = WEDGE_STEP_RAD * k;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Inverse of rotateToWedge. */
export function rotateFromWedge(p: Point2D, k: number): Point2D {
  return rotateToWedge(p, -k);
}

/**
 * Rotates a hex cell about the mempool into wedge `k` (same turn as rotateToWedge).
 * One step maps (q, r) to (-r, q + r), which takes TILE_NEIGHBOR_OFFSETS[0] to [1].
 */
export function rotateHexToWedge(h: HexCoord, k: number): HexCoord {
  let { q, r } = h;
  const steps = ((k % 6) + 6) % 6;
  for (let i = 0; i < steps; i++) [q, r] = [-r, q + r];
  return { q, r };
}
