import { describe, expect, it } from 'vitest';
import { hexKey, hexNeighbors, hexToPixel, HEX_SIZE } from '@/core/hex';
import { cellToTri } from '@/core/tri';
import { rotateHexToWedge, rotateToWedge } from '@/core/wedge';
import { GameEngine } from '@/core/state';
import { Match } from '@/systems/match';
import { goalTile, leakCells } from '@/systems/board';
import { getTileCellsOf } from '@/systems/tileGen';

describe('hard boundaries between players', () => {
  it('hex rotation matches the drawn wedge rotation', () => {
    for (const c of [{ q: 3, r: 2 }, { q: 9, r: 4 }, { q: 1, r: 11 }]) {
      for (let k = 0; k < 6; k++) {
        const a = hexToPixel(rotateHexToWedge(c, k), HEX_SIZE);
        const b = rotateToWedge(hexToPixel(c, HEX_SIZE), k);
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6);
      }
    }
  });

  it('creeps never leak where another player\'s tile touches the wedge edge', () => {
    const player = new GameEngine(1337);
    const match = new Match(player);
    void match;
    // Every board's first tile touches both neighbours' first tiles across the wedge edge.
    expect(player.foreignKeys.size).toBeGreaterThan(0);
    const goal = goalTile(player.state.tiles, player.state.activeWaveTileId)!;
    const leaks = leakCells(player.state.tiles, goal, player.foreignKeys);
    for (const c of leaks) {
      const outside = hexNeighbors(c).filter((n) => !cellToTri(n));
      for (const n of outside) {
        // A leak cell may touch the wedge edge only where no other player's tile is.
        if (player.foreignKeys.has(hexKey(n))) {
          const otherOpen = hexNeighbors(c).some((m) => {
            const t = cellToTri(m);
            return (t && !player.state.tiles.some((x) => x.tri && x.tri.i === t.i && x.tri.j === t.j && x.tri.up === t.up) && !(t.up && t.i === 0 && t.j === 0)) || (!t && !player.foreignKeys.has(hexKey(m)));
          });
          expect(otherOpen).toBe(true);
        }
      }
    }
    // The player's own tiles never appear as foreign cells.
    for (const t of player.state.tiles) if (!t.isBase) for (const c of getTileCellsOf(t)) expect(player.foreignKeys.has(hexKey(c))).toBe(false);
  });
});
