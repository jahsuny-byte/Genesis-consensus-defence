import { TUNING } from '@/data/tuning';
import { getCirculatingCoin, getHeightAtWave } from '@/systems/chain';
import { CHAIN_CONFIG } from '@/data/chain';
import { EventBus, type VisualEffect } from './events';
import {
  HEX_SIZE,
  hexDistance,
  hexKey,
  hexToPixel,
  type HexCoord,
} from './hex';
import { SeededRng, type RngState } from './rng';
import { createInitialConsensusState, type ConsensusState } from '@/systems/consensus';
import {
  BANNER_EVENT_CONFIG,
  COMBAT_CONFIG,
  SIMULATION_CONFIG,
} from '@/data/simulation';
import { ENEMY_DEFINITIONS } from '@/data/enemies';
import {
  ATTACK_MODIFIERS,
  IMPLEMENTED_ATTACK_MODIFIER_IDS,
  type AttackModifierId,
} from '@/data/modifiers';
import {
  DIFFICULTY_PRESETS,
  getEntryName,
  getEntryRarityBoost,
  isBannerLevel,
  resolveCombinationInfo,
  type CodexEntry,
  getDifficultyHpMultiplier,
  type DifficultyConfig,
  type DifficultyPresetId,
  GENERIC_STATS,
} from '@/data/bannerRules';
import {
  BANNER_CONFIG,
  BANNER_RARITY_ORDER,
  rollBannerRarity,
  type ActiveBanner,
  type AutoPickFallback,
  type BannerOfferCard,
  type BannerRarity,
  type BannerToken,
  type EventBannerRouting,
} from '@/data/banners';
import {
  canUseBanner,
  isOfferStale, compoundStatValue, generateTowerBannerOffer, getCompoundBase, getCompoundPerUnit, getCompoundValue, getPickHashCheck, getSkillHashCost, getTowerHashEfficiency, getTowerHashProduction, getTowerSkillHashDraw, getWorkingSlots, isBrownedOut, isCompoundEntry } from '@/systems/bannerSystem';
import {
  BASE_TOWER_CONFIG,
  getTowerEnergyDraw,
  getTowerHashOutput,
  getTierName,
  getTierUpgradeCost,
  TOWER_TIER_CONFIG,
  getExpForNextLevel,
  getTowerTypeCost,
  type TargetingPriority,
} from '@/data/towers';
import {
  ECONOMY_CONFIG,
  MINING_HARDWARE,
  MINING_HARDWARE_ORDER,
  POWER_SOURCES,
  POWER_SOURCE_ORDER,
  STORAGE_TIERS,
  type MiningHardwareId,
  type PowerSourceId,
} from '@/data/economy';
import {
  createBaseTile,
  generateFrontierCandidates,
  slotHasOpenSide,
  generateTile,
  isCellBuildable,
  findTileAt,
  type FrontierCandidate,
  type TileData,
} from '@/systems/tileGen';
import {
  distancePx,
  resolvePoolAura,
  isJammed,
  resolveTowerAttack,
  spreadBurns,
  type CombatEnemy,
  type CombatTower,
} from '@/systems/combat';
import {
  computeTowerStats,
  createDefaultGroups,
  getPrimaryModifierKey,
  selectTarget,
  type TowerGroupRule,
  type TowerSupport,
} from '@/systems/targeting';
import type { TowerSlotEntry } from '@/systems/bannerSystem';
import { planSend, type SendPlan } from '@/systems/sends';
import { applyRoutesToTiles, computeRoutes, creepHexRoute, goalTile, hexRouteToPixels, keepsBoardOpen, repathEnemy, rollDetourSeed } from '@/systems/board';
import { CONSENSUS_CONFIG } from '@/data/consensus';
import { MARKET_CONFIG } from '@/data/market';
import { getWaveCountMult } from '@/data/waves';
import { MAZE_CONFIG } from '@/data/tileBias';
import { getPlantUpgradeOptions, getTileOverclocks, overclockBonus, plantUpgradeCost, plantUpgradeName, powerSpec, type PlantUpgradeId, PLANT_SWITCH, POWER_BUILD_CONFIG, getWavePollution, computeTowerPowerShares, getPowerTotals, powerBuildCost, powerBuildingName, type PowerBuilding, type PowerSelection } from '@/systems/power';
import { advanceMarketRound, createInitialMarket, quoteSale, refreshReserves } from '@/systems/market';
import {
  MERGE_CONFIG,
  POOL_AURA_CONFIG,
  getPoolAura,
  getPoolName,
  getSlotsForTier,
} from '@/data/pools';
import {
  createInitialEconomyState,
  sellCoin,
  settleWaveEconomy,
  type RigLoad,
  type EconomyState,
  type WaveEconomySettlement,
} from '@/systems/economy';
import {
  buildTestWaveQueue,
  buildWaveSpawnQueue,
  createEnemyInstance,
  createPathForEnemyType,
  tickEnemies,
  type PendingSpawn,
} from '@/systems/spawning';

export type { ActiveBanner, BannerOfferCard, BannerToken };

export interface RunSummary {
  wavesCleared: number;
  enemiesKilled: number;
  totalCoinEarned: number;
  totalFiatEarned: number;
  towersBuilt: number;
  blocksFoundTotal: number;
  seed: number;
}

export interface GameState {
  version: number;
  seed: number;
  rng: RngState;
  phase: 'between_waves' | 'wave_active' | 'game_over';
  /** Why the game ended. The winner is always decided by total signatures. */
  endReason: string | null;
  wave: number;
  /** Total fixed simulation ticks elapsed */
  tick: number;
  /** Sub-tick time accumulator (seconds) for fixed-timestep execution */
  tickAccumulatorSec: number;
  baseHp: number;
  maxBaseHp: number;
  gameSpeed: 1 | 2 | 3;
  paused: boolean;

  tiles: TileData[];
  /** Bumped whenever creep routes change (buildings placed or removed). */
  routeVersion: number;
  /** Shortest creep routes, mempool -> each entrance of the leak tile. */
  routes: HexCoord[][];
  /** Chance this wave that a creep takes the shortest route (else a detour). */
  waveShortestShare: number;
  frontier: FrontierCandidate[];
  activeWaveTileId: string | null;

  towers: CombatTower[];
  towerGroups: TowerGroupRule[];
  selectedTowerId: string | null;
  selectedGroupId: string | null;
  selectedBuildType: AttackModifierId;
  placementMode: boolean;
  /** Plant or battery waiting to be placed on the map (next tap places it). */
  powerPlacement: PowerSelection | null;
  /** Placed plant or battery whose panel is open. */
  selectedPowerId?: string | null;

  enemies: CombatEnemy[];
  spawnQueue: PendingSpawn[];
  /** Leaked transactions from other pools, respawning from the mempool. */
  respawnQueue: PendingSpawn[];
  nextEntitySeq: number;

  economy: EconomyState;
  /** Six pools: signatures, confirmations and rolling share. */
  consensus: ConsensusState;
  /** Originals signed / leaked / spawned during the active wave. */
  waveSignatures: number;
  waveLeaks: number;
  /** Leftover hash sampled while creeps are on the board; the average is what mines coin. */
  waveHashSum?: number;
  waveHashSamples?: number;
  waveOriginals: number;
  lastSettlement: WaveEconomySettlement | null;

  // Progression & banner token system
  difficulty: DifficultyPresetId;
  difficultyConfig: DifficultyConfig;
  towersPurchased: number;
  towersPurchasedByType: Partial<Record<AttackModifierId, number>>;
  upgradePurchaseCounts: Record<string, number>;
  rerollsRemaining: number;
  activeBanner: ActiveBanner | null;
  pendingBannerOffersByTokenId: Record<string, ActiveBanner>;
  unassignedBanners: BannerToken[];
  eventBannerRouting: EventBannerRouting;
  nextBannerEventWave: number;
  codex: CodexEntry[];

  // Testing overrides for tile generation
  debugTileOverrides: {
    entranceCount: number | null;
    pathLength: number | null;
  };

  summary: RunSummary;
}

export function createInitialGameState(seed: number = SIMULATION_CONFIG.defaultSeed): GameState {
  const rng = new SeededRng(seed);
  const baseTile = createBaseTile();
  // Two revealed starting tiles in a row leading away from base along direction 0: (5,4) and (10,8)
  // One starting tile; the frontier grows from it.
  const tile1 = generateTile('tile-1', 1, baseTile, 0, 1, rng, 0, undefined, [baseTile]);
  const tiles = [baseTile, tile1];

  const frontier = generateFrontierCandidates(tiles, tile1, 1, rng, 0);

  return {
    version: 1,
    seed,
    rng: rng.getState(),
    phase: 'between_waves',
    wave: 0,
    tick: 0,
    tickAccumulatorSec: 0,
    endReason: null,
    baseHp: ECONOMY_CONFIG.startingBaseHp,
    maxBaseHp: ECONOMY_CONFIG.startingBaseHp,
    gameSpeed: 1,
    paused: false,

    tiles,
    frontier,
    activeWaveTileId: null,

    towers: [],
    towerGroups: createDefaultGroups(),
    selectedTowerId: null,
    selectedGroupId: null,
    selectedBuildType: 'chain',
    placementMode: true,
    powerPlacement: null,

    enemies: [],
    spawnQueue: [],
    respawnQueue: [],
    nextEntitySeq: 1,

    economy: createInitialEconomyState(),
    consensus: createInitialConsensusState(new SeededRng((seed ^ 0x5eed) >>> 0)),
    waveSignatures: 0,
    waveLeaks: 0,
    waveOriginals: 0,
    lastSettlement: null,

    difficulty: 'standard',
    difficultyConfig: { ...DIFFICULTY_PRESETS.standard },
    towersPurchased: 0,
    towersPurchasedByType: {},
    upgradePurchaseCounts: {},
    rerollsRemaining: DIFFICULTY_PRESETS.standard.startingRerolls,
    activeBanner: null,
    pendingBannerOffersByTokenId: {},
    unassignedBanners: [],
    eventBannerRouting: 'ask',
    nextBannerEventWave: rng.int(
      DIFFICULTY_PRESETS.standard.bannerEventMinWaves,
      DIFFICULTY_PRESETS.standard.bannerEventMaxWaves,
    ),
    codex: [],

    routeVersion: 0,
    routes: [],
    waveShortestShare: 0.7,
    debugTileOverrides: {
      entranceCount: null,
      pathLength: null,
    },

    summary: {
      wavesCleared: 0,
      enemiesKilled: 0,
      totalCoinEarned: 0,
      totalFiatEarned: 0,
      towersBuilt: 0,
      blocksFoundTotal: 0,
      seed,
    },
  };
}

export function serializeGameState(state: GameState): string {
  return JSON.stringify(state);
}

export function deserializeGameState(json: string): GameState {
  const parsed = JSON.parse(json) as GameState;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tiles) || !parsed.economy) {
    throw new Error('Invalid Genesis Block Defense save payload');
  }
  // Older saves predate the consensus system.
  if (!parsed.consensus) {
    parsed.consensus = createInitialConsensusState(new SeededRng((parsed.seed ^ 0x5eed) >>> 0));
  }
  parsed.endReason ??= null;
  parsed.waveSignatures ??= 0;
  parsed.waveLeaks ??= 0;
  parsed.respawnQueue ??= [];
  if (parsed.economy) {
    parsed.economy.sendVolatility ??= 0;
    parsed.economy.market ??= createInitialMarket(parsed.economy.coinPrice);
    // Older saves tracked adoption, FUD and conviction; the market now has one fair value.
    if (typeof parsed.economy.market.fairValue !== 'number') parsed.economy.market.fairValue = Math.max(MARKET_CONFIG.basePrice, parsed.economy.coinPrice);
  }
  parsed.waveOriginals ??= 0;
  // Nuclear plants were removed.
  for (const b of parsed.economy.powerBuildings ?? []) if ((b.plant as string) === 'nuclear') b.plant = 'hydro';
  return parsed;
}

/** Ticks between readings of leftover hash during a wave. */
const HASH_SAMPLE_TICKS = 6;

/** Hooks a Match uses to run six boards as one round. */
export interface MatchHooks {
  onWaveStarted?: (engine: GameEngine) => void;
  onTicks?: (engine: GameEngine, ticks: number) => void;
  /** Called after the board's own wave ends; the match settles blocks for all boards. */
  onWaveComplete: (engine: GameEngine) => void;
  onReset?: (engine: GameEngine) => void;
  /** An unsigned transaction leaked off this board; the match respawns it on another board. */
  onLeak?: (engine: GameEngine, enemy: CombatEnemy) => void;
  /** Whether this board may end its wave (false while other boards can still leak onto it). */
  canCompleteWave?: (engine: GameEngine) => boolean;
  /** Coin was sold on this board: share the new price and send creeps to the other boards. */
  onSell?: (engine: GameEngine, plan: SendPlan) => void;
  /** Circulating coin held outside all players (pays kill bounties as transaction fees). */
  getOutsideFloat?: () => number;
}

