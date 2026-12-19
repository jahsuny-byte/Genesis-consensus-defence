import { describe, expect, it } from 'vitest';
import {
  TILE_CELL_COUNT,
  TILE_NEIGHBOR_OFFSETS,
  TILE_RADIUS,
  getTileCells,
  hexAdd,
  hexDistance,
  hexKey,
  hexNeighbors,
  hexRotate60,
  hexToPixel,
  pixelToHex,
  type HexCoord,
} from '@/core/hex';

describe('hex math & super-lattice tessellation', () => {
  it('computes axial distance, neighbors, and 60-degree rotations accurately', () => {
    const origin: HexCoord = { q: 0, r: 0 };
    expect(hexNeighbors(origin)).toHaveLength(6);
    for (const n of hexNeighbors(origin)) {
      expect(hexDistance(origin, n)).toBe(1);
    }

    // Rotating (7, 6) by 60 deg steps reproduces all 6 super-lattice offsets
    const baseOffset: HexCoord = { q: 7, r: 6 };
    for (let step = 0; step < 6; step++) {
      expect(hexRotate60(baseOffset, step)).toEqual(TILE_NEIGHBOR_OFFSETS[step]);
    }
    expect(hexRotate60(baseOffset, 6)).toEqual(baseOffset);
  });

  it('round-trips hexToPixel and pixelToHex', () => {
    const samples: HexCoord[] = [
      { q: 0, r: 0 },
      { q: 5, r: 4 },
      { q: -4, r: 9 },
      { q: -9, r: 5 },
      { q: 3, r: -7 },
    ];
    for (const h of samples) {
      expect(pixelToHex(hexToPixel(h))).toEqual(h);
    }
  });

  it('each radius-6 tile has exactly 127 cells', () => {
    const cells = getTileCells({ q: 0, r: 0 });
    expect(cells).toHaveLength(TILE_CELL_COUNT);
    expect(cells).toHaveLength(127);
  });

  it('super-lattice neighbor offsets tessellate with zero overlap and zero gaps', () => {
    const origin: HexCoord = { q: 0, r: 0 };
    // Generate a 2-ring patch of super-tiles around origin (19 tiles total)
    const tileCenters: HexCoord[] = [origin];
    const seenCenters = new Set<string>([hexKey(origin)]);

    const addCenter = (c: HexCoord) => {
      const k = hexKey(c);
      if (!seenCenters.has(k)) {
        seenCenters.add(k);
        tileCenters.push(c);
      }
    };

    // Ring 1
    for (const off of TILE_NEIGHBOR_OFFSETS) {
      addCenter(hexAdd(origin, off));
    }
    // Ring 2
    const ring1 = tileCenters.slice(1);
    for (const c of ring1) {
      for (const off of TILE_NEIGHBOR_OFFSETS) {
        addCenter(hexAdd(c, off));
      }
    }

    // Check ZERO overlap across all tiles
    const cellOwner = new Map<string, string>();
    for (const center of tileCenters) {
      const ownerKey = hexKey(center);
      for (const cell of getTileCells(center)) {
        const k = hexKey(cell);
        expect(cellOwner.has(k)).toBe(false);
        cellOwner.set(k, ownerKey);
      }
    }

    // Check ZERO gaps: every cell within distance 8 of origin (covering origin + full border into ring 1)
    // must belong to exactly one tile in the super-lattice!
    for (let q = -8; q <= 8; q++) {
      for (let r = -8; r <= 8; r++) {
        const h: HexCoord = { q, r };
        if (hexDistance(origin, h) <= TILE_RADIUS * 2) {
          expect(cellOwner.has(hexKey(h))).toBe(true);
        }
      }
    }
  });
});
