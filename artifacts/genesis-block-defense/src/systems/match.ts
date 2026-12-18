import { SeededRng } from '@/core/rng';
import { GameEngine, type MatchHooks } from '@/core/state';
import { CONSENSUS_CONFIG } from '@/data/consensus';
import { SIMULATION_CONFIG } from '@/data/simulation';
import { botPickFrontier, botPrepareRound, createBotPersonality, type BotPersonality } from './botAI';
import { createInitialConsensusState, settleRound, type RoundResult } from './consensus';
import { getWaveBlockReward } from './economy';

export interface BotBoard {
  poolId: number; // 1..5, also its wedge index
  engine: GameEngine;
  personality: BotPersonality;
}

/** Safety cap when fast-forwarding a bot board to the end of its wave (15 min of sim). */
const MAX_FAST_FORWARD_TICKS = Math.round(900 / SIMULATION_CONFIG.fixedTickSec);

/**
 * Runs the player's board plus five bot boards as one six-pool match.
 * Every board plays the same wave number at the same time. When the player's
 * wave ends, unfinished bot boards are fast-forwarded and the round is settled
 * for all six pools at once.
 */
export class Match {
  public bots: BotBoard[] = [];
  public lastRound: RoundResult | null = null;
  private rng!: SeededRng;
  private version = 0;
  /** Bots whose round hasn't started yet; started one per frame to spread the work. */
  private pendingStarts: BotBoard[] = [];
  /** Ticks the player has run since the current round started. */
  private roundTicks = 0;

  constructor(public readonly player: GameEngine) {
    const hooks: MatchHooks = {
      onWaveStarted: () => this.startBotRound(),
      onTicks: (_e, ticks) => this.stepBots(ticks),
      onWaveComplete: () => this.settle(),
      onReset: () => this.setup(),
    };
    player.match = hooks;
    this.setup();
  }

  /** Increments when the match is rebuilt (new run or load), for full redraws. */
  public get boardVersion(): number {
    return this.version;
  }

  private setup(): void {
    const seed = this.player.state.seed >>> 0;
    this.rng = new SeededRng((seed ^ 0x9e3779b9) >>> 0);
    this.player.state.consensus = createInitialConsensusState(new SeededRng((seed ^ 0x5eed) >>> 0));
    this.bots = [];
    for (let id = 1; id < CONSENSUS_CONFIG.poolCount; id++) {
      const engine = new GameEngine((seed * 31 + id * 7919) >>> 0);
      engine.match = { onWaveComplete: () => {} };
      this.bots.push({ poolId: id, engine, personality: createBotPersonality(this.rng) });
    }
    this.lastRound = null;
    this.pendingStarts = [];
    this.roundTicks = 0;
    this.version++;
  }

  /**
   * Queues every bot to start its round. Each bot's prep and tile reveal costs a few
   * milliseconds, so they start one per frame instead of all on the wave-start frame.
   */
  private startBotRound(): void {
    this.pendingStarts = [...this.bots];
    this.roundTicks = 0;
  }

  /** Starts one bot's round and catches it up on ticks the player already ran. */
  private startBot(bot: BotBoard, catchUpTicks: number): void {
    const e = bot.engine;
    if (e.state.phase !== 'between_waves') this.fastForward(e);
    botPrepareRound(e, bot.personality, this.rng);
    const pick = botPickFrontier(e, this.rng);
    if (pick) e.revealFrontierTile(pick);
    if (catchUpTicks > 0 && e.state.phase === 'wave_active') e.stepTick(catchUpTicks);
  }

  private flushPendingStarts(): void {
    while (this.pendingStarts.length > 0) this.startBot(this.pendingStarts.shift()!, this.roundTicks);
  }

  private stepBots(ticks: number): void {
    // Start at most one waiting bot per frame, caught up to where the player was before this frame.
    const next = this.pendingStarts.shift();
    if (next) this.startBot(next, this.roundTicks);
    this.roundTicks += ticks;
    for (const bot of this.bots) {
      if (this.pendingStarts.includes(bot)) continue;
      if (bot.engine.state.phase === 'wave_active') bot.engine.stepTick(ticks);
    }
  }

  private fastForward(e: GameEngine): void {
    let n = 0;
    while (e.state.phase === 'wave_active' && n < MAX_FAST_FORWARD_TICKS) {
      e.stepTick(60);
      n += 60;
    }
  }

  private settle(): void {
    this.flushPendingStarts();
    for (const bot of this.bots) this.fastForward(bot.engine);
    const boards = [this.player, ...this.bots.map((b) => b.engine)];
    const consensus = this.player.state.consensus;
    const round = settleRound(
      consensus,
      boards.map((e) => ({ signatures: e.state.waveSignatures, leaks: e.state.waveLeaks })),
      getWaveBlockReward(this.player.state.wave),
      this.rng,
    );
    this.lastRound = round;
    boards.forEach((e, i) => e.applyRoundResult(round.pools[i], round.shares[i], round.totalSignatures));

    if (round.majorityPoolId !== null) {
      const pool = consensus.pools[round.majorityPoolId];
      this.player.endGame(
        pool.isPlayer
          ? 'You reached 51% of the network. Your pool launched a 51% attack.'
          : `${pool.name} reached 51% of the network and launched a 51% attack.`,
      );
    }
  }
}
