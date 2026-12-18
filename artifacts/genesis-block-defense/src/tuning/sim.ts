import { SeededRng } from '@/core/rng';
import { GameEngine } from '@/core/state';
import { getExpForNextLevel } from '@/data/towers';
import { botPickFrontier, botPrepareRound, createBotPersonality } from '@/systems/botAI';
import { Match } from '@/systems/match';
import { applyTuning, type TuneState } from './store';

export interface SimOptions {
  matches: number;
  waves: number;
  seed: number;
}

export interface SimResult {
  matches: number;
  avgWaves: number;
  /** Matches that ended by a 51% majority before the wave cap. */
  majorityEnds: number;
  /** Matches won by the pool that led after wave 5. */
  earlyLeaderWins: number;
  avgLeakRate: number;
  avgWaveSec: number;
  /** Final share of the top pool minus the bottom pool. */
  avgShareSpread: number;
  avgTowers: number;
  avgTowerLevel: number;
  maxTowerLevel: number;
  /** Per wave, averaged over matches and all six pools. */
  perWave: { wave: number; leakRate: number; coin: number; exp: number; waveSec: number; towers: number }[];
  ms: number;
}

function towerLifetimeExp(level: number, exp: number): number {
  let total = exp;
  for (let l = 1; l < level; l++) total += getExpForNextLevel(l);
  return total;
}

function totalExp(e: GameEngine): number {
  return e.state.towers.reduce((a, t) => a + towerLifetimeExp(t.level, t.exp ?? 0), 0);
}

export function runBatch(tune: TuneState, opt: SimOptions, onProgress?: (done: number, total: number) => void): SimResult {
  const t0 = Date.now();
  applyTuning(tune);
  const perWave = Array.from({ length: opt.waves }, (_, i) => ({ wave: i + 1, leakRate: 0, coin: 0, exp: 0, waveSec: 0, towers: 0, n: 0 }));
  let wavesSum = 0;
  let majorityEnds = 0;
  let leaderWins = 0;
  let leakSum = 0;
  let leakN = 0;
  let secSum = 0;
  let spreadSum = 0;
  let towerSum = 0;
  let levelSum = 0;
  let levelN = 0;
  let maxLevel = 1;

  for (let m = 0; m < opt.matches; m++) {
    const seed = (opt.seed + m * 1013) >>> 0;
    const player = new GameEngine(seed);
    const match = new Match(player);
    const rng = new SeededRng((seed ^ 0xabc) >>> 0);
    const personality = createBotPersonality(rng);
    let leaderAt5: number | null = null;

    for (let w = 0; w < opt.waves; w++) {
      if (player.state.phase === 'game_over') break;
      botPrepareRound(player, personality, rng);
      const pick = botPickFrontier(player, rng);
      if (!pick) break;
      const boards = () => [player, ...match.bots.map((b) => b.engine)];
      const coinBefore = boards().map((e) => e.state.summary.totalCoinEarned);
      const expBefore = boards().map(totalExp);
      const tickBefore = player.state.tick;
      if (!player.revealFrontierTile(pick)) break;
      let guard = 0;
      while (player.state.phase === 'wave_active' && guard++ < 60 * 900) player.step(1 / 60);
      const secs = (player.state.tick - tickBefore) / 60;
      const pw = perWave[w];
      const bs = boards();
      const round = match.lastRound;
      let leaks = 0;
      let total = 0;
      bs.forEach((e, i) => {
        // waveLeaks/waveSignatures reset at the next wave start, so they still hold this round.
        leaks += e.state.waveLeaks;
        total += e.state.waveLeaks + e.state.waveSignatures;
        pw.coin += e.state.summary.totalCoinEarned - coinBefore[i];
        pw.exp += totalExp(e) - expBefore[i];
        pw.towers += e.state.towers.length;
      });
      pw.leakRate += total > 0 ? leaks / total : 0;
      pw.waveSec += secs;
      pw.n += 1;
      leakSum += total > 0 ? leaks / total : 0;
      leakN++;
      secSum += secs;
      if (w === 4 && round) {
        const s = round.shares;
        leaderAt5 = s.indexOf(Math.max(...s));
      }
    }

    const c = player.state.consensus;
    wavesSum += player.state.wave;
    const shares = c.pools.map((p) => p.totalSignatures);
    const sum = shares.reduce((a, b) => a + b, 0) || 1;
    const fr = shares.map((s) => s / sum);
    spreadSum += Math.max(...fr) - Math.min(...fr);
    if (player.state.phase === 'game_over' && player.state.wave < opt.waves) majorityEnds++;
    const winner = shares.indexOf(Math.max(...shares));
    if (leaderAt5 !== null && winner === leaderAt5) leaderWins++;
    for (const e of [player, ...match.bots.map((b) => b.engine)]) {
      towerSum += e.state.towers.length;
      for (const t of e.state.towers) {
        levelSum += t.level;
        levelN++;
        maxLevel = Math.max(maxLevel, t.level);
      }
    }
    onProgress?.(m + 1, opt.matches);
  }

  const M = Math.max(1, opt.matches);
  return {
    matches: opt.matches,
    avgWaves: wavesSum / M,
    majorityEnds,
    earlyLeaderWins: leaderWins,
    avgLeakRate: leakN ? leakSum / leakN : 0,
    avgWaveSec: leakN ? secSum / leakN : 0,
    avgShareSpread: spreadSum / M,
    avgTowers: towerSum / (M * 6),
    avgTowerLevel: levelN ? levelSum / levelN : 1,
    maxTowerLevel: maxLevel,
    perWave: perWave
      .filter((p) => p.n > 0)
      .map((p) => ({
        wave: p.wave,
        leakRate: p.leakRate / p.n,
        coin: p.coin / (p.n * 6),
        exp: p.exp / (p.n * 6),
        waveSec: p.waveSec / p.n,
        towers: p.towers / (p.n * 6),
      })),
    ms: Date.now() - t0,
  };
}
