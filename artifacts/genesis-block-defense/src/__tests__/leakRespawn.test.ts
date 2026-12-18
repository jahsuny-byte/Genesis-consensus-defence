import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { Match } from '@/systems/match';

describe('leaked transactions respawn on other boards', () => {
  it('a leak from the player respawns on a bot board and gets signed there', () => {
    const player = new GameEngine(11);
    const match = new Match(player);
    // No player towers: everything leaks.
    player.revealFrontierTile(player.state.frontier[0].id);
    const originals = player.state.waveOriginals;
    let respawnsSeen = 0;
    let fromPlayer = 0;
    let guard = 0;
    while (player.state.phase === 'wave_active' && guard++ < 60 * 900) {
      player.step(1 / 60);
      for (const b of match.bots) {
        for (const e of b.engine.state.enemies) if (e.fromPool !== undefined) respawnsSeen++;
        fromPlayer += b.engine.state.enemies.filter((e) => e.fromPool === 0).length;
      }
    }
    expect(player.state.phase).not.toBe('wave_active');
    expect(fromPlayer).toBeGreaterThan(0);
    const round = match.lastRound!;
    // Player signed nothing; leaked transactions were signed on bot boards.
    expect(round.pools[0].signatures).toBe(0);
    const botSigs = round.pools.slice(1).reduce((a, p) => a + p.signatures, 0);
    expect(botSigs).toBeGreaterThan(originals);
    // All boards finish together.
    for (const b of match.bots) expect(b.engine.state.phase).toBe('between_waves');
    expect(respawnsSeen).toBeGreaterThan(0);
  }, 60000);

  it('bot leaks reach the player board', () => {
    const player = new GameEngine(12);
    const match = new Match(player);
    let seen = 0;
    for (let r = 0; r < 3 && player.state.phase !== 'game_over'; r++) {
      player.revealFrontierTile(player.state.frontier[0].id);
      let guard = 0;
      while (player.state.phase === 'wave_active' && guard++ < 60 * 900) {
        player.step(1 / 60);
        seen += player.state.enemies.filter((e) => e.fromPool !== undefined && e.fromPool > 0).length > 0 ? 1 : 0;
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(match.bots.length).toBe(5);
  }, 60000);
});
