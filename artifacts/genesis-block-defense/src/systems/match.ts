import { SeededRng } from '@/core/rng';
import { GameEngine, type MatchHooks } from '@/core/state';
import type { CombatEnemy } from './combat';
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
  /** Leaked respawns delivered to each board this round, for even release. */
  private respawnsReceived: number[] = [];
  /** Leaked transactions that crossed every board this round without being signed. */
  public respawnsDropped = 0;

  constructor(public readonly player: GameEngine) {
    const hooks: MatchHooks = {
      onWaveStarted: () => this.startBotRound(),
      onTicks: (_e, ticks) => this.stepBots(ticks),
      onWaveComplete: () => this.settle(),
      onReset: () => this.setup(),
      onLeak: (e, enemy) => this.routeLeak(e, enemy),
      canCompleteWave: () => this.allBoardsIdle(),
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
      engine.match = {
        onWaveComplete: () => {},
        onLeak: (e, enemy) => this.routeLeak(e, enemy),
        canCompleteWave: () => this.allBoardsIdle(),
      };
      this.bots.push({ poolId: id, engine, personality: createBotPersonality(this.rng) });
    }
    this.lastRound = null;
    this.pendingStarts = [];
    this.respawnsReceived = new Array(CONSENSUS_CONFIG.poolCount).fill(0);
    this.respawnsDropped = 0;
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
    this.respawnsReceived = new Array(CONSENSUS_CONFIG.poolCount).fill(0);
    this.respawnsDropped = 0;
  }

  private boards(): GameEngine[] {
    return [this.player, ...this.bots.map((b) => b.engine)];
  }

  /**
   * A board may end its wave only when every board is idle, because any board
   * that still has creeps can leak them onto the others.
   */
  private allBoardsIdle(): boolean {
    if (this.pendingStarts.length > 0) return false;
    return this.boards().every((e) => e.state.phase !== 'wave_active' || e.isBoardIdle());
  }

  /**
   * A leaked, unsigned transaction goes back to the mempool and respawns at full HP on
   * another board that hasn't seen it yet. Release is even: the board that has received
   * the fewest respawns this round gets it. Nobody chooses where leaks go.
   */
  private routeLeak(from: GameEngine, enemy: CombatEnemy): void {
    const boards = this.boards();
    const fromIdx = boards.indexOf(from);
    if (fromIdx < 0) return;
    const passes = enemy.visitedPools?.length ?? 0;
    if (passes >= CONSENSUS_CONFIG.leakRespawnPasses) {
      this.respawnsDropped++;
      return;
    }
    const visited = new Set(enemy.visitedPools ?? []);
    visited.add(fromIdx);
    const pending = new Set(this.pendingStarts.map((b) => b.engine));
    const candidates = boards
      .map((e, i) => ({ e, i }))
      .filter(({ e, i }) => !visited.has(i) && (e.state.phase === 'wave_active' || pending.has(e)));
    if (candidates.length === 0) {
      this.respawnsDropped++;
      return;
    }
    const min = Math.min(...candidates.map((c) => this.respawnsReceived[c.i] ?? 0));
    const tied = candidates.filter((c) => (this.respawnsReceived[c.i] ?? 0) === min);
    const target = tied.length === 1 ? tied[0] : this.rng.pick(tied);
    this.respawnsReceived[target.i] = (this.respawnsReceived[target.i] ?? 0) + 1;
    target.e.queueRespawn({
      type: enemy.type,
      entranceIndex: this.respawnsReceived[target.i] % 2,
      delayRemainingSec: CONSENSUS_CONFIG.leakRespawnDelaySec,
      hpMultiplier: 1,
      visitedPools: [...visited],
      fromPool: fromIdx,
    });
  }

  /** Starts one bot's round and catches it up on ticks the player already ran. */
  private startBot(bot: BotBoard, catchUpTicks: number): void {
    const e = bot.engine;
    if (e.state.phase !== 'between_waves') this.fastForward(e);
    const early = e.state.respawnQueue;
    botPrepareRound(e, bot.personality, this.rng);
    const pick = botPickFrontier(e, this.rng);
    if (pick) e.revealFrontierTile(pick);
    if (early.length) e.state.respawnQueue = [...e.state.respawnQueue, ...early];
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