export class GameEngine {
  /** Set when this board is part of a six-pool match. */
  public match: MatchHooks | null = null;
  /** Player's board only: banners pop up one by one when a wave ends (bots pick their own). */
  public autoOpenBanners = false;
  /**
   * Cells past this board's wedge edge held by other players' tiles, in this board's frame.
   * Set by the match. Sides touching them are a hard boundary: creeps never leak there.
   */
  public foreignKeys: ReadonlySet<string> = new Set();

  /** Updates the other players' border cells; re-routes and drops enclosed frontier slots. */
  public setForeignCells(keys: ReadonlySet<string>): void {
    if (keys.size === this.foreignKeys.size && [...keys].every((k) => this.foreignKeys.has(k))) return;
    this.foreignKeys = keys;
    this.state.frontier = this.state.frontier.filter((f) => !f.previewTile.tri || slotHasOpenSide(this.state.tiles, f.previewTile.tri, keys));
    this.rerouteAll();
    this.notify();
  }
  public state: GameState;
  public rng: SeededRng;
  public readonly events = new EventBus();
  private tileMap = new Map<string, TileData>();

  constructor(seed: number = SIMULATION_CONFIG.defaultSeed) {
    this.state = createInitialGameState(seed);
    this.rng = SeededRng.fromState(this.state.rng);
    this.rerouteAll();
  }

  private rebuildTileMap(): void {
    this.tileMap.clear();
    for (const t of this.state.tiles) {
      this.tileMap.set(t.id, t);
    }
  }

  /** Cells creeps can't walk through: towers (and later, power buildings). */
  public blockedKeys(): Set<string> {
    const keys = new Set(this.state.towers.map((t) => hexKey({ q: t.q, r: t.r })));
    for (const b of this.state.economy.powerBuildings ?? []) keys.add(hexKey({ q: b.q, r: b.r }));
    return keys;
  }

  /** Picks a plant or battery to place; the next map tap places it. Null cancels. */
  public setPowerPlacement(sel: PowerSelection | null): void {
    this.state.powerPlacement = sel;
    if (sel) {
      this.events.emit('toast', { message: `Tap a cell to place ${powerBuildingName(sel)} ($${powerBuildCost(sel)})`, tone: 'info' });
    }
    this.notify();
  }

  /** Same rules as towers: an open cell on a revealed tile that keeps every route open. */
  public canPlacePowerAt(cell: HexCoord): boolean {
    return this.canPlaceTowerAt(cell);
  }

  public placePowerBuilding(cell: HexCoord, sel?: PowerSelection): PowerBuilding | null {
    const pick = sel ?? this.state.powerPlacement;
    if (!pick || this.state.phase === 'game_over') return null;
    if (!this.canPlacePowerAt(cell)) return null;
    const cost = powerBuildCost(pick);
    const econ = this.state.economy;
    if (econ.fiat < cost) {
      this.events.emit('sfx', { cue: 'error' });
      this.events.emit('toast', { message: `Need $${cost} Fiat for ${powerBuildingName(pick)}`, tone: 'warn' });
      return null;
    }
    const tile = findTileAt(cell, this.state.tiles);
    if (!tile) return null;
    econ.fiat = Number((econ.fiat - cost).toFixed(2));
    const b: PowerBuilding = {
      id: `power-${this.state.nextEntitySeq++}`,
      kind: pick.kind,
      ...(pick.kind === 'plant' ? { plant: pick.plant ?? 'solar' } : { batteryLevel: pick.batteryLevel ?? 1 }),
      q: cell.q,
      r: cell.r,
      tileId: tile.id,
      costFiat: cost,
      ...(pick.kind === 'plant' && this.state.phase === 'wave_active' ? { ranThisWave: true } : {}),
    };
    econ.powerBuildings = [...(econ.powerBuildings ?? []), b];
    if (!sel) this.state.powerPlacement = null;
    this.rerouteAll();
    this.events.emit('sfx', { cue: 'place_plant' });
    this.events.emit('toast', { message: `Built ${powerBuildingName(b)} (-$${cost})`, tone: 'success' });
    this.notify();
    return b;
  }

  /** Removes a plant or battery and refunds 80% of its fiat cost. */
  public demolishPowerBuilding(id: string): number {
    const econ = this.state.economy;
    const b = (econ.powerBuildings ?? []).find((x) => x.id === id);
    if (!b) return 0;
    const refund = Number((b.costFiat * POWER_BUILD_CONFIG.demolishRefund).toFixed(2));
    econ.powerBuildings = econ.powerBuildings.filter((x) => x.id !== id);
    if (this.state.selectedPowerId === id) this.state.selectedPowerId = null;
    // Its smog this wave is already in the air.
    if (this.state.phase === 'wave_active' && b.kind === 'plant' && b.ranThisWave) {
      econ.demolishedPollution = (econ.demolishedPollution ?? 0) + powerSpec(b).pollution;
    }
    econ.fiat = Number((econ.fiat + refund).toFixed(2));
    // Stored energy can't exceed the smaller capacity.
    econ.energy = Math.min(econ.energy, getPowerTotals(econ).capacity);
    this.rerouteAll();
    this.events.emit('sfx', { cue: 'sell' });
    this.events.emit('toast', { message: `Demolished ${powerBuildingName(b)} (+$${refund})`, tone: 'info' });
    this.notify();
    return refund;
  }

  /** Opens the panel of a placed plant or battery. */
  public selectPowerBuilding(id: string | null): void {
    this.state.selectedPowerId = id;
    if (id) this.state.selectedTowerId = null;
    this.notify();
  }

  /** Gives a plant its one permanent upgrade. */
  public upgradePlant(id: string, upgrade: PlantUpgradeId): boolean {
    const econ = this.state.economy;
    const b = (econ.powerBuildings ?? []).find((x) => x.id === id);
    if (!b || b.kind !== 'plant' || b.upgrade || this.state.phase === 'game_over') return false;
    const plant = b.plant ?? 'solar';
    if (!getPlantUpgradeOptions(plant).includes(upgrade)) return false;
    const cost = plantUpgradeCost(plant);
    if (econ.fiat < cost) {
      this.events.emit('sfx', { cue: 'error' });
      this.events.emit('toast', { message: `Need $${cost} Fiat for ${plantUpgradeName(plant, upgrade)}`, tone: 'warn' });
      return false;
    }
    const smogBefore = powerSpec(b).pollution;
    econ.fiat = Number((econ.fiat - cost).toFixed(2));
    b.costFiat += cost;
    b.upgrade = upgrade;
    // A filter bought mid-wave cleans the next wave, not the smog already made.
    if (this.state.phase === 'wave_active' && b.ranThisWave) {
      econ.demolishedPollution = (econ.demolishedPollution ?? 0) + Math.max(0, smogBefore - powerSpec(b).pollution);
    }
    this.events.emit('sfx', { cue: 'place_plant' });
    this.events.emit('toast', { message: `${plantUpgradeName(plant, upgrade)} fitted (-$${cost})`, tone: 'success' });
    this.notify();
    return true;
  }

  /** The wave an overclock would run in: this one, or the next if no wave is live. */
  private overclockWave(): number {
    return this.state.phase === 'wave_active' ? this.state.wave : this.state.wave + 1;
  }

  /** Why a battery can't be overclocked now, or null if it can. */
  public getOverclockBlocker(b: PowerBuilding): string | null {
    if (b.kind !== 'battery' || this.state.phase === 'game_over') return 'Not available';
    const wave = this.overclockWave();
    if (b.overclockWave === wave) return 'Already overclocking';
    if ((this.getTileOverclock(b.tileId)) >= overclockBonus(b.batteryLevel)) return 'This tile is already overclocked';
    const need = powerSpec(b).capacity;
    if (this.state.economy.energy < need) return `Needs ${need} MWh stored`;
    return null;
  }

  /** Empties a battery: every powered tower on its tile fires faster and makes more hash for one wave. */
  public overclockBattery(id: string): boolean {
    const econ = this.state.economy;
    const b = (econ.powerBuildings ?? []).find((x) => x.id === id);
    if (!b || this.getOverclockBlocker(b)) return false;
    econ.energy = Number((econ.energy - powerSpec(b).capacity).toFixed(2));
    b.overclockWave = this.overclockWave();
    this.events.emit('sfx', { cue: 'place_plant' });
    this.events.emit('toast', { message: `Overclock: +${Math.round(overclockBonus(b.batteryLevel) * 100)}% fire rate and hash on this tile ${this.state.phase === 'wave_active' ? 'until this wave ends' : 'for the next wave'}`, tone: 'success' });
    this.notify();
    return true;
  }

  public getTileOverclock(tileId: string): number {
    return getTileOverclocks(this.state.economy.powerBuildings, this.overclockWave()).get(tileId) ?? 0;
  }

  /** Overclock bonus on this tower. A browned-out tower has no power to overclock with. */
  public getTowerOverclock(tower: CombatTower): number {
    const live = getTileOverclocks(this.state.economy.powerBuildings, this.overclockWave());
    if (live.size === 0 || isBrownedOut(tower)) return 0;
    return live.get(findTileAt({ q: tower.q, r: tower.r }, this.state.tiles)?.id ?? '') ?? 0;
  }

  /** Turns a gas or coal plant on or off. Coal needs a full wave to restart; gas is instant. */
  public togglePlant(id: string): void {
    const b = (this.state.economy.powerBuildings ?? []).find((x) => x.id === id);
    const sw = b?.kind === 'plant' ? PLANT_SWITCH[b.plant ?? 'solar'] : undefined;
    if (!b || !sw || this.state.phase === 'game_over') return;
    if (!b.off) {
      b.off = true;
    } else if (b.onFromWave !== undefined) {
      b.onFromWave = undefined; // cancel the restart
    } else if (sw.restartWaves > 0) {
      b.onFromWave = this.state.wave + 1 + sw.restartWaves;
    } else {
      this.startPlant(b);
    }
    this.updatePowerShares();
    this.notify();
  }

  private startPlant(b: PowerBuilding): void {
    b.off = false;
    b.onFromWave = undefined;
    if (this.state.phase === 'wave_active') b.ranThisWave = true;
  }

  /** Recomputes all creep routes around buildings and moves live creeps onto them. */
  public rerouteAll(): void {
    const blocked = this.blockedKeys();
    const goal = goalTile(this.state.tiles, this.state.activeWaveTileId);
    this.state.routes = computeRoutes(this.state.tiles, goal, blocked, this.foreignKeys);
    this.state.tiles = applyRoutesToTiles(this.state.tiles, this.state.routes);
    this.rebuildTileMap();
    this.state.routeVersion = (this.state.routeVersion ?? 0) + 1;
    const live = goal ? this.tileMap.get(goal.id) : undefined;
    if (!live) return;
    for (const e of this.state.enemies) repathEnemy(e, this.state.tiles, live, blocked, this.foreignKeys);
  }

  private syncRng(): void {
    this.state.rng = this.rng.getState();
  }

  private notify(): void {
    this.updatePowerShares();
    this.activateSkillsWithSpareHash();
    this.syncRng();
    this.events.emit('stateChanged');
  }

  public resetRun(newSeed?: number): void {
    const seed = newSeed ?? this.rng.int(1, 999999);
    this.state = createInitialGameState(seed);
    this.rng = SeededRng.fromState(this.state.rng);
    this.rerouteAll();
    this.events.emit('toast', { message: `New run started (Seed #${seed})`, tone: 'info' });
    this.match?.onReset?.(this);
    this.notify();
  }

  public toJSON(): string {
    this.syncRng();
    return serializeGameState(this.state);
  }

