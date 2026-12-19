import { describe, expect, it } from 'vitest';
import { hexDistance, hexEquals, hexKey, hexNeighbors } from '@/core/hex';
import { SeededRng } from '@/core/rng';
import { FIRST_TRI, MEMPOOL_CELLS, cellToTri, triCells, triKey, triNeighbors } from '@/core/tri';
import { GameEngine } from '@/core/state';
import { createBaseTile, generateTile, getTileCellsOf } from '@/systems/tileGen';
import { bfsPath } from '@/systems/maze';
import { boardOpenCells, detourPath, goalTile, leakCells, mempoolExits, nearestLeak } from '@/systems/board';

function assertInduced(path: { q: number; r: number }[]): void {
  const pathSet = new Set(path.map(hexKey));
  for (let i = 0; i < path.length; i++) {
    const adj = hexNeighbors(path[i]).filter((n) => pathSet.has(hexKey(n)));
    expect(adj.length).toBe(i === 0 || i === path.length - 1 ? 1 : 2);
  }
}

describe('triangle lattice', () => {
  it('up triangles have 21 cells, down triangles 15, and cells map back to their triangle', () => {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        for (const up of [true, false]) {
          const t = { i, j, up };
          // The mempool slice gives its two outer corners to the first tile.
          const expected = i === 0 && j === 0 ? (up ? 19 : 17) : up ? 21 : 15;
          expect(triCells(t).length).toBe(expected);
          for (const c of triCells(t)) expect(triKey(cellToTri(c)!)).toBe(triKey(t));
        }
      }
    }
  });

  it('the mempool is the 127-cell hexagon minus each wedge\'s two first-tile corners', () => {
    expect(MEMPOOL_CELLS.length).toBe(115);
    // Wave 1 (seed 1337 case): no mempool cell sits on the outer edge next to an unrevealed slot.
    for (const c of triCells({ i: 0, j: 0, up: true })) {
      for (const n of hexNeighbors(c)) {
        const t = cellToTri(n);
        if (t) expect(t.up && !(t.i === 0 && t.j === 0)).toBe(false);
      }
    }
    for (const c of triCells({ i: 0, j: 0, up: true })) {
      expect(hexDistance(c, { q: 0, r: 0 })).toBeLessThanOrEqual(6);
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
  it('routes run from the mempool to every leak entrance around rocks', () => {
    for (const seed of [4242, 1337, 7]) {
      const e = new GameEngine(seed);
      const pick = new SeededRng(seed + 3);
      for (let w = 0; w < 14; w++) {
        e.revealFrontierTile(pick.pick(e.state.frontier).id);
        e.state.phase = 'between_waves';
        e.state.enemies = [];
        e.state.spawnQueue = [];
      }
      // The route runs from the mempool to the nearest leak cell, one step at a time, never over rocks.
      const rocks = new Set(e.state.tiles.flatMap((t) => t.obstacleKeys ?? []));
      const goal = goalTile(e.state.tiles, e.state.activeWaveTileId)!;
      const leaks = new Set(leakCells(e.state.tiles, goal).map(hexKey));
      expect(e.state.routes.length).toBe(1);
      e.state.routes.forEach((route) => {
        assertInduced(route);
        expect(hexEquals(route[0], { q: 0, r: 0 })).toBe(true);
        expect(leaks.has(hexKey(route[route.length - 1]))).toBe(true);
        for (let s = 1; s < route.length; s++) {
          expect(hexDistance(route[s - 1], route[s])).toBe(1);
          expect(rocks.has(hexKey(route[s]))).toBe(false);
        }
      });
      for (const tile of e.state.tiles) {
        if (tile.isBase) continue;
        expect((tile.obstacleKeys ?? []).length).toBeGreaterThan(0);
      }
    }
  }, 120000);

  it('refuses placements that block a route, so every maze has a finite max length', () => {
    for (const seed of [11, 12, 13]) {
      const e = new GameEngine(seed);
      e.state.economy.hash = 1e9;
      const tile = e.state.tiles[1];
      const cells = getTileCellsOf(tile);
      // Fill every legal cell; the engine must keep the tile open throughout.
      for (let pass = 0; pass < 3; pass++) {
        for (const c of cells) if (e.canPlaceTowerAt(c)) e.placeTower(c);
      }
      const goal = goalTile(e.state.tiles, e.state.activeWaveTileId)!;
      const leaks = leakCells(e.state.tiles, goal);
      const open = boardOpenCells(e.state.tiles, e.blockedKeys());
      expect(nearestLeak(open, { q: 0, r: 0 }, leaks)).not.toBeNull();
      // Every open mempool exit still reaches the leak edge (unless rocks sealed it).
      const rocksOnly = boardOpenCells(e.state.tiles, new Set());
      for (const ex of mempoolExits(open)) {
        const [q, r] = ex.split(',').map(Number);
        if (nearestLeak(rocksOnly, { q, r }, leaks)) expect(nearestLeak(open, { q, r }, leaks)).not.toBeNull();
      }
      const before = boardOpenCells(e.state.tiles, new Set());
      const near = nearestLeak(before, { q: 0, r: 0 }, leaks)!;
      expect(e.state.routes[0].length).toBeGreaterThanOrEqual(bfsPath(before, { q: 0, r: 0 }, near)!.length);
      expect(e.state.routes[0].length).toBeLessThanOrEqual(open.size + 1); // + the mempool centre
    }
  });

  it('the newest tile leaks along its whole free edge, and a leak cell can be built on', () => {
    const e = new GameEngine(11);
    e.state.economy.hash = 1e9;
    const goal = goalTile(e.state.tiles, e.state.activeWaveTileId)!;
    const leaks = leakCells(e.state.tiles, goal);
    expect(leaks.length).toBeGreaterThan(goal.entrances.length);
    const free = leaks.find((c) => e.canPlaceTowerAt(c));
    expect(free).toBeDefined();
    e.placeTower(free!);
    expect(hexEquals(e.state.routes[0][e.state.routes[0].length - 1], free!)).toBe(false);
  });

  it('60-80% of creeps take the shortest route; the rest detour', () => {
    const e = new GameEngine(21);
    for (let w = 0; w < 6; w++) {
      e.revealFrontierTile(e.state.frontier[0].id);
      if (w < 5) { e.state.phase = 'between_waves'; e.state.enemies = []; e.state.spawnQueue = []; }
    }
    expect(e.state.waveShortestShare).toBeGreaterThanOrEqual(0.6);
    expect(e.state.waveShortestShare).toBeLessThanOrEqual(0.8);
    const goal = e.state.tiles[e.state.tiles.length - 1];
    const open = boardOpenCells(e.state.tiles, new Set());
    const start = { q: 0, r: 0 };
    const shortest = bfsPath(open, start, goal.entrances[0])!;
    let differ = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const d = detourPath(open, start, goal.entrances[0], seed)!;
      expect(d.length).toBeGreaterThanOrEqual(shortest.length);
      if (d.map(hexKey).join() !== shortest.map(hexKey).join()) differ++;
    }
    expect(differ).toBeGreaterThan(10);
    // Spawned creeps carry their choice.
    for (let i = 0; i < 400; i++) e.step(0.05);
    const ground = e.state.enemies.filter((x) => x.detourSeed !== undefined);
    expect(ground.length).toBeGreaterThan(0);
  });

  it('applies debug entrance overrides, capped at 2 entrances', () => {
    const rng = new SeededRng(321);
    const base = createBaseTile();
    const t1 = generateTile('tile-1', 1, base, 0, 1, rng, 0, undefined, [base]);
    expect(triKey(t1.tri!)).toBe(triKey(FIRST_TRI));
    expect(t1.entrances.length).toBe(1);
    const t2 = generateTile('tile-2', 2, base, 0, 1, rng, 0, { entranceCount: 4 }, [base]);
    expect(t2.entrances.length).toBe(2);
  });
});
