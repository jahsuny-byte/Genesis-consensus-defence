import { describe, expect, it } from 'vitest';
import { hexDistance, hexEquals, hexKey, hexNeighbors } from '@/core/hex';
import { SeededRng } from '@/core/rng';
import { FIRST_TRI, MEMPOOL_CELLS, cellToTri, triCells, triKey, triNeighbors } from '@/core/tri';
import { GameEngine } from '@/core/state';
import { createBaseTile, generateTile, generateWindingPath, getTileCellsOf } from '@/systems/tileGen';

function assertInduced(path: { q: number; r: number }[]): void {
  const pathSet = new Set(path.map(hexKey));
  for (let i = 0; i < path.length; i++) {
    const adj = hexNeighbors(path[i]).filter((n) => pathSet.has(hexKey(n)));
    expect(adj.length).toBe(i === 0 || i === path.length - 1 ? 1 : 2);
  }
}

describe('triangle lattice', () => {
  it('up triangles have 10 cells, down triangles 6, and cells map back to their triangle', () => {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        for (const up of [true, false]) {
          const t = { i, j, up };
          expect(triCells(t).length).toBe(up ? 10 : 6);
          for (const c of triCells(t)) expect(triKey(cellToTri(c)!)).toBe(triKey(t));
        }
      }
    }
  });

  it('the mempool is up(0,0) of every wedge plus the origin (the 61-cell hexagon)', () => {
    expect(MEMPOOL_CELLS.length).toBe(61);
    for (const c of triCells({ i: 0, j: 0, up: true })) {
      expect(hexDistance(c, { q: 0, r: 0 })).toBeLessThanOrEqual(4);
    }
    // The first tile touches the mempool.
    const mem = new Set(MEMPOOL_CELLS.map(hexKey));
    expect(triCells(FIRST_TRI).some((c) => hexNeighbors(c).some((n) => mem.has(hexKey(n))))).toBe(true);
  });

  it('side neighbors are adjacent through at least 3 cell pairs', () => {
    const t = { i: 2, j: 1, up: true };
    for (const n of [...triNeighbors(t), ...triNeighbors({ ...t, up: false })]) {
      const other = new Set(triCells(n).map(hexKey));
      const src = triNeighbors(t).some((x) => triKey(x) === triKey(n)) ? t : { ...t, up: false };
      const border = triCells(src).filter((c) => hexNeighbors(c).some((x) => other.has(hexKey(x))));
      expect(border.length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('tile & path generation', () => {
  it('builds induced paths that stay inside each triangle and run entrance to exit', () => {
    for (const seed of [4242, 1337, 7]) {
      const e = new GameEngine(seed);
      const pick = new SeededRng(seed + 3);
      for (let w = 0; w < 14; w++) {
        e.revealFrontierTile(pick.pick(e.state.frontier).id);
        e.state.phase = 'between_waves';
        e.state.enemies = [];
        e.state.spawnQueue = [];
      }
      for (const tile of e.state.tiles) {
        if (tile.isBase) continue;
        const cells = new Set(getTileCellsOf(tile).map(hexKey));
        expect(tile.paths.length).toBe(tile.entrances.length);
        assertInduced(tile.paths[0]);
        tile.paths.forEach((path, i) => {
          expect(hexEquals(path[0], tile.entrances[i])).toBe(true);
          expect(hexEquals(path[path.length - 1], tile.exit!)).toBe(true);
          for (let s = 0; s < path.length; s++) {
            expect(cells.has(hexKey(path[s]))).toBe(true);
            if (s > 0) expect(hexDistance(path[s - 1], path[s])).toBe(1);
          }
        });
        expect(tile.pathLength).toBeGreaterThanOrEqual(2);
        expect(tile.pathLength).toBeLessThanOrEqual(tile.tri!.up ? 10 : 6);
      }
    }
  }, 120000);

  it('winds toward the target length inside an up triangle', () => {
    const rng = new SeededRng(9001);
    const cells = triCells({ i: 1, j: 1, up: true });
    const start = cells[0];
    const goal = cells[cells.length - 1];
    const p = generateWindingPath(cells, start, goal, 7, rng);
    expect(p.length).toBeGreaterThanOrEqual(5);
    assertInduced(p);
  });

  it('applies debug entrance/pathLength overrides, capped at 2 entrances', () => {
    const rng = new SeededRng(321);
    const base = createBaseTile();
    const t1 = generateTile('tile-1', 1, base, 0, 1, rng, 0, undefined, [base]);
    expect(triKey(t1.tri!)).toBe(triKey(FIRST_TRI));
    expect(t1.entrances.length).toBe(1);
    const t2 = generateTile('tile-2', 2, base, 0, 1, rng, 0, { entranceCount: 4, pathLength: 5 }, [base]);
    expect(t2.entrances.length).toBe(2);
    expect(t2.pathLength).toBeGreaterThanOrEqual(3);
    expect(t2.pathLength).toBeLessThanOrEqual(5);
  });
});