  public loadFromJSON(json: string): void {
    const loaded = deserializeGameState(json);
    if (loaded.tiles.some((t) => !t.isBase && !t.tri)) {
      throw new Error('This save uses the old hexagon map and cannot be loaded.');
    }
    for (const t of loaded.towers) {
      if (typeof t.exp !== 'number') t.exp = 0;
      if (typeof t.level !== 'number') t.level = 1;
      if (typeof t.expToNextLevel !== 'number') t.expToNextLevel = getExpForNextLevel(t.level);
      if (typeof t.pendingLevelUps !== 'number') t.pendingLevelUps = 0;
      if (!t.towerType) {
        const key = Object.keys(t.attackModifiers || {})[0] as AttackModifierId | undefined;
        t.towerType = key ?? 'chain';
      }
      if (!Array.isArray(t.slots)) t.slots = [];
      if (!Array.isArray(t.assignedBanners)) t.assignedBanners = [];
      if (!Array.isArray(t.priorityList)) t.priorityList = [];
      if (!t.autoPickFallback) t.autoPickFallback = 'ask';
      if (t.displayName === undefined) t.displayName = null;
      if (typeof t.totalHashInvested !== 'number') t.totalHashInvested = 30;
      if (typeof t.totalFiatInvested !== 'number') t.totalFiatInvested = t.totalHashInvested;
    }
    if (!loaded.debugTileOverrides) {
      loaded.debugTileOverrides = { entranceCount: null, pathLength: null };
    }
    if (!loaded.selectedBuildType) {
      loaded.selectedBuildType = 'chain';
    }
    if (!loaded.towersPurchasedByType) {
      loaded.towersPurchasedByType = {};
    }
    if (!loaded.difficulty) {
      loaded.difficulty = 'standard';
    }
    if (!loaded.difficultyConfig) {
      loaded.difficultyConfig = { ...DIFFICULTY_PRESETS[loaded.difficulty] };
    }
    if (!loaded.pendingBannerOffersByTokenId) {
      loaded.pendingBannerOffersByTokenId = {};
    }
    if (!Array.isArray(loaded.unassignedBanners)) loaded.unassignedBanners = [];
    delete (loaded as { bankedBanners?: unknown }).bankedBanners;
    if (!loaded.eventBannerRouting) loaded.eventBannerRouting = 'ask';
    if (typeof loaded.nextBannerEventWave !== 'number') loaded.nextBannerEventWave = 3;
    if (!Array.isArray(loaded.codex)) loaded.codex = [];
    if (!Array.isArray(loaded.economy.powerBuildings)) loaded.economy.powerBuildings = [];
    loaded.powerPlacement = null;
    if (typeof loaded.tick !== 'number') loaded.tick = 0;
    if (typeof loaded.tickAccumulatorSec !== 'number') loaded.tickAccumulatorSec = 0;
    for (const g of loaded.towerGroups) {
      if (!Array.isArray(g.priorityList)) g.priorityList = [];
      if (!g.autoPickFallback) g.autoPickFallback = 'ask';
    }
    this.state = loaded;
    this.rng = SeededRng.fromState(loaded.rng);
    this.rerouteAll();
    this.events.emit('toast', { message: 'Game state loaded from JSON', tone: 'success' });
    // Bot boards are not saved yet; the match rebuilds them.
    this.match?.onReset?.(this);
    this.notify();
  }

  public setGameSpeed(speed: 1 | 2 | 3): void {
    this.state.gameSpeed = speed;
    this.notify();
  }

  public togglePause(): void {
    this.state.paused = !this.state.paused;
    this.notify();
  }

  public setPlacementMode(enabled: boolean): void {
    this.state.placementMode = enabled;
    this.notify();
  }

  public selectTower(towerId: string | null): void {
    this.state.selectedTowerId = towerId;
    this.state.selectedPowerId = null;
    if (towerId) {
      this.state.selectedGroupId = null;
      this.state.placementMode = false;
    }
    this.notify();
  }

  public selectGroup(groupId: string | null): void {
    this.state.selectedGroupId = groupId;
    if (groupId) {
      this.state.selectedTowerId = null;
    }
    this.notify();
  }

  public setSelectedBuildType(type: AttackModifierId): void {
    if (!IMPLEMENTED_ATTACK_MODIFIER_IDS.includes(type)) return;
    this.state.selectedBuildType = type;
    this.state.placementMode = true;
    this.notify();
  }

  public getNextTowerCost(type?: AttackModifierId): number {
    const t = type ?? this.state.selectedBuildType;
    const count = this.state.towersPurchasedByType[t] ?? 0;
    return getTowerTypeCost(t, count);
  }

  public canPlaceTowerAt(cell: HexCoord): boolean {
    const occupied = this.blockedKeys();
    if (!isCellBuildable(cell, this.state.tiles, occupied)) return false;
    // No blocking: every leak entrance must stay reachable from the mempool.
    return keepsBoardOpen(cell, this.state.tiles, goalTile(this.state.tiles, this.state.activeWaveTileId), occupied, this.foreignKeys);
  }

  public placeTower(cell: HexCoord, buildType?: AttackModifierId): CombatTower | null {
    if (this.state.phase === 'game_over') return null;
    if (!this.canPlaceTowerAt(cell)) return null;

    const towerType = buildType ?? this.state.selectedBuildType;
    const cost = this.getNextTowerCost(towerType);
    // Towers are rigs: they cost fiat to build.
    if (this.state.economy.fiat < cost) {
      this.events.emit('sfx', { cue: 'error' });
      this.events.emit('toast', {
        message: `Need $${cost} fiat to build ${ATTACK_MODIFIERS[towerType].name}`,
        tone: 'warn',
      });
      return null;
    }

    this.state.economy.fiat = Math.round((this.state.economy.fiat - cost) * 100) / 100;
    this.state.towersPurchased += 1;
    this.state.towersPurchasedByType[towerType] =
      (this.state.towersPurchasedByType[towerType] ?? 0) + 1;
    this.state.summary.towersBuilt += 1;

    const pixel = hexToPixel(cell, HEX_SIZE);
    const matchingSmart = this.state.towerGroups.find(
      (g) => g.isSmartGroup && g.smartModifierKey === towerType,
    );
    const tower: CombatTower = {
      id: `tower-${this.state.nextEntitySeq++}`,
      q: cell.q,
      r: cell.r,
      x: pixel.x,
      y: pixel.y,
      cooldown: 0,
      auraFreezeTimer: 0,
      towerType,
      attackModifiers: { [towerType]: 1 },
      statModifiers: {},
      slots: [],
      assignedBanners: [],
      priorityList: matchingSmart ? [...matchingSmart.priorityList] : [],
      autoPickFallback: matchingSmart ? matchingSmart.autoPickFallback : 'ask',
      displayName: null,
      totalHashInvested: 0,
      totalFiatInvested: cost,
      splashDensityLevel: 0,
      groupId: matchingSmart ? matchingSmart.id : 'smart-base',
      kills: 0,
      totalDamage: 0,
      exp: 0,
      level: 1,
      expToNextLevel: getExpForNextLevel(1),
      pendingLevelUps: 0,
    };

    this.state.towers.push(tower);
    this.rerouteAll();
    this.state.selectedTowerId = tower.id;
    this.events.emit('sfx', { cue: 'place_tower' });
    this.events.emit('toast', {
      message: `Placed ${ATTACK_MODIFIERS[towerType].name} (-$${cost})`,
      tone: 'success',
    });
    this.notify();
    return tower;
  }

  /**
   * Reveals one of the 3 frontier tiles and starts the next wave immediately.
   */
  public revealFrontierTile(frontierId: string): boolean {
    if (this.autoOpenBanners && this.state.activeBanner) {
      this.events.emit('toast', { message: 'Choose your banner before the next wave', tone: 'warn' });
      return false;
    }
    if (this.state.phase !== 'between_waves') {
      this.events.emit('toast', {
        message: 'Finish the current wave before revealing another tile',
        tone: 'warn',
      });
      return false;
    }

    const candidate = this.state.frontier.find((f) => f.id === frontierId);
    if (!candidate) return false;

    const nextWave = this.state.wave + 1;
    const revealed: TileData = {
      ...candidate.previewTile,
      id: `tile-${this.state.tiles.length}`,
      index: this.state.tiles.length,
      waveNumber: nextWave,
    };

    // Tiles can grow from any open side, so the parent tile is left as it is.
    this.state.tiles.push(revealed);
    this.state.wave = nextWave;
    this.state.activeWaveTileId = revealed.id;
    this.rerouteAll();
    this.state.phase = 'wave_active';

    // Generate frontier positions matching the newly revealed tile's entrance sides
    this.state.frontier = generateFrontierCandidates(
      this.state.tiles,
      revealed,
      nextWave + 1,
      this.rng,
      this.state.economy.relics.frontierQualityBonus,
      this.state.debugTileOverrides,
      this.foreignKeys,
    );

    // Most creeps take the shortest route; the share is rolled each wave.
    this.state.waveShortestShare =
      MAZE_CONFIG.shortestShareMin + this.rng.next() * (MAZE_CONFIG.shortestShareMax - MAZE_CONFIG.shortestShareMin);

    // Queue spawns from all entrances on the newly revealed tile
    this.state.spawnQueue = TUNING.testWave
      ? buildTestWaveQueue(revealed.entrances.length)
      : buildWaveSpawnQueue(nextWave, revealed, this.rng, getWaveCountMult(nextWave));
    this.state.respawnQueue = [];
    this.state.waveOriginals = this.state.spawnQueue.length;
    this.state.waveSignatures = 0;
    this.state.waveLeaks = 0;
    this.state.waveHashSum = 0;
    this.state.waveHashSamples = 0;
    this.state.economy.demolishedPollution = 0;
    for (const b of this.state.economy.powerBuildings ?? []) b.ranThisWave = b.kind === 'plant' && !b.off;

    this.events.emit('waveStarted', { wave: nextWave, tileId: revealed.id });
    this.match?.onWaveStarted?.(this);
    this.events.emit('focusTile', revealed.center);
    this.events.emit('toast', {
      message: `Wave ${nextWave} started — ${revealed.entrances.length} entrance(s)`,
      tone: 'info',
    });
    this.notify();
    return true;
  }

  /**
   * Main fixed-step simulation tick called from Phaser MapScene.update(time, delta).
   */
  /**
   * Advances simulation from a variable frame delta by accumulating time and
   * executing exact fixed-timestep ticks (`SIMULATION_CONFIG.fixedTickSec`).
   */
  public step(rawFrameDeltaSec: number): number {
    if (this.state.paused || this.state.phase !== 'wave_active') return 0;
    const clampedFrame = Math.min(
      SIMULATION_CONFIG.maxFrameDeltaSec,
      Math.max(0, rawFrameDeltaSec),
    );
    this.state.tickAccumulatorSec += clampedFrame * this.state.gameSpeed;

    let ticksRun = 0;
    const dt = SIMULATION_CONFIG.fixedTickSec;
    while (
      this.state.tickAccumulatorSec >= dt - 1e-9 &&
      ticksRun < SIMULATION_CONFIG.maxTicksPerFrame &&
      this.state.phase === 'wave_active' &&
      !this.state.paused
    ) {
      this.state.tickAccumulatorSec = Math.max(0, this.state.tickAccumulatorSec - dt);
      this.stepFixedTick(dt);
      ticksRun += 1;
    }
    if (ticksRun > 0) {
      this.refreshMarket();
      this.match?.onTicks?.(this, ticksRun);
    }
    return ticksRun;
  }

  /**
   * Runs an exact number of fixed simulation ticks (ideal for deterministic tests & replays).
   */
  public stepTick(count: number = 1): number {
    let ticksRun = 0;
    for (let i = 0; i < count; i++) {
      if (this.state.paused || this.state.phase !== 'wave_active') break;
      this.stepFixedTick(SIMULATION_CONFIG.fixedTickSec);
      ticksRun += 1;
    }
    return ticksRun;
  }

