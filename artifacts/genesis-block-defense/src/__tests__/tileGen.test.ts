import { describe, expect, it } from 'vitest';
import { TILE_RADIUS, hexDistance, hexEquals, hexKey } from '@/core/hex';
import { SeededRng } from '@/core/rng';
import { createBaseTile, generateTile, generateWindingPath } from '@/systems/tileGen';
import { getWaveTargetPathLength } from '@/data/waves';

describe('tile & path generation', () => {
  it('generates valid non-overlapping winding paths from entrance to exit hitting target length', () => {
    const rng = new SeededRng(4242);
    const base = createBaseTile();
    let parent = base;

    for (let wave = 1; wave <= 12; wave++) {
      const tile = generateTile(`tile-${wave}`, wave, parent, wave % 3, wave, rng, 0);
      expect(tile.exit).not.toBeNull();
      expect(tile.entrances.length).toBeGreaterThanOrEqual(1);
      expect(tile.paths.length).toBe(tile.entrances.length);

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
      // Primary path should track the wave's target length closely
      expect(tile.pathLength).toBeGreaterThanOrEqual(Math.max(11, target - 5));
      parent = tile;
    }
  });

  it('can hit explicit short (14) and long (36) target lengths', () => {
    const rng = new SeededRng(9001);
    const center = { q: 0, r: 0 };
    const start = { q: 4, r: 0 };
    const goal = { q: -4, r: 0 };

    const shortPath = generateWindingPath(center, start, goal, 14, rng);
    expect(shortPath.length).toBeGreaterThanOrEqual(14);
    expect(shortPath.length).toBeLessThanOrEqual(16);

    const longPath = generateWindingPath(center, start, goal, 36, rng);
    expect(longPath.length).toBeGreaterThanOrEqual(32);
  });
});
