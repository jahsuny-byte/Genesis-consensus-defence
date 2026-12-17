import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { isInWedge } from '@/core/wedge';
import { Match } from '@/systems/match';
import { hexToPixel, TILE_NEIGHBOR_OFFSETS } from '@/core/hex';
import { rotateToWedge } from '@/core/wedge';

function playRound(eng: GameEngine) {
  const f = eng.state.frontier[0];
  if (!f) return false;
  eng.revealFrontierTile(f.id);
  let guard = 0;
  while (eng.state.phase === 'wave_active' && guard++ < 60 * 900) eng.step(1 / 60);
  return true;
}

describe('six-pool match', () => {
  it('wedge rotation maps offset 0 onto offset 1', () => {
    const p = rotateToWedge(hexToPixel(TILE_NEIGHBOR_OFFSETS[0]), 1);
    const q = hexToPixel(TILE_NEIGHBOR_OFFSETS[1]);
    expect(p.x).toBeCloseTo(q.x, 3);
    expect(p.y).toBeCloseTo(q.y, 3);
  });

  it('creeps spawn at the mempool and walk outward', () => {
    const eng = new GameEngine(5);
    eng.revealFrontierTile(eng.state.frontier[0].id);
    let guard = 0;
    while (eng.state.enemies.length === 0 && guard++ < 600) eng.stepTick(1);
    const e = eng.state.enemies[0];
    expect(Math.hypot(e.path[0].x, e.path[0].y)).toBeLessThan(1);
    const end = e.path[e.path.length - 1];
    expect(Math.hypot(end.x, end.y)).toBeGreaterThan(100);
  });

  it('runs 8 rounds with bots building towers, staying in their wedges', () => {
    const player = new GameEngine(77);
    const match = new Match(player);
    for (let r = 0; r < 8; r++) {
      if (player.state.phase === 'game_over') break;
      expect(playRound(player)).toBe(true);
    }
    expect(player.state.wave).toBeGreaterThanOrEqual(1);
    const towers = match.bots.map((b) => b.engine.state.towers.length);
    expect(towers.some((n) => n > 0)).toBe(true);
    for (const b of [player, ...match.bots.map((x) => x.engine)]) {
      for (const t of b.state.tiles) if (!t.isBase) expect(isInWedge(t.center)).toBe(true);
    }
    const c = player.state.consensus;
    const botSigs = c.pools.slice(1).reduce((a, p) => a + p.totalSignatures, 0);
    expect(botSigs).toBeGreaterThan(0);
    // eslint-disable-next-line no-console
    console.log('rounds', player.state.wave, 'bot towers', towers, 'signatures', c.pools.map((p) => p.totalSignatures), 'shares', c.pools.map((p) => +(c.history.length ? 0 : 0)));
  });
});