  private stepFixedTick(dt: number): void {
    this.state.tick += 1;

    // Mining runs all wave, so switching skills off at the last second gains almost nothing.
    if (this.state.tick % HASH_SAMPLE_TICKS === 0 && !this.isBoardIdle()) {
      this.state.waveHashSum = (this.state.waveHashSum ?? 0) + Math.max(0, this.getSpareHash());
      this.state.waveHashSamples = (this.state.waveHashSamples ?? 0) + 1;
    }

    // 1. Process spawn queues (this wave's originals, then leaked respawns from other pools)
    this.processSpawnQueue(this.state.spawnQueue, dt);
    this.processSpawnQueue(this.state.respawnQueue, dt);

    // 2. Tick enemies (movement, DoT, heals, teleports, clones, boss spawns)
    tickEnemies(this.state.enemies, dt, this.state.wave, {
      onVfx: (fx: VisualEffect) => this.events.emit('vfx', fx),
      onEnemyLeaked: (enemy) => this.handleEnemyLeak(enemy),
      onSpawnExtraEnemy: (spawned) => {
        this.state.enemies.push(spawned);
      },
      onDotKilled: (enemy) => this.handleEnemyDeath(enemy, null, 1),
      nextEnemyId: () => `enemy-${this.state.nextEntitySeq++}`,
    });

    // 3. Tick towers (check Regulator aura, targeting rules, fire)
    const regulators = this.state.enemies.filter(
      (e) => e.alive && ENEMY_DEFINITIONS[e.type].flags.slowsTowers && !isJammed(e),
    );

    const supports = this.computeTowerSupports();
    const combatCallbacks = {
      onVfx: (fx: VisualEffect) => this.events.emit('vfx', fx),
      onEnemyDamaged: () => {},
      onEnemyKilled: (enemy: CombatEnemy, killer: CombatTower | null, bountyMult: number) =>
        this.handleEnemyDeath(enemy, killer, bountyMult),
    };
    for (const tower of this.state.towers) {
      const regulatorSlowed = regulators.some((reg) => {
        const radHex = ENEMY_DEFINITIONS[reg.type].auraRadiusHex ?? 2;
        return distancePx(tower, reg) <= radHex * HEX_SIZE * Math.sqrt(3);
      });

      if (tower.spin && (tower.spin.remainingSec -= dt) <= 0) tower.spin = undefined;
      const stats = computeTowerStats(tower, regulatorSlowed, this.state.difficultyConfig, supports.get(tower.id));
      if (tower.auraFreezeTimer > 0) {
        tower.auraFreezeTimer = Math.max(0, tower.auraFreezeTimer - dt);
      }

      // Pool creep auras pulse on their own timer, alongside normal attacks.
      if (tower.poolTypes) {
        tower.poolAuraTimer = (tower.poolAuraTimer ?? 0) - dt;
        if (tower.poolAuraTimer <= 0) {
          const hit = resolvePoolAura(tower, stats, this.state.enemies, this.rng, combatCallbacks, this.state.difficultyConfig);
          tower.poolAuraTimer = hit ? POOL_AURA_CONFIG.pulseSec : 0.1;
        }
      }

      tower.cooldown -= dt;
      if (tower.cooldown > 0) continue;

      const rule = this.getEffectiveRuleForTower(tower);
      const isAura = (tower.attackModifiers.aura ?? 0) > 0;
      const target = isAura
        ? this.state.enemies.find(
            (e) => e.alive && distancePx(tower, e) <= stats.rangePx,
          ) ?? null
        : selectTarget(tower, stats.rangePx, this.state.enemies, rule.targetingPriority);

      if (!target) continue;

      tower.cooldown = 1 / Math.max(COMBAT_CONFIG.minAttackSpeed, stats.attackSpeed);
      this.events.emit('sfx', { cue: 'fire', towerType: this.getTowerAttackModifier(tower) ?? undefined });
      resolveTowerAttack(tower, stats, target, this.state.enemies, this.rng, {
        onVfx: (fx) => this.events.emit('vfx', fx),
        onEnemyDamaged: () => {},
        onEnemyKilled: (enemy, killer, bountyMult) =>
          this.handleEnemyDeath(enemy, killer, bountyMult),
      }, this.state.difficultyConfig);
    }

    // 4. Prune dead/leaked enemies
    this.state.enemies = this.state.enemies.filter((e) => e.alive);

    // 5. Check wave completion
    if (this.isBoardIdle() && (this.match?.canCompleteWave?.(this) ?? true)) {
      this.completeWave();
    }
  }

  /** No creeps alive and nothing left to spawn on this board. */
  public isBoardIdle(): boolean {
    return (
      this.state.spawnQueue.length === 0 &&
      this.state.respawnQueue.length === 0 &&
      this.state.enemies.length === 0
    );
  }

  /** Queues a leaked transaction from another pool to respawn from the mempool. */
  public queueRespawn(item: PendingSpawn): void {
    this.state.respawnQueue.push(item);
  }

  private processSpawnQueue(queue: PendingSpawn[], dt: number): void {
    if (queue.length === 0 || !this.state.activeWaveTileId) return;
    const activeTile = this.tileMap.get(this.state.activeWaveTileId);
    if (!activeTile) return;
    queue[0].delayRemainingSec -= dt;
    while (queue.length > 0 && queue[0].delayRemainingSec <= 0) {
      const item = queue.shift()!;
      const entrance = Math.min(item.entranceIndex, Math.max(0, activeTile.entrances.length - 1));
      const detourSeed = rollDetourSeed(this.state.waveShortestShare ?? 0.7, this.rng.next(), this.rng.int(1, 2 ** 30));
      const blocked = this.blockedKeys();
      const path = hexRouteToPixels(creepHexRoute(item.type, this.state.tiles, activeTile, entrance, blocked, detourSeed, undefined, this.foreignKeys));
      const enemy = createEnemyInstance(
        `enemy-${this.state.nextEntitySeq++}`,
        item.type,
        this.state.wave,
        path,
        item.hpMultiplier * getDifficultyHpMultiplier(this.state.difficultyConfig),
        false,
      );
      enemy.goalIdx = entrance;
      enemy.detourSeed = detourSeed;
      if (item.visitedPools) enemy.visitedPools = [...item.visitedPools];
      if (item.fromPool !== undefined) enemy.fromPool = item.fromPool;
      this.state.enemies.push(enemy);
    }
  }

  private handleEnemyLeak(enemy: CombatEnemy): void {
    const def = ENEMY_DEFINITIONS[enemy.type];
    this.events.emit('sfx', { cue: 'leak' });
    // Leaks don't damage the Genesis Block. An unsigned transaction that leaks goes
    // back to the mempool and respawns on another pool's board (see Match.onLeak).
    if (!enemy.isClone) {
      this.state.waveLeaks += 1;
      this.match?.onLeak?.(this, enemy);
    }

    // Leech steals coin on leak
    if (def.flags.stealsCoin && def.coinStealAmount && !isJammed(enemy)) {
      const stolen = Math.min(this.state.economy.coin, def.coinStealAmount);
      this.state.economy.coin = Number(
        Math.max(0, this.state.economy.coin - stolen).toFixed(3),
      );
      if (stolen > 0) {
        this.events.emit('toast', {
          message: `Leech stole ${stolen.toFixed(2)} Coin!`,
          tone: 'danger',
        });
      }
    }

    this.notify();
  }

  private handleEnemyDeath(
    enemy: CombatEnemy,
    _killer: CombatTower | null,
    bountyMult: number,
  ): void {
    const def = ENEMY_DEFINITIONS[enemy.type];
    // Boss gets its own death sound; tough creeps (3x HP or more) get a heavier stamp.
    const deathCue = def.flags.boss ? 'boss_death' : def.hpMultiplier >= 3 ? 'sign_heavy' : 'sign';
    this.events.emit('sfx', { cue: deathCue });
    const activeTile = this.state.activeWaveTileId
      ? this.tileMap.get(this.state.activeWaveTileId)
      : null;
    const tileMult = activeTile?.rewardMultiplier ?? 1;
    // Kill bounties are transaction fees paid by outside holders, never newly minted.
    // A fee takes at most a small share of the outside float, so the float shrinks
    // geometrically but can never reach zero, and fees never stop.
    const fee = enemy.bounty * bountyMult * tileMult;
    const coinReward = Number(Math.min(fee, this.getOutsideFloat() * CHAIN_CONFIG.maxFeeShareOfFloat).toFixed(5));

    this.state.economy.coin = Number((this.state.economy.coin + coinReward).toFixed(5));
    this.state.summary.enemiesKilled += 1;
    // First kill of an original transaction = a signature for the player's pool.
    if (!enemy.isClone) this.state.waveSignatures += 1;
    this.state.summary.totalCoinEarned = Number(
      (this.state.summary.totalCoinEarned + coinReward).toFixed(3),
    );

    // Split EXP equally among all towers whose range covers the dying enemy's position
    const inRangeTowers = this.state.towers.filter((tower) => {
      const tStats = computeTowerStats(tower, false, this.state.difficultyConfig);
      return distancePx(tower, enemy) <= tStats.rangePx;
    });
    if (inRangeTowers.length > 0) {
      const splitExp = enemy.expReward / inRangeTowers.length;
      for (const tower of inRangeTowers) {
        this.grantTowerExp(tower, splitExp);
      }
    }

    // Contagion: its burns jump to nearby creeps and stack
    spreadBurns(enemy, this.state.enemies);

    // Hard Fork: splits into two 50% HP copies on death
    if (def.flags.splits && !enemy.isClone && !isJammed(enemy)) {
      for (let i = 0; i < 2; i++) {
        const copy = createEnemyInstance(
          `enemy-${this.state.nextEntitySeq++}`,
          'hard_fork',
          this.state.wave,
          enemy.path,
          0.5 * getDifficultyHpMultiplier(this.state.difficultyConfig),
          true,
        );
        copy.x = enemy.x + (i === 0 ? -6 : 6);
        copy.y = enemy.y + (i === 0 ? -4 : 4);
        copy.hp = enemy.maxHp * 0.5;
        copy.maxHp = enemy.maxHp * 0.5;
        copy.waypointIdx = enemy.waypointIdx;
        copy.distanceTraveled = enemy.distanceTraveled;
        this.state.enemies.push(copy);
      }
    }
  }

  /** Hash a tower mines per wave: its rated damage per second (full uptime, no banners). */
  /** Hash a tower mines per wave: set by its rig tier only, not by damage. */
  public getTowerHashRate(tower: CombatTower): number {
    // A browned-out tower mines only the share of its draw that is met, and Hash Production doesn't apply.
    const share = tower.powerShare ?? 1;
    return Math.round(getTowerHashOutput(tower.tier ?? 1) * share * getTowerHashProduction(getWorkingSlots(tower)) * (1 + this.getTowerOverclock(tower)) * 10) / 10;
  }

  /** Fiat to upgrade this tower to the next rig tier, or null at max tier. */
  public getTierUpgradeCost(tower: CombatTower): number | null {
    return getTierUpgradeCost(tower.towerType, tower.tier);
  }

  /** Upgrades a tower one rig tier: costs fiat, adds energy draw, grants a banner pick. */
  public upgradeTowerTier(towerId: string): boolean {
    const tower = this.state.towers.find((t) => t.id === towerId);
    if (!tower) return false;
    const cost = this.getTierUpgradeCost(tower);
    if (cost === null) return false;
    const econ = this.state.economy;
    if (econ.fiat < cost) {
      this.events.emit('sfx', { cue: 'error' });
      this.events.emit('toast', { message: `Need $${cost} fiat to upgrade`, tone: 'warn' });
      return false;
    }
    econ.fiat = Math.round((econ.fiat - cost) * 100) / 100;
    tower.totalFiatInvested = (tower.totalFiatInvested ?? 0) + cost;
    tower.tier = (tower.tier ?? 1) + 1;
    const rarity = (TOWER_TIER_CONFIG.bannerRarity[tower.tier] || 'common') as BannerRarity;
    const token: BannerToken = {
      id: `tok-${this.state.nextEntitySeq++}`,
      rarity,
      source: 'tier_up',
      assignedTowerId: tower.id,
      allowedTowerTypes: null,
      label: `${getTierName(tower.tier)} upgrade banner`,
      waveEarned: this.state.wave,
    };
    tower.assignedBanners.push(token);
    tower.pendingLevelUps = tower.assignedBanners.length;
    this.tryAutoPickBanner(tower, token);
    this.openNextPendingBanner();
    this.events.emit('sfx', { cue: 'upgrade' });
    this.events.emit('toast', { message: `${this.getTowerDisplayName(tower)} upgraded to ${getTierName(tower.tier)} (-$${cost}) and earned a ${rarity} banner`, tone: 'success' });
    this.notify();
    return true;
  }

  /** Energy a tower draws each wave: set by its rig tier only. */
  public getTowerEnergyUse(tower: CombatTower): number {
    return getTowerEnergyDraw(tower.tier ?? 1);
  }

  /** Skill hash this tower draws from the player's shared pool each wave (Hash Efficiency divides it). */
  public getTowerSkillHashDraw(tower: CombatTower): number {
    // Skills don't work in a brownout, so they cost no hash.
    if (isBrownedOut(tower)) return 0;
    return getTowerSkillHashDraw(tower.slots);
  }

  /** Works out each tower's power share from its own tile's plants and batteries. */
  public updatePowerShares(): void {
    const base = this.state.tiles.find((t) => t.isBase)?.id ?? null;
    const needs = [];
    for (const t of this.state.towers) {
      const tile = findTileAt({ q: t.q, r: t.r }, this.state.tiles);
      needs.push({ id: t.id, q: t.q, r: t.r, tileId: tile?.id ?? '', draw: this.getTowerEnergyUse(t) });
    }
    const shares = computeTowerPowerShares(this.state.economy, needs, base);
    let newBrownout = false;
    for (const t of this.state.towers) {
      const next = shares.get(t.id) ?? 1;
      if (next < 1 && (t.powerShare ?? 1) >= 1) newBrownout = true;
      t.powerShare = next;
    }
    if (newBrownout) this.events.emit('sfx', { cue: 'brownout' });
  }

