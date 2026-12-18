import { describe, expect, it } from 'vitest';
import { hexEquals, hexKey, hexNeighbors } from '@/core/hex';
import { triKey, triNeighbors, trisShareSide } from '@/core/tri';
import { SeededRng } from '@/core/rng';
import { GameEngine } from '@/core/state';
import { CENTER_BIAS, CURL_RULE, DEAD_END, getBreakawayChance, getDeadEndChance } from '@/data/tileBias';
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

describe('tile placement rules', () => {
  it('dead-end chance is rare early and grows with waves', () => {
    expect(getDeadEndChance(1)).toBeCloseTo(DEAD_END.chanceMin, 5);
    expect(getDeadEndChance(100)).toBeCloseTo(DEAD_END.chanceMax, 5);
    expect(getDeadEndChance(15)).toBeGreaterThan(getDeadEndChance(2));
  });

  it('curl tile shares 2 sides when possible, exits never face existing tiles, and every tile links to its parent exit', () => {
    const curlChecks: number[] = [];
    for (const seed of [1337, 7, 42, 99]) {
      const e = new GameEngine(seed);
      const pick = new SeededRng(seed + 1);
      for (let w = 0; w < 10; w++) {
        const f = e.state.frontier;
        expect(f.length).toBeGreaterThan(0);
        e.revealFrontierTile(pick.pick(f).id);
        e.state.phase = 'between_waves';
        e.state.enemies = [];
        e.state.spawnQueue = [];
      }
      const tiles = e.state.tiles;
      const at = new Map(tiles.filter((t) => t.tri).map((t) => [triKey(t.tri!), t]));
      for (const t of tiles) {
        if (t.isBase) continue;
        expect(t.tri!.i >= 0 && t.tri!.j >= 0).toBe(true);
        const parent = tiles.find((p) => p.id === t.parentTileId)!;
        if (!parent.isBase) {
          expect(parent.entrances.some((en) => hexNeighbors(t.exit!).some((n) => hexEquals(n, en)))).toBe(true);
        }
        if (!t.deadEnd) {
          for (const d of t.entranceDirs) {
            const o = at.get(triKey(triNeighbors(t.tri!)[d]));
            if (o) expect(o.parentTileId).toBe(t.id);
          }
        }
        if (t.index === CURL_RULE.tileIndex) curlChecks.push(
          tiles.filter((o) => !o.isBase && o !== t && o.tri && trisShareSide(t.tri!, o.tri)).length,
        );
      }
    }
    // With triangles the curl slot exists only if tiles 2-5 wound around the first corner.
    if (CURL_RULE.tileIndex > 0) expect(curlChecks.filter((n) => n >= CURL_RULE.minSharedSides).length).toBeGreaterThan(0);
  }, 120000);
});
