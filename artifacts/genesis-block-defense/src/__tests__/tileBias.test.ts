import { describe, expect, it } from 'vitest';
import { hexKey, hexNeighbors } from '@/core/hex';
import { SeededRng } from '@/core/rng';
import { CENTER_BIAS, getBreakawayChance } from '@/data/tileBias';
import { createBaseTile, generateTile } from '@/systems/tileGen';

describe('center bias', () => {
  it('keeps the breakaway chance within 15%..40%', () => {
    for (let wave = 1; wave <= 60; wave++) {
      const p = getBreakawayChance(wave);
      expect(p).toBeGreaterThanOrEqual(CENTER_BIAS.breakawayMin - 1e-9);
      expect(p).toBeLessThanOrEqual(CENTER_BIAS.breakawayMax + 1e-9);
    }
  });
});

describe('tile contact rule', () => {
  it('new tile path touches the old tile path only at the exit/entrance link', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const rng = new SeededRng(seed);
      const base = createBaseTile();
      const t1 = generateTile('tile-1', 1, base, 0, 1, rng, 0, undefined, [base]);
      const dir = t1.entranceDirs[0];
      const t2 = generateTile('tile-2', 2, t1, dir, 2, rng, 0, undefined, [base, t1]);

      const oldKeys = new Set(t1.pathCellKeys);
      let contacts = 0;
      for (const k of t2.pathCellKeys) {
        const [q, r] = k.split(',').map(Number);
        for (const n of hexNeighbors({ q, r })) {
          if (oldKeys.has(hexKey(n))) contacts++;
        }
      }
      expect(contacts).toBeLessThanOrEqual(1);
    }
  });
});