  /** Energy that reaches the towers, tile by tile, and how many towers get less than they need. */
  public getPowerDelivery(): { delivered: number; shortTowers: number } {
    let delivered = 0;
    let shortTowers = 0;
    for (const t of this.state.towers) {
      delivered += this.getTowerEnergyUse(t) * (t.powerShare ?? 1);
      if (isBrownedOut(t)) shortTowers += 1;
    }
    return { delivered: Math.round(delivered * 10) / 10, shortTowers };
  }

  /** Energy draw and hash of all towers for the next wave. */
  public getRigLoad(): RigLoad {
    let draw = 0;
    let hash = 0;
    let skillHash = 0;
    for (const t of this.state.towers) {
      draw += this.getTowerEnergyUse(t);
      hash += this.getTowerHashRate(t);
      skillHash += this.getTowerSkillHashDraw(t);
    }
    return { draw: Math.round(draw * 10) / 10, delivered: this.getPowerDelivery().delivered, hash: Math.round(hash), skillHash: Math.round(skillHash * 10) / 10 };
  }

  /**
   * Keeps active skills within the hash the player mines each wave.
   * 1. Always-off skills stay off.
   * 2. If active skills cost more than is mined, they turn off in reverse order of turning on
   *    (auto skills first, newest first; always-on skills last).
   * 3. Waiting skills turn on when spare hash covers them: always-on first, then auto, oldest pick
   *    first. A waiting always-on skill may turn off auto skills (newest first) to make room.
   */
  public activateSkillsWithSpareHash(): void {
    type Entry = { tower: CombatTower; slot: TowerSlotEntry; cost: number };
    const active: Entry[] = [];
    const waiting: Entry[] = [];
    for (const t of this.state.towers) {
      if (isBrownedOut(t)) continue; // skills there don't work and cost nothing; their settings are kept
      const eff = getTowerHashEfficiency(t.slots);
      for (const s of t.slots ?? []) {
        if (s.kind !== 'skill') continue;
        if (s.mode === 'always_off') { s.inactive = true; s.activeSeq = undefined; continue; }
        const e = { tower: t, slot: s, cost: getSkillHashCost(s.boostTotal, eff) };
        (s.inactive ? waiting : active).push(e);
      }
    }
    const pri = (e: Entry) => (e.slot.mode === 'always_on' ? 0 : 1);
    active.sort((a, b) => pri(a) - pri(b) || (a.slot.activeSeq ?? 0) - (b.slot.activeSeq ?? 0));
    waiting.sort((a, b) => pri(a) - pri(b) || (a.slot.lastPick ?? 0) - (b.slot.lastPick ?? 0));
    const income = this.getRigLoad().hash;
    let used = active.reduce((n, e) => n + e.cost, 0);
    const turnOff = (e: Entry) => { e.slot.inactive = true; e.slot.activeSeq = undefined; used -= e.cost; };
    while (used > income + 1e-6 && active.length > 0) turnOff(active.pop()!);
    for (const e of waiting) {
      if (e.slot.mode === 'always_on' && e.cost > income - used + 1e-6) {
        const freeable = active.filter((a) => a.slot.mode !== 'always_on').reduce((n, a) => n + a.cost, 0);
        if (e.cost <= income - used + freeable + 1e-6) {
          while (e.cost > income - used + 1e-6) {
            const idx = active.map((a) => a.slot.mode !== 'always_on').lastIndexOf(true);
            turnOff(active.splice(idx, 1)[0]);
          }
        }
      }
      if (e.cost <= income - used + 1e-6) {
        e.slot.inactive = false;
        e.slot.activeSeq = this.state.nextEntitySeq++;
        used += e.cost;
        active.push(e);
      }
    }
  }

  /** Sets a skill to auto, always on, or always off. */
  public setSkillMode(towerId: string, slotIndex: number, mode: 'auto' | 'always_on' | 'always_off'): void {
    const tower = this.state.towers.find((t) => t.id === towerId);
    const slot = tower?.slots[slotIndex];
    if (!slot || slot.kind !== 'skill') return;
    slot.mode = mode;
    if (mode !== 'always_off' && slot.inactive) slot.activeSeq = undefined;
    this.notify();
  }

  /** Spare hash per wave: hash all towers mine minus hash used by active skills. */
  public getSpareHash(): number {
    const load = this.getRigLoad();
    return Math.round((load.hash - (load.skillHash ?? 0)) * 10) / 10;
  }

  /** What a skill costs: hash, and about how much coin that hash would mine (from last wave's rate). */
  public getSkillCostText(tower: CombatTower, slotIndex: number): string {
    const slot = tower.slots[slotIndex];
    if (!slot || slot.kind !== 'skill') return '';
    const hash = getSkillHashCost(slot.boostTotal, getTowerHashEfficiency(tower.slots));
    const rate = this.state.economy.coinPerHash ?? 0;
    return `Uses ${Math.round(hash)} hash${rate > 0 ? ` = about ${(hash * rate).toFixed(2)} coin a wave` : ''}`;
  }

  /** Leftover hash averaged over the wave so far. This is what mines coin. */
  public getWaveMiningHash(): number {
    const n = this.state.waveHashSamples ?? 0;
    return n > 0 ? (this.state.waveHashSum ?? 0) / n : Math.max(0, this.getSpareHash());
  }

  private completeWave(): void {
    this.finishWave();
    // Plants that finished warming up run from the next wave.
    for (const b of this.state.economy.powerBuildings ?? []) {
      if (b.onFromWave !== undefined && this.state.wave + 1 >= b.onFromWave) this.startPlant(b);
    }
  }

  private finishWave(): void {
    this.state.phase = 'between_waves';
    this.state.summary.wavesCleared += 1;
    for (const t of this.state.towers) for (const s of t.slots) s.wavesHeld = (s.wavesHeld ?? 0) + 1;

    const activeTile = this.state.activeWaveTileId
      ? this.tileMap.get(this.state.activeWaveTileId)
      : null;
    if (this.match) {
      // Match mode: run energy/bills/price now; blocks settle for all boards together.
      this.state.lastSettlement = settleWaveEconomy(
        this.state.economy,
        this.state.wave,
        activeTile?.rewardMultiplier ?? 1,
        undefined,
        true,
        this.getRigLoad(),
      );
      this.match.onWaveComplete(this);
      if ((this.state.phase as GameState["phase"]) === "game_over") {
        this.notify();
        return;
      }
      if (this.state.wave >= this.state.nextBannerEventWave) {
        this.triggerWaveBannerEvent();
      }
      this.openNextPendingBanner();
      this.notify();
      return;
    }

    const settlement = settleWaveEconomy(
      this.state.economy,
      this.state.wave,
      activeTile?.rewardMultiplier ?? 1,
      {
        state: this.state.consensus,
        input: {
          playerSignatures: this.state.waveSignatures,
          playerLeaks: this.state.waveLeaks,
          waveSize: Math.max(
            this.state.waveOriginals,
            this.state.waveSignatures + this.state.waveLeaks,
          ),
        },
        rng: this.rng,
      },
      false,
      this.getRigLoad(),
    );
    // Solo board: the market closes the round on this board alone.
    {
      const econ = this.state.economy;
      econ.market.supply = getCirculatingCoin(getHeightAtWave(this.state.wave + 1));
      econ.coinPrice = refreshReserves(econ.market, this.getOutsideFloat(), econ.coinPrice);
      const tx = this.state.waveSignatures + this.state.waveLeaks;
      econ.market.pollutionHistory = [...(econ.market.pollutionHistory ?? []), getWavePollution(econ)].slice(-20);
      econ.coinPrice = advanceMarketRound(econ.market, econ.coinPrice, this.state.wave + 1, {
        signedShare: tx > 0 ? this.state.waveSignatures / tx : 0,
        leakShare: tx > 0 ? this.state.waveLeaks / tx : 0,
      }, this.rng);
      settlement.priceAfter = econ.coinPrice;
    }
    this.syncRng();
    this.state.waveSignatures = 0;
    this.state.waveLeaks = 0;
    this.state.waveOriginals = 0;
    this.state.lastSettlement = settlement;

    // End trigger: a pool that holds 51% of rolling signatures long enough wins (see majorityHoldWaves).
    const majority = settlement.consensus?.majorityPoolId ?? null;
    if (majority !== null) {
      const pool = this.state.consensus.pools[majority];
      this.state.endReason = pool.isPlayer
        ? `You held 51% of the network for ${CONSENSUS_CONFIG.majorityHoldWaves} waves. Your pool launched a 51% attack.`
        : `${pool.name} held 51% of the network for ${CONSENSUS_CONFIG.majorityHoldWaves} waves and launched a 51% attack.`;
      this.state.phase = 'game_over';
      this.events.emit('gameOver', { wave: this.state.wave });
      this.notify();
      return;
    }
    this.state.summary.blocksFoundTotal += settlement.blocks.blocksFound;
    this.state.summary.totalCoinEarned = Number(
      (this.state.summary.totalCoinEarned + settlement.blocks.coinEarned).toFixed(3),
    );

    this.events.emit('waveCompleted', {
      wave: this.state.wave,
      blocksFound: settlement.blocks.blocksFound,
      blocksPool: settlement.blocks.blocksPool,
    });

    const intelMsg = settlement.blocks.exceededMajority
      ? ' >50% blocks mined — Frontier intel unlocked!'
      : '';
    this.events.emit('toast', {
      message: `Wave ${this.state.wave} cleared! Signed ${settlement.blocks.blocksFound}/${settlement.blocks.blocksPool} blocks (${(settlement.blocks.share * 100).toFixed(1)}% share), ${settlement.consensus?.playerConfirmations ?? 0} confirmations.${intelMsg}`,
      tone: 'success',
    });

    // Trigger Banner Event every 3–4 waves (configured by difficulty)
    if (this.state.wave >= this.state.nextBannerEventWave) {
      this.triggerWaveBannerEvent();
    }
    this.openNextPendingBanner();

    this.notify();
  }

  /** Credits this board with its share of a settled round (match mode). */
  public applyRoundResult(
    r: { signatures: number; confirmations: number; signatureCoin: number; confirmationCoin: number; hashCoin?: number },
    share: number,
    totalSignatures: number,
  ): void {
    const activeTile = this.state.activeWaveTileId
      ? this.tileMap.get(this.state.activeWaveTileId)
      : null;
    const mult = activeTile?.rewardMultiplier ?? 1;
    const mined = r.hashCoin ?? 0;
    const coin = Number(((r.signatureCoin + r.confirmationCoin) * mult + mined).toFixed(3));
    const econ = this.state.economy;
    econ.lastWaveHashCoin = mined;
    const mining = this.getWaveMiningHash();
    if (mined > 0 && mining > 0) econ.coinPerHash = mined / mining;
    econ.lastWaveKillCoin = Number((coin - mined).toFixed(3));
    econ.coin = Number((econ.coin + coin).toFixed(3));
    econ.lastWaveBlocksFound = r.signatures;
    econ.lastWaveBlocksPool = totalSignatures;
    econ.lastWaveBlockShare = share;
    econ.frontierIntelUnlocked = share > ECONOMY_CONFIG.frontierRevealThreshold;
    this.state.summary.blocksFoundTotal += r.signatures;
    this.state.summary.totalCoinEarned = Number((this.state.summary.totalCoinEarned + coin).toFixed(3));
    if (this.state.lastSettlement) {
      this.state.lastSettlement.blocks = {
        share,
        blocksFound: r.signatures,
        rivalBlocks: Math.max(0, totalSignatures - r.signatures),
        blocksPool: totalSignatures,
        coinEarned: coin,
        exceededMajority: econ.frontierIntelUnlocked,
      };
    }
    this.events.emit('waveCompleted', {
      wave: this.state.wave,
      blocksFound: r.signatures,
      blocksPool: totalSignatures,
    });
    this.events.emit('toast', {
      message: `Round ${this.state.wave} settled. Signed ${r.signatures}/${totalSignatures} (${(share * 100).toFixed(1)}% share), ${r.confirmations} confirmations. Kills +${(coin - mined).toFixed(2)} Coin, mining +${mined.toFixed(2)} Coin.`,
      tone: 'success',
    });
  }

  public endGame(reason: string): void {
    this.state.endReason = reason;
    this.state.phase = 'game_over';
    this.events.emit('gameOver', { wave: this.state.wave });
    this.notify();
  }

  // ==================== BANNERS & 3-SLOT PROGRESSION ====================

  public getTowerAttackModifier(tower: CombatTower): AttackModifierId | null {
    if (tower.towerType) return tower.towerType;
    for (const [id, lvl] of Object.entries(tower.attackModifiers)) {
      if ((lvl ?? 0) > 0) {
        return id as AttackModifierId;
      }
    }
    return null;
  }

