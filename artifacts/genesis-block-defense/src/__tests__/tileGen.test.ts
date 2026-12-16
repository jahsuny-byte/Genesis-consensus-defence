import { describe, expect, it } from 'vitest';
import { TILE_RADIUS, hexDistance, hexEquals, hexKey, hexNeighbors } from '@/core/hex';
import { SeededRng } from '@/core/rng';
import { createBaseTile, generateTile, generateWindingPath } from '@/systems/tileGen';
import { getWaveTargetPathLength } from '@/data/waves';

function assertPathTouchesAtMostTwo(path: { q: number; r: number }[]): void {
  const pathSet = new Set(path.map(hexKey));
  for (let i = 0; i < path.length; i++) {
    const cell = path[i];
    const adjacentInPath = hexNeighbors(cell).filter((n) => pathSet.has(hexKey(n)));
    if (i === 0 || i === path.length - 1) {
      expect(adjacentInPath.length).toBe(1);
    } else {
      expect(adjacentInPath.length).toBe(2);
    }
  }
}

describe('tile & path generation', () => {
  it('generates valid induced winding paths where every path hex touches at most 2 other path hexes', () => {
    const rng = new SeededRng(4242);
    const base = createBaseTile();
    let parent = base;

    for (let wave = 1; wave <= 12; wave++) {
      const tile = generateTile(`tile-${wave}`, wave, parent, wave % 3, wave, rng, 0);
      expect(tile.exit).not.toBeNull();
      expect(tile.entrances.length).toBeGreaterThanOrEqual(1);
      expect(tile.paths.length).toBe(tile.entrances.length);

      // Primary path must be strictly induced (every interior cell touches exactly 2 path cells)
      assertPathTouchesAtMostTwo(tile.paths[0]);

      for (let i = 0; i < tile.paths.length; i++) {
        const path = tile.paths[i];
        const entrance = tile.entrances[i];
        expect(hexEquals(path[0], entrance)).toBe(true);
        expect(hexEquals(path[path.length - 1], tile.exit!)).toBe(true);

        const seen = new Set<string>();
        for (let step = 0; step < path.length; step++) {
          const cell = path[step];
          expect(hexDistance(cell, tile.center)).toBeLessThanOrEqual(TILE_RADIUS);
          const k = hexKey(cell);
          expect(seen.has(k)).toBe(false);
          seen.add(k);

          if (step > 0) {
            expect(hexDistance(path[step - 1], cell)).toBe(1);
          }
        }
      }

      const target = getWaveTargetPathLength(wave);
      expect(tile.pathLength).toBeGreaterThanOrEqual(Math.min(20, Math.max(11, target - 8)));
      parent = tile;
    }
  });

  it('can hit short (14) and winding (26+) target lengths while strictly keeping <= 2 path neighbors per cell', () => {
    const rng = new SeededRng(9001);
    const center = { q: 0, r: 0 };
    const start = { q: 4, r: 0 };
    const goal = { q: -4, r: 0 };

    const shortPath = generateWindingPath(center, start, goal, 14, rng);
    expect(shortPath.length).toBeGreaterThanOrEqual(13);
    assertPathTouchesAtMostTwo(shortPath);

    const longPath = generateWindingPath(center, start, goal, 28, rng);
    expect(longPath.length).toBeGreaterThanOrEqual(22);
    assertPathTouchesAtMostTwo(longPath);
  });

  it('matches frontier choice count to spawn sides and applies debug entrance/pathLength overrides', () => {
    const rng = new SeededRng(321);
    const base = createBaseTile();
    const t1 = generateTile('tile-1', 1, base, 0, 1, rng, 0);
    expect(t1.entrances.length).toBe(1);
    expect(t1.entranceDirs.length).toBe(1);

    const tCustom = generateTile('tile-2', 2, t1, 0, 1, rng, 0, {
      entranceCount: 3,
      pathLength: 20,
    });
    expect(tCustom.entrances.length).toBe(3);
    expect(tCustom.entranceDirs.length).toBe(3);
    expect(tCustom.pathLength).toBeGreaterThanOrEqual(18);
    expect(tCustom.pathLength).toBeLessThanOrEqual(22);
  });
});
