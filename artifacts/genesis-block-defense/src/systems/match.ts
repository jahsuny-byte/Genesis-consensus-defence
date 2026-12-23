import { SeededRng } from '@/core/rng';
import { hexKey } from '@/core/hex';
import { rotateHexToWedge } from '@/core/wedge';
import { getTileCellsOf } from './tileGen';
import { GameEngine, type MatchHooks } from '@/core/state';
import type { CombatEnemy } from './combat';
import { CONSENSUS_CONFIG } from '@/data/consensus';
import { SIMULATION_CONFIG } from '@/data/simulation';
import { botPickFrontier, botPrepareRound, createBotPersonality, type BotPersonality } from './botAI';
import { getWavePollution } from './power';
import { createInitialConsensusState, settleRound, updateNetworkFailure, type RoundResult } from './consensus';
import { getWaveBlockReward } from './economy';
import { getCirculatingCoin, getHeightAtWave, getPlayerIssuance } from './chain';
import { advanceMarketRound, cloneMarket, type MarketState, refreshReserves } from './market';
import { SEND_CONFIG } from '@/data/sends';
import type { PendingSpawn } from './spawning';
import type { SendPlan } from './sends';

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
  /** One coin price and market for the whole match. */
  public marketPrice = 0;
  public market!: MarketState;
  /** Sends made between waves, waiting for the next wave, per board index. */
  private queuedSends: PendingSpawn[][] = [];
  /** Creeps each board sent this round (for the HUD). */
  public sentThisRound: number[] = [];

  constructor(public readonly player: GameEngine) {
    const hooks: MatchHooks = {
      onWaveStarted: () => this.startBotRound(),
      onTicks: (_e, ticks) => this.stepBots(ticks),
      onWaveComplete: () => this.settle(),
      onReset: () => this.setup(),
      onLeak: (e, enemy) => this.routeLeak(e, enemy),
      canCompleteWave: () => this.allBoardsIdle(),
      onSell: (e, plan) => this.handleSell(e, plan),
      getOutsideFloat: () => this.getOutsideFloat(),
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
        onSell: (e, plan) => this.handleSell(e, plan),
        getOutsideFloat: () => this.getOutsideFloat(),
      };
      this.bots.push({ poolId: id, engine, personality: createBotPersonality(this.rng) });
    }
    this.lastRound = null;
    this.pendingStarts = [];
    this.respawnsReceived = new Array(CONSENSUS_CONFIG.poolCount).fill(0);
    this.respawnsDropped = 0;
    this.roundTicks = 0;
    this.queuedSends = new Array(CONSENSUS_CONFIG.poolCount).fill(0).map(() => []);
    this.sentThisRound = new Array(CONSENSUS_CONFIG.poolCount).fill(0);
    this.marketPrice = this.player.state.economy.coinPrice;
    this.market = cloneMarket(this.player.state.economy.market);
    // A fresh match opens the pool on the match's float (six boards' starting coin held).
    if (this.player.state.wave === 0) {
      this.market.refFloat = 0;
      this.market.fiatReserve = 0;
    }
    this.syncPrice();
    this.syncBorders();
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
    this.sentThisRound = new Array(CONSENSUS_CONFIG.poolCount).fill(0);
    // Deliver sends made while building. Bots haven't started yet; their queue is kept.
    const boards = this.boards();
    this.queuedSends.forEach((items, i) => {
      for (const it of items) boards[i]?.queueRespawn(it);
    });
    this.queuedSends = new Array(CONSENSUS_CONFIG.poolCount).fill(0).map(() => []);
    this.syncBorders();
  }

  /** Circulating coin not held by any player: what transaction fees (kill bounties) are paid from. */
  public getOutsideFloat(): number {
    const circ = getCirculatingCoin(getHeightAtWave(this.player.getSendWave()));
    const held = this.boards().reduce((t, e) => t + e.state.economy.coin, 0);
    return Math.max(0, circ - held);
  }

  /** Writes the shared market price to every board. */
  private syncPrice(): void {
    // The pool's coin side is the real outside float; price = fiat / coin.
    this.market.supply = getCirculatingCoin(getHeightAtWave(this.player.getSendWave()));
    this.marketPrice = refreshReserves(this.market, this.getOutsideFloat(), this.marketPrice);
    for (const e of this.boards()) {
      e.state.economy.coinPrice = this.marketPrice;
      e.state.economy.market = cloneMarket(this.market);
    }
  }

  /**
   * A sale on one board: the shared price moves, and the sold coin becomes
   * transactions on every other board. The seller is marked as visited, so
   * they can't sign them and leaks never route back to them.
   */
  private handleSell(from: GameEngine, plan: SendPlan): void {
    this.marketPrice = from.state.economy.coinPrice;
    this.market = cloneMarket(from.state.economy.market);
    this.syncPrice();
    const boards = this.boards();
    const fromIdx = boards.indexOf(from);
    if (fromIdx < 0 || plan.types.length === 0) return;
    this.sentThisRound[fromIdx] = (this.sentThisRound[fromIdx] ?? 0) + plan.types.length;
    // Bots sell during their prep, before their own wave starts, so use the player's phase.
    const roundLive = this.player.state.phase === 'wave_active';
    boards.forEach((e, i) => {
      if (i === fromIdx) return;
      plan.types.forEach((type, k) => {
        const item: PendingSpawn = {
          type,
          entranceIndex: k % 2,
          delayRemainingSec: k === 0 ? SEND_CONFIG.firstDelaySec : SEND_CONFIG.intervalSec,
          hpMultiplier: 1,
          visitedPools: [fromIdx],
          fromPool: fromIdx,
        };
        if (roundLive) e.queueRespawn(item);
        else this.queuedSends[i].push(item);
      });
    });
  }

  /**
   * Hard boundaries: gives each board the cells of every other board's tiles, rotated
   * into its own frame. Board i sits in wedge i (player 0, bots by poolId).
   */
  public syncBorders(): void {
    const boards = this.boards();
    const cells = boards.map((e) => e.state.tiles.filter((t) => !t.isBase).flatMap((t) => getTileCellsOf(t)));
    boards.forEach((e, i) => {
      const keys = new Set<string>();
      boards.forEach((_o, j) => {
        if (j === i) return;
        for (const c of cells[j]) keys.add(hexKey(rotateHexToWedge(c, j - i)));
      });
      e.setForeignCells(keys);
    });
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
    this.syncBorders();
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
      boards.map((e) => ({ signatures: e.state.waveSignatures, leaks: e.state.waveLeaks, hash: e.getWaveMiningHash() })),
      getWaveBlockReward(this.player.state.wave),
      this.rng,
      getPlayerIssuance(this.player.state.wave),
    );
    this.lastRound = round;
    boards.forEach((e, i) => e.applyRoundResult(round.pools[i], round.shares[i], round.totalSignatures));

    // Table pollution this round, for the lagged AQI reading and the smog it puts on the price.
    this.market.pollutionHistory = [
      ...(this.market.pollutionHistory ?? []),
      boards.reduce((sum, e) => sum + getWavePollution(e.state.economy), 0),
    ].slice(-20);
    // Shared market closes the round: signing raises fair value, then the price drifts toward it.
    const leaks = boards.reduce((a, e) => a + e.state.waveLeaks, 0);
    const tx = round.totalSignatures + leaks;
    // New coin went to the pools, not the market: resync the coin side before demand moves.
    this.marketPrice = refreshReserves(this.market, this.getOutsideFloat(), this.marketPrice);
    const signedShare = round.totalSignatures / Math.max(1, round.totalSignatures + this.respawnsDropped);
    this.marketPrice = advanceMarketRound(this.market, this.marketPrice, this.player.state.wave + 1, {
      signedShare,
      leakShare: tx > 0 ? leaks / tx : 0,
    }, this.rng);
    this.syncPrice();

    const networkFailed = updateNetworkFailure(consensus, signedShare);
    if (round.majorityPoolId !== null) {
      const pool = consensus.pools[round.majorityPoolId];
      this.player.endGame(
        pool.isPlayer
          ? `You held 51% of the network for ${CONSENSUS_CONFIG.majorityHoldWaves} waves. Your pool launched a 51% attack.`
          : `${pool.name} held 51% of the network for ${CONSENSUS_CONFIG.majorityHoldWaves} waves and launched a 51% attack.`,
      );
    } else if (networkFailed) {
      this.player.endGame(
        `The network failed at wave ${this.player.state.wave}. Too many creeps got through for ${CONSENSUS_CONFIG.networkFailWaves} waves in a row. The most signatures wins.`,
      );
    }
  }
}