  public getTowerDisplayName(tower: CombatTower): string {
    if (tower.displayName && tower.displayName.trim()) {
      return tower.displayName.trim();
    }
    if (tower.poolTypes && tower.poolTypes.length >= 2) return getPoolName(tower.poolTypes);
    const combo = resolveCombinationInfo(tower.towerType, tower.slots);
    if (combo) return combo.name;
    return ATTACK_MODIFIERS[tower.towerType]?.name ?? 'Hash Turret';
  }

  // ---------- Merging rigs into pools ----------

  public getMergeCost(): number {
    return Math.round(MERGE_CONFIG.poolHashCost);
  }

  /** Why two towers can't merge right now, or null if they can. */
  public getMergeBlocker(a: CombatTower, b: CombatTower, ignoreHash = false): string | null {
    if (a.id === b.id) return 'Same tower';
    return 'Merging is retired: upgrade rig tiers instead';
    if ((a.tier ?? 1) !== 1 || (b.tier ?? 1) !== 1) return 'Only rigs can merge (pools are the top tier for now)';
    if (a.level < MERGE_CONFIG.minLevel || b.level < MERGE_CONFIG.minLevel) {
      return `Both rigs need level ${MERGE_CONFIG.minLevel}`;
    }
    const d = hexDistance({ q: a.q, r: a.r }, { q: b.q, r: b.r });
    const diff = this.state.difficultyConfig;
    const reach = Math.min(computeTowerStats(a, false, diff).rangeHex, computeTowerStats(b, false, diff).rangeHex);
    if (d > reach + 1e-6) return 'Rigs must be in range of each other';
    if (!ignoreHash && this.state.economy.hash < this.getMergeCost()) return `Need ${this.getMergeCost()} hash`;
    return null;
  }

  /** Rigs near this tower that could merge with it, with the reason if blocked. */
  public getMergeCandidates(towerId: string): { tower: CombatTower; poolName: string; blocker: string | null }[] {
    const a = this.state.towers.find((t) => t.id === towerId);
    if (!a || this.getMergeBlocker(a, a) !== 'Same tower') return [];
    if ((a.tier ?? 1) !== 1) return [];
    return this.state.towers
      .filter((b) => b.id !== a.id && (b.tier ?? 1) === 1 && hexDistance({ q: a.q, r: a.r }, { q: b.q, r: b.r }) <= 3)
      .map((b) => ({ tower: b, poolName: getPoolName([a.towerType, b.towerType]), blocker: this.getMergeBlocker(a, b) }))
      .sort((x, y) => Number(!!x.blocker) - Number(!!y.blocker));
  }

  /**
   * Banners that survive a merge: the most picked across both towers
   * (ties: most recently picked), reset to level 1.
   */
  public previewMergeSlots(a: CombatTower, b: CombatTower, tier = 2): TowerSlotEntry[] {
    const byId = new Map<string, TowerSlotEntry>();
    for (const s of [...a.slots, ...b.slots]) {
      const prev = byId.get(s.entryId);
      if (prev) {
        prev.picks = (prev.picks ?? 1) + (s.picks ?? 1);
        prev.lastPick = Math.max(prev.lastPick ?? 0, s.lastPick ?? 0);
      } else {
        byId.set(s.entryId, { ...s, picks: s.picks ?? 1, lastPick: s.lastPick ?? 0 });
      }
    }
    return [...byId.values()]
      .sort((x, y) => (y.picks ?? 1) - (x.picks ?? 1) || (y.lastPick ?? 0) - (x.lastPick ?? 0))
      .slice(0, getSlotsForTier(tier))
      .map((s) => ({
        entryId: s.entryId,
        kind: s.kind,
        boostTotal: getEntryRarityBoost(s.entryId, s.kind, 'common'),
        picks: 1,
        lastPick: s.lastPick,
      }));
  }

  /** Merges `otherId` into `targetId`. The pool stays on the target's cell. */
  public mergeTowers(targetId: string, otherId: string): CombatTower | null {
    const a = this.state.towers.find((t) => t.id === targetId);
    const b = this.state.towers.find((t) => t.id === otherId);
    if (!a || !b) return null;
    const blocker = this.getMergeBlocker(a, b);
    if (blocker) {
      this.events.emit('toast', { message: blocker, tone: 'warn' });
      return null;
    }
    const cost = this.getMergeCost();
    this.state.economy.hash -= cost;
    const kept = this.previewMergeSlots(a, b, 2);
    for (const t of [a, b]) {
      for (const tok of t.assignedBanners) this.clearOffers(tok.id);
      if (this.state.activeBanner?.targetTowerId === t.id) this.state.activeBanner = null;
    }
    a.tier = 2;
    a.poolTypes = [a.towerType, b.towerType];
    a.attackModifiers = { [a.towerType]: 1, [b.towerType]: 1 };
    a.slots = kept;
    a.assignedBanners = [...a.assignedBanners, ...b.assignedBanners];
    a.pendingLevelUps = a.assignedBanners.length;
    a.totalHashInvested += b.totalHashInvested + cost;
    a.totalFiatInvested = (a.totalFiatInvested ?? 0) + (b.totalFiatInvested ?? 0);
    a.kills += b.kills;
    a.totalDamage += b.totalDamage;
    a.level = 1;
    a.exp = 0;
    a.expToNextLevel = getExpForNextLevel(1);
    a.displayName = null;
    a.poolAuraTimer = 0;
    a.nonceTargetId = null;
    a.nonceStacks = 0;
    a.priorityList = a.priorityList.filter((id) => kept.some((k) => k.entryId === id));
    this.state.towers = this.state.towers.filter((t) => t.id !== b.id);
    this.rerouteAll();
    this.state.selectedTowerId = a.id;
    this.events.emit('toast', { message: `Merged into ${getPoolName(a.poolTypes)} (-${cost} hash)`, tone: 'success' });
    this.notify();
    return a;
  }

  /** Support aura bonuses (Pure and Beacon pools) for every tower this tick. */
  private computeTowerSupports(): Map<string, TowerSupport> {
    const out = new Map<string, TowerSupport>();
    const diff = this.state.difficultyConfig;
    for (const pool of this.state.towers) {
      const aura = getPoolAura(pool.poolTypes);
      if (aura !== 'pure' && aura !== 'beacon') continue;
      const range = computeTowerStats(pool, false, diff).rangePx;
      const type = pool.poolTypes![0];
      for (const t of this.state.towers) {
        if (t.id === pool.id || distancePx(pool, t) > range) continue;
        if (aura === 'pure' && !(t.towerType === type || t.poolTypes?.includes(type))) continue;
        const cur = out.get(t.id) ?? { damageBonus: 0, speedBonus: 0, rangeBonus: 0 };
        if (aura === 'pure') {
          cur.damageBonus = Math.max(cur.damageBonus, POOL_AURA_CONFIG.pureDamageBonus);
          cur.speedBonus = Math.max(cur.speedBonus, POOL_AURA_CONFIG.pureSpeedBonus);
        } else {
          cur.rangeBonus = Math.max(cur.rangeBonus, POOL_AURA_CONFIG.beaconRangeBonus);
        }
        out.set(t.id, cur);
      }
    }
    for (const t of getTileOverclocks(this.state.economy.powerBuildings, this.overclockWave()).size > 0 ? this.state.towers : []) {
      const boost = this.getTowerOverclock(t);
      if (boost <= 0) continue;
      const cur = out.get(t.id) ?? { damageBonus: 0, speedBonus: 0, rangeBonus: 0 };
      out.set(t.id, { ...cur, speedBonus: cur.speedBonus + boost });
    }
    return out;
  }

  /** Effective stats including support auras (for the UI). */
  public getTowerStats(tower: CombatTower) {
    return computeTowerStats(tower, false, this.state.difficultyConfig, this.computeTowerSupports().get(tower.id));
  }

  public renameTower(towerId: string, name: string): void {
    const tower = this.state.towers.find((t) => t.id === towerId);
    if (!tower) return;
    tower.displayName = name.trim() || null;
    this.notify();
  }

  public sellTower(towerId: string): number {
    const idx = this.state.towers.findIndex((t) => t.id === towerId);
    if (idx < 0) return 0;
    const tower = this.state.towers[idx];
    // Selling a rig refunds its build fiat (merge hash is not refunded).
    const refund = Math.round((tower.totalFiatInvested ?? 0) * COMBAT_CONFIG.towerSellRefundRatio * 100) / 100;
    this.state.economy.fiat = Math.round((this.state.economy.fiat + refund) * 100) / 100;

    // Remove any cached offers for banners assigned to this tower
    for (const b of tower.assignedBanners) {
      this.clearOffers(b.id);
    }
    if (this.state.activeBanner?.targetTowerId === tower.id) {
      this.state.activeBanner = null;
    }
    if (this.state.selectedTowerId === tower.id) {
      this.state.selectedTowerId = null;
    }

    this.state.towers.splice(idx, 1);
    this.rerouteAll();
    this.events.emit('sfx', { cue: 'sell' });
    this.events.emit('toast', {
      message: `Sold ${this.getTowerDisplayName(tower)} (+$${refund}).`,
      tone: 'info',
    });
    this.notify();
    return refund;
  }

  public setDifficulty(preset: DifficultyPresetId): void {
    const cfg = DIFFICULTY_PRESETS[preset];
    if (!cfg) return;
    this.state.difficulty = preset;
    this.state.difficultyConfig = { ...cfg };
    this.events.emit('toast', {
      message: `Difficulty set to ${cfg.label}`,
      tone: 'info',
    });
    this.notify();
  }

  public grantTowerExp(tower: CombatTower, amount: number): void {
    if (amount <= 0) return;
    tower.exp += amount;
    let leveled = false;
    let earnedBanners = 0;

    while (tower.exp >= tower.expToNextLevel) {
      tower.exp -= tower.expToNextLevel;
      tower.level += 1;
      tower.expToNextLevel = getExpForNextLevel(tower.level);
      leveled = true;

      if (isBannerLevel(tower.level, this.state.difficultyConfig)) {
        const levelTier = Math.max(1, Math.floor(tower.level / BANNER_EVENT_CONFIG.levelTierDivisor));
        const rarity = rollBannerRarity(
          levelTier,
          this.state.wave,
          this.rng,
          this.state.difficultyConfig,
        );
        const token: BannerToken = {
          id: `tok-${this.state.nextEntitySeq++}`,
          rarity,
          source: 'level_up',
          assignedTowerId: tower.id,
          allowedTowerTypes: null,
          label: `Lv.${tower.level} Banner`,
          waveEarned: this.state.wave,
        };
        tower.assignedBanners.push(token);
        tower.pendingLevelUps = tower.assignedBanners.length;
        earnedBanners += 1;

        // Run auto-pick if configured on this tower
        this.tryAutoPickBanner(tower, token);
      }
    }

    if (leveled) {
      this.events.emit('vfx', {
        kind: 'floatingText',
        pos: { x: tower.x, y: tower.y - 18 },
        text: earnedBanners > 0 ? `LVL ${tower.level} +BANNER!` : `LVL ${tower.level}!`,
        color: '#fbbf24',
        ttl: 0.9,
        maxTtl: 0.9,
      });
      if (earnedBanners > 0) {
        this.events.emit('toast', {
          message: `${this.getTowerDisplayName(tower)} reached Lv.${tower.level} and earned a Banner!`,
          tone: 'success',
        });
      }
    }
  }

  public triggerWaveBannerEvent(): BannerToken[] {
    const diff = this.state.difficultyConfig;
    const count = Math.max(1, diff.picksPerEvent);
    const waveTier = Math.max(1, Math.floor(this.state.wave / BANNER_EVENT_CONFIG.waveTierDivisor));

    // Roughly 1/3 of banner events restrict to a specific tower type
    const restrictToType =
      this.rng.chance(BANNER_EVENT_CONFIG.towerSpecificEventChance) &&
      IMPLEMENTED_ATTACK_MODIFIER_IDS.length > 0
        ? [this.rng.pick(IMPLEMENTED_ATTACK_MODIFIER_IDS)]
        : null;

    const minted: BannerToken[] = [];
    for (let i = 0; i < count; i++) {
      const rarity = rollBannerRarity(waveTier, this.state.wave, this.rng, diff);
      const token: BannerToken = {
        id: `tok-${this.state.nextEntitySeq++}`,
        rarity,
        source: 'event',
        assignedTowerId: null,
        allowedTowerTypes: restrictToType,
        label: restrictToType
          ? `Wave ${this.state.wave} ${ATTACK_MODIFIERS[restrictToType[0]].shortLabel} Event`
          : `Wave ${this.state.wave} Event`,
        waveEarned: this.state.wave,
      };
      this.state.unassignedBanners.push(token);
      minted.push(token);
      this.routeEventBanner(token);
    }

    const gap = this.rng.int(diff.bannerEventMinWaves, diff.bannerEventMaxWaves);
    this.state.nextBannerEventWave = this.state.wave + gap;

    this.events.emit('toast', {
      message: `Banner Event! ${minted.length} ${restrictToType ? `${ATTACK_MODIFIERS[restrictToType[0]].shortLabel}-only ` : ''}banner(s) awarded.`,
      tone: 'success',
    });
    return minted;
  }

