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
  it('new tile exit links to the parent entrance', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const rng = new SeededRng(seed);
      const base = createBaseTile();
      const t1 = generateTile('tile-1', 1, base, 0, 1, rng, 0, undefined, [base]);
      const dir = t1.entranceDirs[0];
      const t2 = generateTile('tile-2', 2, t1, dir, 2, rng, 0, undefined, [base, t1]);

      // Tiles are walled off except at the link: the new exit sits next to the parent's entrance.
      const link = t1.entrances[t1.entranceDirs.indexOf(dir)];
      expect(hexNeighbors(t2.exit!).some((n) => hexKey(n) === hexKey(link))).toBe(true);
    }
  });
});

describe('tile placement rules', () => {
  it('dead-end chance is rare early and grows with waves', () => {
    expect(getDeadEndChance(1)).toBeCloseTo(DEAD_END.chanceMin, 5);
    expect(getDeadEndChance(100)).toBeCloseTo(DEAD_END.chanceMax, 5);
    expect(getDeadEndChance(15)).toBeGreaterThan(getDeadEndChance(2));
  });

  it('new tiles grow from any open side of any tile, and enclosed holes are never offered', () => {
    const curlChecks: number[] = [];
    for (const seed of [1337, 7, 42, 99]) {
      const e = new GameEngine(seed);
      const pick = new SeededRng(seed + 1);
      for (let w = 0; w < 10; w++) {
        const f = e.state.frontier;
        expect(f.length).toBeGreaterThan(0);
        // Every open in-wedge slot next to a tile is offered, unless it would be enclosed.
        const occ = new Set(e.state.tiles.filter((t) => t.tri).map((t) => triKey(t.tri!)));
        occ.add('0,0,u');
        const offered = new Set(f.map((c) => triKey(c.previewTile.tri!)));
        for (const t of e.state.tiles) {
          if (t.isBase) continue;
          for (const n of triNeighbors(t.tri!)) {
            if (n.i < 0 || n.j < 0 || occ.has(triKey(n))) continue;
            const enclosed = triNeighbors(n).every((m) => m.i >= 0 && m.j >= 0 && occ.has(triKey(m)));
            expect(offered.has(triKey(n))).toBe(!enclosed);
          }
        }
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
        if (!parent.isBase) expect(trisShareSide(t.tri!, parent.tri!)).toBe(true);
        void at;
        if (t.index === CURL_RULE.tileIndex) curlChecks.push(
          tiles.filter((o) => !o.isBase && o !== t && o.tri && trisShareSide(t.tri!, o.tri)).length,
        );
      }
    }
    // With triangles the curl slot exists only if tiles 2-5 wound around the first corner.
    if (CURL_RULE.tileIndex > 0) expect(curlChecks.filter((n) => n >= CURL_RULE.minSharedSides).length).toBeGreaterThan(0);
  }, 120000);
});