  private routeEventBanner(token: BannerToken): void {
    const routing = this.state.eventBannerRouting;
    if (routing === 'ask' || this.state.towers.length === 0) return;

    const eligible = this.getEligibleBannerTowers(token);
    if (eligible.length === 0) return;

    let chosen: CombatTower | null = null;
    if (routing === 'lowest_level') {
      chosen = [...eligible].sort((a, b) => a.level - b.level || a.slots.length - b.slots.length)[0];
    } else if (routing === 'highest_priority_match') {
      // Pick the tower whose priority list has the highest-priority match in its generated offer
      let bestScore = -1;
      for (const t of eligible) {
        if (t.priorityList.length === 0) continue;
        const preview = this.getOrCreateOfferForToken(t, token);
        for (let idx = 0; idx < t.priorityList.length; idx++) {
          const entryId = t.priorityList[idx];
          if (preview.cards.some((c) => c.entryId === entryId)) {
            const score = 10 - idx;
            if (score > bestScore) {
              bestScore = score;
              chosen = t;
            }
            break;
          }
        }
      }
      if (!chosen) return; // No priority match — leave in unassigned for player
    }

    if (!chosen) return;

    // Move token from unassigned to chosen tower
    this.state.unassignedBanners = this.state.unassignedBanners.filter((b) => b.id !== token.id);
    token.assignedTowerId = chosen.id;
    chosen.assignedBanners.push(token);
    chosen.pendingLevelUps = chosen.assignedBanners.length;
    this.tryAutoPickBanner(chosen, token);
  }

  private getOrCreateOfferForToken(tower: CombatTower, token: BannerToken): ActiveBanner {
    const key = this.offerKey(token, tower.id);
    const existing = this.state.pendingBannerOffersByTokenId[key];
    // An offer that no longer fits the tower is drawn again, so no card is ever a dead pick.
    if (existing && existing.targetTowerId === tower.id && !isOfferStale(existing, tower.slots, getSlotsForTier(tower.tier), this.state.difficultyConfig)) {
      return existing;
    }
    const offer = generateTowerBannerOffer(
      tower.id,
      tower.poolTypes ?? tower.towerType,
      tower.level,
      tower.slots,
      token,
      this.state.wave,
      this.rng,
      this.state.difficultyConfig,
      () => this.state.nextEntitySeq++,
      false,
      getSlotsForTier(tower.tier),
    );
    this.state.pendingBannerOffersByTokenId[key] = offer;
    return offer;
  }

  /**
   * Cache key for an offer. A tower's own banner has one offer; an unassigned event banner
   * keeps one offer per tower it is previewed on, so switching towers is never a free reroll.
   */
  private offerKey(token: BannerToken, towerId: string): string {
    return token.assignedTowerId ? token.id : `${token.id}@${towerId}`;
  }

  private clearOffers(tokenId: string): void {
    const offers = this.state.pendingBannerOffersByTokenId;
    delete offers[tokenId];
    for (const k of Object.keys(offers)) if (k.startsWith(`${tokenId}@`)) delete offers[k];
  }

  /** Whether a banner roll can still do something for this tower. */
  public canUseBanner(tower: CombatTower): boolean {
    return canUseBanner(tower.slots, getSlotsForTier(tower.tier), this.state.difficultyConfig);
  }

  /** Towers an unassigned event banner can go on and still help, lowest level first. */
  public getEligibleBannerTowers(token: BannerToken): CombatTower[] {
    return this.state.towers
      .filter((t) => (!token.allowedTowerTypes || token.allowedTowerTypes.includes(t.towerType)) && this.canUseBanner(t))
      .sort((a, b) => a.level - b.level || a.slots.length - b.slots.length);
  }

  /**
   * Opens the next banner that still needs a choice. Only between waves, only one at a time,
   * and only on the player's own board (autoOpenBanners). Tower banners first, then event banners.
   */
  public openNextPendingBanner(): boolean {
    if (!this.autoOpenBanners || this.state.activeBanner || this.state.phase !== 'between_waves') return false;
    for (const t of this.state.towers) {
      // A banner that can't help yet waits on its tower until a slot opens.
      if (t.assignedBanners.length === 0 || !this.canUseBanner(t)) continue;
      if (this.openBannerToken(t.assignedBanners[0].id, t.id)) return true;
    }
    for (const tok of this.state.unassignedBanners) {
      const target = this.getEligibleBannerTowers(tok)[0];
      if (!target) continue;
      if (this.openBannerToken(tok.id, target.id)) return true;
    }
    return false;
  }

  /** Moves the open event banner to the next or previous eligible tower. */
  public cycleActiveBannerTower(dir: 1 | -1): boolean {
    const b = this.state.activeBanner;
    if (!b || b.token.assignedTowerId) return false;
    const list = this.getEligibleBannerTowers(b.token);
    if (list.length < 2) return false;
    const i = list.findIndex((t) => t.id === b.targetTowerId);
    const next = list[(i + dir + list.length) % list.length];
    this.state.activeBanner = this.getOrCreateOfferForToken(next, b.token);
    this.events.emit('focusTower', { q: next.q, r: next.r });
    this.notify();
    return true;
  }

  private tryAutoPickBanner(tower: CombatTower, token: BannerToken): boolean {
    if (tower.priorityList.length === 0 && tower.autoPickFallback === 'ask') {
      return false;
    }
    const offer = this.getOrCreateOfferForToken(tower, token);
    if (offer.cards.length === 0) return false;

    // 1. Check ordered priority list
    for (const entryId of tower.priorityList) {
      const match = offer.cards.find((c) => c.entryId === entryId);
      if (match) {
        this.applyOfferCard(tower, token, match);
        return true;
      }
    }

    // 2. Fallback setting
    if (tower.autoPickFallback === 'ask') {
      return false;
    }
    if (tower.autoPickFallback === 'random') {
      const chosen = this.rng.pick(offer.cards);
      this.applyOfferCard(tower, token, chosen);
      return true;
    }
    if (tower.autoPickFallback === 'highest_total') {
      const boostCards = offer.cards.filter((c) => c.action === 'boost');
      if (boostCards.length > 0) {
        const best = [...boostCards].sort((a, b) => b.currentTotal - a.currentTotal)[0];
        this.applyOfferCard(tower, token, best);
        return true;
      }
      const chosen = this.rng.pick(offer.cards);
      this.applyOfferCard(tower, token, chosen);
      return true;
    }
    return false;
  }

  public openBannerToken(tokenId: string, targetTowerId?: string): ActiveBanner | null {
    // Look in assigned banners first, then unassigned event banners
    let token: BannerToken | undefined;
    let tower: CombatTower | undefined;

    for (const t of this.state.towers) {
      const found = t.assignedBanners.find((b) => b.id === tokenId);
      if (found) {
        token = found;
        tower = t;
        break;
      }
    }

    if (!token) {
      token = this.state.unassignedBanners.find((b) => b.id === tokenId);
      if (token) {
        const tid = targetTowerId ?? this.state.selectedTowerId;
        tower = this.state.towers.find((t) => t.id === tid);
      }
    }

    if (!token || !tower) return null;

    if (token.allowedTowerTypes && !token.allowedTowerTypes.includes(tower.towerType)) {
      this.events.emit('toast', {
        message: `This banner only applies to: ${token.allowedTowerTypes.map((id) => ATTACK_MODIFIERS[id].shortLabel).join(', ')}`,
        tone: 'warn',
      });
      return null;
    }

    const offer = this.getOrCreateOfferForToken(tower, token);
    this.state.activeBanner = offer;
    this.events.emit('bannerOpened', { rarity: token.rarity });
    this.events.emit('focusTower', { q: tower.q, r: tower.r });
    this.notify();
    return offer;
  }

  /**
   * Convenience wrapper: opens the first assigned banner on a tower (manual override always works).
   */
  public openTowerBanner(towerId: string): ActiveBanner | null {
    const tower = this.state.towers.find((t) => t.id === towerId);
    if (!tower || tower.assignedBanners.length === 0) return null;
    return this.openBannerToken(tower.assignedBanners[0].id, tower.id);
  }

  public rerollActiveBanner(): boolean {
    const banner = this.state.activeBanner;
    if (!banner || banner.cards.length === 0) return false;
    if (this.state.rerollsRemaining <= 0) {
      this.events.emit('toast', { message: 'No rerolls remaining', tone: 'warn' });
      return false;
    }
    const tower = this.state.towers.find((t) => t.id === banner.targetTowerId);
    if (!tower) return false;

    this.state.rerollsRemaining -= 1;
    const redrawn = generateTowerBannerOffer(
      tower.id,
      tower.poolTypes ?? tower.towerType,
      tower.level,
      tower.slots,
      banner.token,
      this.state.wave,
      this.rng,
      this.state.difficultyConfig,
      () => this.state.nextEntitySeq++,
      banner.isFullSlots, // Full-slot boost offers roll random rarities based on luck!
      getSlotsForTier(tower.tier),
    );
    this.state.pendingBannerOffersByTokenId[this.offerKey(banner.token, tower.id)] = redrawn;
    this.state.activeBanner = redrawn;
    this.notify();
    return true;
  }

  private applyOfferCard(tower: CombatTower, token: BannerToken, card: BannerOfferCard): void {
    const hashCheck = getPickHashCheck(card, tower.slots, this.getSpareHash());
    if (card.action === 'new_slot') {
      if (tower.slots.length < getSlotsForTier(tower.tier)) {
        tower.slots.push({
          entryId: card.entryId,
          kind: card.entryKind,
          boostTotal: card.boostDelta,
          ...(isCompoundEntry(card.entryId) ? { value: compoundStatValue(getCompoundBase(card.entryId) ?? 0, card.boostDelta, getCompoundPerUnit(card.entryId)) } : {}),
          picks: 1,
          lastPick: this.state.nextEntitySeq++,
          ...(card.entryKind === 'skill' ? (hashCheck.activates ? { activeSeq: this.state.nextEntitySeq++ } : { inactive: true }) : {}),
        });
      }
    } else {
      const slot = tower.slots[card.slotIndex];
      if (slot && slot.entryId === card.entryId) {
        if (isCompoundEntry(slot.entryId)) {
          slot.value = compoundStatValue(getCompoundValue([slot], slot.entryId), card.boostDelta, getCompoundPerUnit(slot.entryId));
        }
        slot.boostTotal = Number((slot.boostTotal + card.boostDelta).toFixed(4));
        slot.picks = (slot.picks ?? 1) + 1;
        slot.lastPick = this.state.nextEntitySeq++;
        if (slot.kind === 'skill' && slot.mode !== 'always_off') {
          const wasOff = !!slot.inactive;
          slot.inactive = !hashCheck.activates;
          if (slot.inactive) slot.activeSeq = undefined;
          else if (wasOff) slot.activeSeq = this.state.nextEntitySeq++;
        }
      }
    }

    // Consume the token from whichever queue held it
    tower.assignedBanners = tower.assignedBanners.filter((b) => b.id !== token.id);
    tower.pendingLevelUps = tower.assignedBanners.length;
    this.state.unassignedBanners = this.state.unassignedBanners.filter((b) => b.id !== token.id);
    this.clearOffers(token.id);

    if (this.state.activeBanner?.token.id === token.id) {
      this.state.activeBanner = null;
    }

    // Record combination in Codex the first time a 3-slot combination appears
    if (!tower.poolTypes && tower.slots.length === BANNER_CONFIG.maxSlots) {
      const combo = resolveCombinationInfo(tower.towerType, tower.slots);
      if (combo && !this.state.codex.some((c) => c.key === combo.key)) {
        this.state.codex.push({
          key: combo.key,
          towerType: tower.towerType,
          entryIds: tower.slots.map((s) => s.entryId),
          name: combo.name,
          blurb: combo.blurb,
          discoveredWave: this.state.wave,
        });
        this.events.emit('toast', {
          message: `Codex Discovered: ${combo.name}`,
          tone: 'success',
        });
      }
    }
  }

  public selectBannerCard(cardId: string): boolean {
    const banner = this.state.activeBanner;
    if (!banner) return false;
    const card = banner.cards.find((c) => c.id === cardId);
    if (!card) return false;
    const tower = this.state.towers.find((t) => t.id === banner.targetTowerId);
    if (!tower) return false;

    this.applyOfferCard(tower, banner.token, card);
    this.events.emit('sfx', { cue: 'banner_pick' });
    this.events.emit('toast', {
      message: `${card.action === 'new_slot' ? 'Slotted' : 'Boosted'} ${card.name} (+${card.boostDelta})`,
      tone: 'success',
    });
    this.openNextPendingBanner();
    this.notify();
    return true;
  }

  public dismissBanner(): void {
    // Preserves pendingBannerOffersByTokenId[token.id] so dismissing is never a free reroll
    this.state.activeBanner = null;
    this.notify();
  }

  public setTowerPriorityList(towerId: string, entryIds: string[]): void {
    const tower = this.state.towers.find((t) => t.id === towerId);
    if (!tower) return;
    const deduped = Array.from(new Set(entryIds)).slice(0, Math.max(BANNER_CONFIG.maxSlots, ...this.state.towers.filter((t) => t.id === towerId).map((t) => getSlotsForTier(t.tier))));
    tower.priorityList = deduped;
    this.notify();
  }

  public setTowerAutoPickFallback(towerId: string, fallback: AutoPickFallback): void {
    const tower = this.state.towers.find((t) => t.id === towerId);
    if (!tower) return;
    tower.autoPickFallback = fallback;
    this.notify();
  }

  public copyPriorityListToGroup(towerId: string, groupId: string): void {
    const tower = this.state.towers.find((t) => t.id === towerId);
    const group = this.state.towerGroups.find((g) => g.id === groupId);
    if (!tower || !group) return;

    group.priorityList = [...tower.priorityList];
    group.autoPickFallback = tower.autoPickFallback;

    for (const t of this.state.towers) {
      const matches = group.isSmartGroup
        ? t.towerType === group.smartModifierKey
        : t.groupId === group.id;
      if (matches) {
        t.priorityList = [...group.priorityList];
        t.autoPickFallback = group.autoPickFallback;
      }
    }

    this.events.emit('toast', {
      message: `Copied priority list to ${group.name}`,
      tone: 'info',
    });
    this.notify();
  }

  public setEventBannerRouting(routing: EventBannerRouting): void {
    this.state.eventBannerRouting = routing;
    this.notify();
  }

  // ==================== TOWER GROUPS & RULES ====================

  public getEffectiveRuleForTower(tower: CombatTower): TowerGroupRule {
    const direct = this.state.towerGroups.find((g) => g.id === tower.groupId);
    if (direct) return direct;
    const primary = getPrimaryModifierKey(tower);
    return (
      this.state.towerGroups.find((g) => g.isSmartGroup && g.smartModifierKey === primary) ??
      this.state.towerGroups[0]
    );
  }

  public updateGroupRule(
    groupId: string,
    patch: Partial<Pick<TowerGroupRule, 'targetingPriority' | 'name'>>,
  ): void {
    const group = this.state.towerGroups.find((g) => g.id === groupId);
    if (!group) return;
    if (patch.targetingPriority !== undefined) group.targetingPriority = patch.targetingPriority;
    if (patch.name !== undefined && patch.name.trim()) group.name = patch.name.trim();
    this.notify();
  }

  public createManualGroup(name: string, towerId?: string): TowerGroupRule {
    const group: TowerGroupRule = {
      id: `manual-${this.state.nextEntitySeq++}`,
      name: name.trim() || `Squad ${this.state.towerGroups.length + 1}`,
      isSmartGroup: false,
      targetingPriority: 'first',
      priorityList: [],
      autoPickFallback: 'ask',
    };
    this.state.towerGroups.push(group);
    if (towerId) {
      const tower = this.state.towers.find((t) => t.id === towerId);
      if (tower) tower.groupId = group.id;
    }
    this.notify();
    return group;
  }

  public assignTowerToGroup(towerId: string, groupId: string): void {
    const tower = this.state.towers.find((t) => t.id === towerId);
    const group = this.state.towerGroups.find((g) => g.id === groupId);
    if (!tower || !group) return;
    tower.groupId = group.id;
    this.notify();
  }

  // ==================== BASE & ECONOMY ACTIONS ====================

  public upgradePowerSource(targetSource: PowerSourceId): boolean {
    const currentIdx = POWER_SOURCE_ORDER.indexOf(this.state.economy.powerSource);
    const targetIdx = POWER_SOURCE_ORDER.indexOf(targetSource);
    if (targetIdx <= currentIdx) return false;
    const def = POWER_SOURCES[targetSource];
    if (this.state.economy.fiat < def.upgradeCostFiat) {
      this.events.emit('toast', {
        message: `Need $${def.upgradeCostFiat} Fiat for ${def.name}`,
        tone: 'warn',
      });
      return false;
    }
    this.state.economy.fiat = Number(
      (this.state.economy.fiat - def.upgradeCostFiat).toFixed(2),
    );
    this.state.economy.powerSource = targetSource;
    this.events.emit('toast', { message: `Upgraded to ${def.name}`, tone: 'success' });
    this.notify();
    return true;
  }

  public upgradeStorage(): boolean {
    const nextIdx = this.state.economy.storageLevel;
    if (nextIdx >= STORAGE_TIERS.length) return false;
    const nextTier = STORAGE_TIERS[nextIdx];
    if (this.state.economy.fiat < nextTier.upgradeCostFiat) {
      this.events.emit('toast', {
        message: `Need $${nextTier.upgradeCostFiat} Fiat for ${nextTier.name}`,
        tone: 'warn',
      });
      return false;
    }
    this.state.economy.fiat = Number(
      (this.state.economy.fiat - nextTier.upgradeCostFiat).toFixed(2),
    );
    this.state.economy.storageLevel = nextTier.level;
    this.events.emit('toast', { message: `Upgraded to ${nextTier.name}`, tone: 'success' });
    this.notify();
    return true;
  }

  public setEnergyUseCap(cap: number): void {
    const max = getPowerTotals(this.state.economy).maxDischarge;
    this.state.economy.energyUseCapPerWave = Math.max(0, Math.min(max, Math.round(cap)));
    this.notify();
  }

  public upgradeMiningHardware(target: MiningHardwareId): boolean {
    const currentIdx = MINING_HARDWARE_ORDER.indexOf(this.state.economy.miningHardware);
    const targetIdx = MINING_HARDWARE_ORDER.indexOf(target);
    if (targetIdx <= currentIdx) return false;
    const def = MINING_HARDWARE[target];
    if (this.state.economy.fiat < def.upgradeCostFiat) {
      this.events.emit('toast', {
        message: `Need $${def.upgradeCostFiat} Fiat for ${def.name}`,
        tone: 'warn',
      });
      return false;
    }
    this.state.economy.fiat = Number(
      (this.state.economy.fiat - def.upgradeCostFiat).toFixed(2),
    );
    this.state.economy.miningHardware = target;
    this.events.emit('toast', { message: `Upgraded to ${def.name}`, tone: 'success' });
    this.notify();
    return true;
  }

  /** Circulating coin held outside the players. Solo: everything except this board's coin. */
  public getOutsideFloat(): number {
    if (this.match?.getOutsideFloat) return this.match.getOutsideFloat();
    return Math.max(0, getCirculatingCoin(getHeightAtWave(this.getSendWave())) - this.state.economy.coin);
  }

  /** Wave whose creeps a sale right now would send (the next wave while building). */
  public getSendWave(): number {
    return this.state.phase === 'wave_active' ? this.state.wave : this.state.wave + 1;
  }

  /** What selling `amount` coin would do, without selling. */
  /** Syncs this board's view of the pool to the real outside float (fees raise the price). */
  public refreshMarket(): void {
    const econ = this.state.economy;
    econ.coinPrice = refreshReserves(econ.market, this.getOutsideFloat(), econ.coinPrice);
  }

  public previewSale(amount: number): { sold: number; fiat: number; priceDrop: number; plan: SendPlan } {
    const econ = this.state.economy;
    this.refreshMarket();
    const sold = Math.max(0, Math.min(econ.coin, amount));
    const q = quoteSale(econ.market, econ.coinPrice, sold);
    const priceDrop = q.drop;
    return {
      sold,
      fiat: q.fiat,
      priceDrop,
      plan: planSend(this.getSendWave(), sold, priceDrop, econ.sendVolatility ?? 0),
    };
  }

  public sellCoinAmount(amount: number): void {
    const econ = this.state.economy;
    this.refreshMarket();
    const res = sellCoin(econ, amount);
    if (res.sold <= 0) {
      this.events.emit('toast', { message: 'No coin available to sell', tone: 'warn' });
      return;
    }
    this.events.emit('sfx', { cue: 'sell' });
    this.state.summary.totalFiatEarned = Number(
      (this.state.summary.totalFiatEarned + res.fiatReceived).toFixed(2),
    );
    const drop = res.priceBefore > 0 ? Math.max(0, 1 - res.priceAfter / res.priceBefore) : 0;
    let sendText = '';
    if (this.match?.onSell) {
      const plan = planSend(this.getSendWave(), res.sold, drop, econ.sendVolatility ?? 0, this.rng);
      econ.sendVolatility = Number(plan.volatility.toFixed(4));
      this.match.onSell(this, plan);
      sendText = ` · sent ${plan.types.length} creeps to rivals`;
    }
    this.events.emit('toast', {
      message: `Sold ${res.sold.toFixed(2)} Coin for $${res.fiatReceived.toFixed(2)} (Price $${res.priceBefore.toFixed(2)} -> $${res.priceAfter.toFixed(2)})${sendText}`,
      tone: 'info',
    });
    this.notify();
  }

  // ==================== DEBUG HELPERS (Acceptance Criteria #7 & #8) ====================

  public debugSimulateMajorityBlocks(): void {
    const pool = Math.max(8, this.state.economy.lastWaveBlocksPool);
    const found = Math.floor(pool * 0.65) + 1;
    this.state.economy.lastWaveBlocksPool = pool;
    this.state.economy.lastWaveBlocksFound = found;
    this.state.economy.lastWaveBlockShare = found / pool;
    this.state.economy.frontierIntelUnlocked = true;
    this.events.emit('toast', {
      message: `Debug: Mined ${found}/${pool} blocks (>50%) — Frontier tile stats revealed!`,
      tone: 'success',
    });
    this.notify();
  }

  public debugGrantResources(): void {
    this.state.economy.hash += 250;
    this.state.economy.fiat += 300;
    this.state.economy.coin = Number((this.state.economy.coin + 5).toFixed(3));
    this.state.rerollsRemaining += 2;
    this.events.emit('toast', {
      message: 'Debug: +250 Hash, +$300 Fiat, +5 Coin, +2 Rerolls',
      tone: 'info',
    });
    this.notify();
  }

  public setDebugTileOverrides(patch: {
    entranceCount?: number | null;
    pathLength?: number | null;
  }): void {
    if (patch.entranceCount !== undefined) {
      this.state.debugTileOverrides.entranceCount =
        patch.entranceCount === null
          ? null
          : Math.max(1, Math.min(2, Math.round(patch.entranceCount)));
    }
    if (patch.pathLength !== undefined) {
      this.state.debugTileOverrides.pathLength =
        patch.pathLength === null
          ? null
          : Math.max(2, Math.min(8, Math.round(patch.pathLength)));
    }
    this.regenerateFrontier();
  }

  public regenerateFrontier(): void {
    const furthest = this.state.tiles[this.state.tiles.length - 1];
    if (!furthest) return;
    this.state.frontier = generateFrontierCandidates(
      this.state.tiles,
      furthest,
      this.state.wave + 1,
      this.rng,
      this.state.economy.relics.frontierQualityBonus,
      this.state.debugTileOverrides,
      this.foreignKeys,
    );
    this.notify();
  }

  public debugOpenBanner(forcedRarity?: BannerRarity): ActiveBanner | null {
    const tower =
      this.state.towers.find((t) => t.id === this.state.selectedTowerId) ??
      this.state.towers[0];
    if (!tower) {
      this.events.emit('toast', {
        message: 'Place at least one tower first to open an upgrade banner',
        tone: 'warn',
      });
      return null;
    }
    const rarity =
      forcedRarity ??
      rollBannerRarity(
        Math.max(1, Math.floor(tower.level / 3)),
        this.state.wave,
        this.rng,
        this.state.difficultyConfig,
      );
    const token: BannerToken = {
      id: `tok-${this.state.nextEntitySeq++}`,
      rarity,
      source: 'debug',
      assignedTowerId: tower.id,
      allowedTowerTypes: null,
      label: 'Debug Banner',
      waveEarned: this.state.wave,
    };
    tower.assignedBanners.push(token);
    tower.pendingLevelUps = tower.assignedBanners.length;
    return this.openBannerToken(token.id, tower.id);
  }
}
