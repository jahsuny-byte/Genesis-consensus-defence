import { EventBus, type VisualEffect } from './events';
import {
  HEX_SIZE,
  hexDistance,
  hexKey,
  hexToPixel,
  type HexCoord,
} from './hex';
import { SeededRng, type RngState } from './rng';
import { ENEMY_DEFINITIONS } from '@/data/enemies';
import {
  ATTACK_MODIFIERS,
  IMPLEMENTED_ATTACK_MODIFIER_IDS,
  STAT_MODIFIERS,
  STAT_MODIFIER_IDS,
  type AttackModifierId,
  type StatModifierId,
} from '@/data/modifiers';
import {
  BANNER_CONFIG,
  BANNER_RARITIES,
  getInflatedUpgradeCost,
  type BannerRarity,
} from '@/data/banners';
import {
  BASE_TOWER_CONFIG,
  getExpForNextLevel,
  getNextTowerCost,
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
  generateTile,
  isCellBuildable,
  type FrontierCandidate,
  type TileData,
} from '@/systems/tileGen';
import {
  distancePx,
  resolveTowerAttack,
  type CombatEnemy,
  type CombatTower,
} from '@/systems/combat';
import {
  computeTowerStats,
  createDefaultGroups,
  getPrimaryModifierKey,
  selectTarget,
  type TowerGroupRule,
} from '@/systems/targeting';
import {
  createInitialEconomyState,
  sellCoin,
  settleWaveEconomy,
  type EconomyState,
  type WaveEconomySettlement,
} from '@/systems/economy';
import {
  buildWaveSpawnQueue,
  createEnemyInstance,
  createPathForEnemyType,
  tickEnemies,
  type PendingSpawn,
} from '@/systems/spawning';

export interface BannerOfferOption {
  id: string;
  kind: 'attack' | 'stat';
  modifierId: AttackModifierId | StatModifierId;
  name: string;
  description: string;
  costHash: number;
  levelsGranted: number;
  accentHex: string;
  isUltimateUnlock: boolean;
}

export interface ActiveBanner {
  id: string;
  rarity: BannerRarity;
  targetTowerId: string;
  options: BannerOfferOption[];
}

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
  wave: number;
  baseHp: number;
  maxBaseHp: number;
  gameSpeed: 1 | 2 | 3;
  paused: boolean;

  tiles: TileData[];
  frontier: FrontierCandidate[];
  activeWaveTileId: string | null;

  towers: CombatTower[];
  towerGroups: TowerGroupRule[];
  selectedTowerId: string | null;
  selectedGroupId: string | null;
  placementMode: boolean;

  enemies: CombatEnemy[];
  spawnQueue: PendingSpawn[];
  nextEntitySeq: number;

  economy: EconomyState;
  lastSettlement: WaveEconomySettlement | null;

  // Progression & inflation tracking
  towersPurchased: number;
  upgradePurchaseCounts: Record<string, number>;
  rerollsRemaining: number;
  activeBanner: ActiveBanner | null;

  // Testing overrides for tile generation
  debugTileOverrides: {
    entranceCount: number | null;
    pathLength: number | null;
  };

  summary: RunSummary;
}

export function createInitialGameState(seed: number = 1337): GameState {
  const rng = new SeededRng(seed);
  const baseTile = createBaseTile();
  // Two revealed starting tiles in a row leading away from base along direction 0: (5,4) and (10,8)
  const tile1 = generateTile('tile-1', 1, baseTile, 0, 1, rng, 0);
  const tile2 = generateTile('tile-2', 2, tile1, 0, 1, rng, 0);
  const tiles = [baseTile, tile1, tile2];

  const frontier = generateFrontierCandidates(tiles, tile2, 1, rng, 0);

  return {
    version: 1,
    seed,
    rng: rng.getState(),
    phase: 'between_waves',
    wave: 0,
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
    placementMode: true,

    enemies: [],
    spawnQueue: [],
    nextEntitySeq: 1,

    economy: createInitialEconomyState(),
    lastSettlement: null,

    towersPurchased: 0,
    upgradePurchaseCounts: {},
    rerollsRemaining: BANNER_CONFIG.startingRerolls,
    activeBanner: null,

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
  return parsed;
}

export class GameEngine {
  public state: GameState;
  public rng: SeededRng;
  public readonly events = new EventBus();
  private tileMap = new Map<string, TileData>();

  constructor(seed: number = 1337) {
    this.state = createInitialGameState(seed);
    this.rng = SeededRng.fromState(this.state.rng);
    this.rebuildTileMap();
  }

  private rebuildTileMap(): void {
    this.tileMap.clear();
    for (const t of this.state.tiles) {
      this.tileMap.set(t.id, t);
    }
  }

  private syncRng(): void {
    this.state.rng = this.rng.getState();
  }

  private notify(): void {
    this.syncRng();
    this.events.emit('stateChanged');
  }

  public resetRun(newSeed?: number): void {
    const seed = newSeed ?? Math.floor(Math.random() * 999999) + 1;
    this.state = createInitialGameState(seed);
    this.rng = SeededRng.fromState(this.state.rng);
    this.rebuildTileMap();
    this.events.emit('toast', { message: `New run started (Seed #${seed})`, tone: 'info' });
    this.notify();
  }

  public toJSON(): string {
    this.syncRng();
    return serializeGameState(this.state);
  }

  public loadFromJSON(json: string): void {
    const loaded = deserializeGameState(json);
    for (const t of loaded.towers) {
      if (typeof t.exp !== 'number') t.exp = 0;
      if (typeof t.level !== 'number') t.level = 1;
      if (typeof t.expToNextLevel !== 'number') t.expToNextLevel = getExpForNextLevel(t.level);
      if (typeof t.pendingLevelUps !== 'number') t.pendingLevelUps = 0;
    }
    if (!loaded.debugTileOverrides) {
      loaded.debugTileOverrides = { entranceCount: null, pathLength: null };
    }
    this.state = loaded;
    this.rng = SeededRng.fromState(loaded.rng);
    this.rebuildTileMap();
    this.events.emit('toast', { message: 'Game state loaded from JSON', tone: 'success' });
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

  public getNextTowerCost(): number {
    return getNextTowerCost(this.state.towersPurchased);
  }

  public canPlaceTowerAt(cell: HexCoord): boolean {
    const occupied = new Set(this.state.towers.map((t) => hexKey({ q: t.q, r: t.r })));
    return isCellBuildable(cell, this.state.tiles, occupied);
  }

  public placeTower(cell: HexCoord): CombatTower | null {
    if (this.state.phase === 'game_over') return null;
    if (!this.canPlaceTowerAt(cell)) return null;

    const cost = this.getNextTowerCost();
    if (this.state.economy.hash < cost) {
      this.events.emit('toast', {
        message: `Need ${cost} Hash to build tower`,
        tone: 'warn',
      });
      return null;
    }

    this.state.economy.hash -= cost;
    this.state.towersPurchased += 1;
    this.state.summary.towersBuilt += 1;

    const pixel = hexToPixel(cell, HEX_SIZE);
    const tower: CombatTower = {
      id: `tower-${this.state.nextEntitySeq++}`,
      q: cell.q,
      r: cell.r,
      x: pixel.x,
      y: pixel.y,
      cooldown: 0,
      auraFreezeTimer: 0,
      attackModifiers: {},
      statModifiers: {},
      splashDensityLevel: 0,
      groupId: 'smart-base',
      kills: 0,
      totalDamage: 0,
      exp: 0,
      level: 1,
      expToNextLevel: getExpForNextLevel(1),
      pendingLevelUps: 0,
    };

    this.state.towers.push(tower);
    this.state.selectedTowerId = tower.id;
    this.events.emit('toast', {
      message: `Placed Hash Turret (-${cost} Hash)`,
      tone: 'success',
    });
    this.notify();
    return tower;
  }

  /**
   * Reveals one of the 3 frontier tiles and starts the next wave immediately.
   */
  public revealFrontierTile(frontierId: string): boolean {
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

    this.state.tiles.push(revealed);
    this.rebuildTileMap();
    this.state.wave = nextWave;
    this.state.activeWaveTileId = revealed.id;
    this.state.phase = 'wave_active';

    // Generate frontier positions matching the newly revealed tile's entrance sides
    this.state.frontier = generateFrontierCandidates(
      this.state.tiles,
      revealed,
      nextWave + 1,
      this.rng,
      this.state.economy.relics.frontierQualityBonus,
      this.state.debugTileOverrides,
    );

    // Queue spawns from all entrances on the newly revealed tile
    this.state.spawnQueue = buildWaveSpawnQueue(nextWave, revealed, this.rng);

    this.events.emit('waveStarted', { wave: nextWave, tileId: revealed.id });
    this.events.emit('focusTile', revealed.center);
    this.events.emit('toast', {
      message: `Wave ${nextWave} started — ${revealed.entrances.length} entrance(s), path len ${revealed.pathLength}`,
      tone: 'info',
    });
    this.notify();
    return true;
  }

  /**
   * Main fixed-step simulation tick called from Phaser MapScene.update(time, delta).
   */
  public step(rawDtSec: number): void {
    if (this.state.paused || this.state.phase !== 'wave_active') return;
    const dt = Math.min(0.1, rawDtSec) * this.state.gameSpeed;

    // 1. Process spawn queue
    if (this.state.spawnQueue.length > 0 && this.state.activeWaveTileId) {
      const activeTile = this.tileMap.get(this.state.activeWaveTileId);
      if (activeTile) {
        this.state.spawnQueue[0].delayRemainingSec -= dt;
        while (
          this.state.spawnQueue.length > 0 &&
          this.state.spawnQueue[0].delayRemainingSec <= 0
        ) {
          const item = this.state.spawnQueue.shift()!;
          const path = createPathForEnemyType(
            item.type,
            activeTile,
            item.entranceIndex,
            this.tileMap,
          );
          const enemy = createEnemyInstance(
            `enemy-${this.state.nextEntitySeq++}`,
            item.type,
            this.state.wave,
            path,
            item.hpMultiplier,
            false,
          );
          this.state.enemies.push(enemy);
        }
      }
    }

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

    if (this.state.baseHp <= 0) {
      this.notify();
      return;
    }

    // 3. Tick towers (check Regulator aura, targeting rules, fire)
    const regulators = this.state.enemies.filter(
      (e) => e.alive && ENEMY_DEFINITIONS[e.type].flags.slowsTowers,
    );

    for (const tower of this.state.towers) {
      const regulatorSlowed = regulators.some((reg) => {
        const radHex = ENEMY_DEFINITIONS[reg.type].auraRadiusHex ?? 2;
        return distancePx(tower, reg) <= radHex * HEX_SIZE * Math.sqrt(3);
      });

      const stats = computeTowerStats(tower, regulatorSlowed);
      if (tower.auraFreezeTimer > 0) {
        tower.auraFreezeTimer = Math.max(0, tower.auraFreezeTimer - dt);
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

      tower.cooldown = 1 / Math.max(0.1, stats.attackSpeed);
      resolveTowerAttack(tower, stats, target, this.state.enemies, this.rng, {
        onVfx: (fx) => this.events.emit('vfx', fx),
        onEnemyDamaged: () => {},
        onEnemyKilled: (enemy, killer, bountyMult) =>
          this.handleEnemyDeath(enemy, killer, bountyMult),
      });
    }

    // 4. Prune dead/leaked enemies
    this.state.enemies = this.state.enemies.filter((e) => e.alive);

    // 5. Check wave completion
    if (this.state.spawnQueue.length === 0 && this.state.enemies.length === 0) {
      this.completeWave();
    }
  }

  private handleEnemyLeak(enemy: CombatEnemy): void {
    const def = ENEMY_DEFINITIONS[enemy.type];
    this.state.baseHp = Math.max(0, this.state.baseHp - enemy.leakDamage);

    // Leech steals coin on leak
    if (def.flags.stealsCoin && def.coinStealAmount) {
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

    if (this.state.baseHp <= 0) {
      this.state.phase = 'game_over';
      this.events.emit('gameOver', { wave: this.state.wave });
    }
    this.notify();
  }

  private handleEnemyDeath(
    enemy: CombatEnemy,
    _killer: CombatTower | null,
    bountyMult: number,
  ): void {
    const def = ENEMY_DEFINITIONS[enemy.type];
    const activeTile = this.state.activeWaveTileId
      ? this.tileMap.get(this.state.activeWaveTileId)
      : null;
    const tileMult = activeTile?.rewardMultiplier ?? 1;
    const coinReward = Number((enemy.bounty * bountyMult * tileMult).toFixed(3));

    this.state.economy.coin = Number((this.state.economy.coin + coinReward).toFixed(3));
    this.state.summary.enemiesKilled += 1;
    this.state.summary.totalCoinEarned = Number(
      (this.state.summary.totalCoinEarned + coinReward).toFixed(3),
    );

    // Split EXP equally among all towers whose range covers the dying enemy's position
    const inRangeTowers = this.state.towers.filter((tower) => {
      const tStats = computeTowerStats(tower, false);
      return distancePx(tower, enemy) <= tStats.rangePx;
    });
    if (inRangeTowers.length > 0) {
      const splitExp = enemy.expReward / inRangeTowers.length;
      for (const tower of inRangeTowers) {
        this.grantTowerExp(tower, splitExp);
      }
    }

    // DoT ultimate: spread burn to nearby enemies on death
    if (enemy.dot && enemy.dot.spreadOnDeath) {
      for (const other of this.state.enemies) {
        if (!other.alive || other.id === enemy.id) continue;
        if (distancePx(enemy, other) <= enemy.dot.spreadRadiusPx) {
          other.dot = {
            ...enemy.dot,
            remainingSec: 3.0,
          };
        }
      }
    }

    // Hard Fork: splits into two 50% HP copies on death
    if (def.flags.splits && !enemy.isClone) {
      for (let i = 0; i < 2; i++) {
        const copy = createEnemyInstance(
          `enemy-${this.state.nextEntitySeq++}`,
          'hard_fork',
          this.state.wave,
          enemy.path,
          0.5,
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

  private completeWave(): void {
    this.state.phase = 'between_waves';
    this.state.summary.wavesCleared += 1;

    const activeTile = this.state.activeWaveTileId
      ? this.tileMap.get(this.state.activeWaveTileId)
      : null;
    const settlement = settleWaveEconomy(
      this.state.economy,
      this.state.wave,
      activeTile?.rewardMultiplier ?? 1,
    );
    this.state.lastSettlement = settlement;
    this.state.summary.blocksFoundTotal += settlement.blocks.blocksFound;
    this.state.summary.totalCoinEarned = Number(
      (this.state.summary.totalCoinEarned + settlement.blocks.coinEarned).toFixed(3),
    );
    this.state.summary.totalFiatEarned = Number(
      (this.state.summary.totalFiatEarned + settlement.computeFiatEarned).toFixed(2),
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
      message: `Wave ${this.state.wave} cleared! Found ${settlement.blocks.blocksFound}/${settlement.blocks.blocksPool} blocks.${intelMsg}`,
      tone: 'success',
    });

    // Trigger banner event after wave 1 and every N waves thereafter if player has a tower
    const shouldTriggerBanner =
      this.state.towers.length > 0 &&
      (this.state.wave === 1 || this.state.wave % BANNER_CONFIG.everyNWaves === 0);
    if (shouldTriggerBanner) {
      const targetTower =
        this.state.towers.find((t) => t.id === this.state.selectedTowerId) ??
        this.state.towers[0];
      this.openBannerForTower(targetTower.id);
    }

    this.notify();
  }

  // ==================== BANNERS & UPGRADES ====================

  public getTowerAttackModifier(tower: CombatTower): AttackModifierId | null {
    for (const [id, lvl] of Object.entries(tower.attackModifiers)) {
      if ((lvl ?? 0) > 0) {
        return id as AttackModifierId;
      }
    }
    return null;
  }

  public grantTowerExp(tower: CombatTower, amount: number): void {
    if (amount <= 0) return;
    tower.exp += amount;
    let leveled = false;
    while (tower.exp >= tower.expToNextLevel) {
      tower.exp -= tower.expToNextLevel;
      tower.level += 1;
      tower.pendingLevelUps += 1;
      tower.expToNextLevel = getExpForNextLevel(tower.level);
      leveled = true;
    }
    if (leveled) {
      this.events.emit('vfx', {
        kind: 'floatingText',
        pos: { x: tower.x, y: tower.y - 18 },
        text: `LVL ${tower.level}!`,
        color: '#fbbf24',
        ttl: 0.9,
        maxTtl: 0.9,
      });
      this.events.emit('toast', {
        message: `${tower.id} reached Level ${tower.level}! Upgrade ready.`,
        tone: 'success',
      });
    }
  }

  public openLevelUpBanner(towerId: string): ActiveBanner | null {
    const tower = this.state.towers.find((t) => t.id === towerId);
    if (!tower || tower.pendingLevelUps <= 0) return null;
    tower.pendingLevelUps -= 1;
    return this.openBannerForTower(tower.id);
  }

  public openBannerForTower(towerId: string, forcedRarity?: BannerRarity): ActiveBanner | null {
    const tower = this.state.towers.find((t) => t.id === towerId);
    if (!tower) return null;

    const rarities: BannerRarity[] = ['common', 'rare', 'epic', 'legendary'];
    const weights = rarities.map((r) => BANNER_RARITIES[r].weight);
    const rarity = forcedRarity ?? this.rng.weightedPick(rarities, weights);
    const banner = this.generateBannerOffers(tower, rarity);

    this.state.activeBanner = banner;
    this.events.emit('bannerOpened', { rarity });
    this.notify();
    return banner;
  }

  private generateBannerOffers(tower: CombatTower, rarity: BannerRarity): ActiveBanner {
    const rarityDef = BANNER_RARITIES[rarity];
    const options: BannerOfferOption[] = [];

    // Option 1: Attack modifier — each tower can only have 1 attack modifier.
    // Once chosen, the level-up option is strictly the next level of that same modifier.
    const lockedAttackMod = this.getTowerAttackModifier(tower);
    const eligibleAttacks: AttackModifierId[] = lockedAttackMod
      ? (tower.attackModifiers[lockedAttackMod] ?? 0) < ATTACK_MODIFIERS[lockedAttackMod].maxLevel
        ? [lockedAttackMod]
        : []
      : IMPLEMENTED_ATTACK_MODIFIER_IDS.filter(
          (id) => (tower.attackModifiers[id] ?? 0) < ATTACK_MODIFIERS[id].maxLevel,
        );

    if (eligibleAttacks.length > 0) {
      const modId = this.rng.pick(eligibleAttacks);
      const def = ATTACK_MODIFIERS[modId];
      const currentLvl = tower.attackModifiers[modId] ?? 0;
      const purchases = this.state.upgradePurchaseCounts[modId] ?? 0;
      const cost = getInflatedUpgradeCost(def.baseCostHash, purchases, rarityDef.costDiscount);
      const newLvl = Math.min(def.maxLevel, currentLvl + rarityDef.levelsGranted);

      options.push({
        id: `opt-atk-${modId}`,
        kind: 'attack',
        modifierId: modId,
        name: `${def.name} (Lv.${currentLvl} -> ${newLvl})`,
        description:
          newLvl >= def.maxLevel
            ? `${def.description} UNLOCKS ULTIMATE: ${def.ultimateName} — ${def.ultimateDescription}`
            : def.description,
        costHash: cost,
        levelsGranted: newLvl - currentLvl,
        accentHex: def.accentHex,
        isUltimateUnlock: newLvl >= def.maxLevel && currentLvl < def.maxLevel,
      });
    }

    // Option 2: Stat modifier
    const eligibleStats = STAT_MODIFIER_IDS.filter(
      (id) => (tower.statModifiers[id] ?? 0) < STAT_MODIFIERS[id].maxLevel,
    );
    if (eligibleStats.length > 0) {
      const statId = this.rng.pick(eligibleStats);
      const def = STAT_MODIFIERS[statId];
      const currentLvl = tower.statModifiers[statId] ?? 0;
      const purchases = this.state.upgradePurchaseCounts[statId] ?? 0;
      const cost = getInflatedUpgradeCost(def.baseCostHash, purchases, rarityDef.costDiscount);
      const newLvl = Math.min(def.maxLevel, currentLvl + rarityDef.levelsGranted);

      options.push({
        id: `opt-stat-${statId}`,
        kind: 'stat',
        modifierId: statId,
        name: `${def.name} (Lv.${currentLvl} -> ${newLvl})`,
        description:
          newLvl >= def.maxLevel
            ? `${def.description} UNLOCKS ULTIMATE: ${def.ultimateName} — ${def.ultimateDescription}`
            : def.description,
        costHash: cost,
        levelsGranted: newLvl - currentLvl,
        accentHex: def.accentHex,
        isUltimateUnlock: newLvl >= def.maxLevel && currentLvl < def.maxLevel,
      });
    }

    // Relic stub: if extraBannerChoices > 0, offer a 3rd option
    // Respect single-attack-modifier rule: only offer a second attack choice if tower has none yet;
    // otherwise offer an extra stat modifier.
    if (this.state.economy.relics.extraBannerChoices > 0) {
      const used = new Set(options.map((o) => o.modifierId));
      if (!lockedAttackMod && eligibleAttacks.length > 1) {
        const extraPool = eligibleAttacks.filter((id) => !used.has(id));
        if (extraPool.length > 0) {
          const modId = this.rng.pick(extraPool);
          const def = ATTACK_MODIFIERS[modId];
          const currentLvl = tower.attackModifiers[modId] ?? 0;
          const purchases = this.state.upgradePurchaseCounts[modId] ?? 0;
          const cost = getInflatedUpgradeCost(def.baseCostHash, purchases, rarityDef.costDiscount);
          const newLvl = Math.min(def.maxLevel, currentLvl + rarityDef.levelsGranted);
          options.push({
            id: `opt-relic-${modId}`,
            kind: 'attack',
            modifierId: modId,
            name: `${def.name} (Lv.${currentLvl} -> ${newLvl})`,
            description: def.description,
            costHash: cost,
            levelsGranted: newLvl - currentLvl,
            accentHex: def.accentHex,
            isUltimateUnlock: newLvl >= def.maxLevel && currentLvl < def.maxLevel,
          });
        }
      } else {
        const extraStats = eligibleStats.filter((id) => !used.has(id));
        if (extraStats.length > 0) {
          const statId = this.rng.pick(extraStats);
          const def = STAT_MODIFIERS[statId];
          const currentLvl = tower.statModifiers[statId] ?? 0;
          const purchases = this.state.upgradePurchaseCounts[statId] ?? 0;
          const cost = getInflatedUpgradeCost(def.baseCostHash, purchases, rarityDef.costDiscount);
          const newLvl = Math.min(def.maxLevel, currentLvl + rarityDef.levelsGranted);
          options.push({
            id: `opt-relic-${statId}`,
            kind: 'stat',
            modifierId: statId,
            name: `${def.name} (Lv.${currentLvl} -> ${newLvl})`,
            description: def.description,
            costHash: cost,
            levelsGranted: newLvl - currentLvl,
            accentHex: def.accentHex,
            isUltimateUnlock: newLvl >= def.maxLevel && currentLvl < def.maxLevel,
          });
        }
      }
    }

    return {
      id: `banner-${this.state.nextEntitySeq++}`,
      rarity,
      targetTowerId: tower.id,
      options,
    };
  }

  public rerollActiveBanner(): boolean {
    if (!this.state.activeBanner) return false;
    if (this.state.rerollsRemaining <= 0) {
      this.events.emit('toast', { message: 'No rerolls remaining', tone: 'warn' });
      return false;
    }
    const tower = this.state.towers.find(
      (t) => t.id === this.state.activeBanner!.targetTowerId,
    );
    if (!tower) return false;

    this.state.rerollsRemaining -= 1;
    this.state.activeBanner = this.generateBannerOffers(
      tower,
      this.state.activeBanner.rarity,
    );
    this.notify();
    return true;
  }

  public selectBannerOption(optionId: string): boolean {
    const banner = this.state.activeBanner;
    if (!banner) return false;
    const option = banner.options.find((o) => o.id === optionId);
    if (!option) return false;
    const tower = this.state.towers.find((t) => t.id === banner.targetTowerId);
    if (!tower) return false;

    if (this.state.economy.hash < option.costHash) {
      this.events.emit('toast', {
        message: `Need ${option.costHash} Hash for ${option.name}`,
        tone: 'warn',
      });
      return false;
    }

    this.state.economy.hash -= option.costHash;
    this.state.upgradePurchaseCounts[option.modifierId] =
      (this.state.upgradePurchaseCounts[option.modifierId] ?? 0) + 1;

    if (option.kind === 'attack') {
      const modId = option.modifierId as AttackModifierId;
      const existingMod = this.getTowerAttackModifier(tower);
      if (existingMod && existingMod !== modId) {
        this.events.emit('toast', {
          message: `Tower already has ${ATTACK_MODIFIERS[existingMod].name} locked`,
          tone: 'warn',
        });
        return false;
      }
      const maxLvl = ATTACK_MODIFIERS[modId].maxLevel;
      tower.attackModifiers[modId] = Math.min(
        maxLvl,
        (tower.attackModifiers[modId] ?? 0) + option.levelsGranted,
      );
      // Automatically update smart group membership if tower is in a smart group
      const currentGroup = this.state.towerGroups.find((g) => g.id === tower.groupId);
      if (!currentGroup || currentGroup.isSmartGroup) {
        const primary = getPrimaryModifierKey(tower);
        const matchingSmart = this.state.towerGroups.find(
          (g) => g.isSmartGroup && g.smartModifierKey === primary,
        );
        if (matchingSmart) {
          tower.groupId = matchingSmart.id;
        }
      }
    } else {
      const statId = option.modifierId as StatModifierId;
      const maxLvl = STAT_MODIFIERS[statId].maxLevel;
      tower.statModifiers[statId] = Math.min(
        maxLvl,
        (tower.statModifiers[statId] ?? 0) + option.levelsGranted,
      );
    }

    this.state.activeBanner = null;
    this.events.emit('toast', {
      message: `Applied ${option.name}`,
      tone: 'success',
    });
    this.notify();
    return true;
  }

  public upgradeSplashDensity(towerId: string): boolean {
    const tower = this.state.towers.find((t) => t.id === towerId);
    if (!tower || (tower.attackModifiers.splash ?? 0) <= 0 || tower.splashDensityLevel >= 5) {
      return false;
    }
    const cost = getInflatedUpgradeCost(
      20,
      this.state.upgradePurchaseCounts['splash_density'] ?? 0,
    );
    if (this.state.economy.hash < cost) {
      this.events.emit('toast', { message: `Need ${cost} Hash`, tone: 'warn' });
      return false;
    }
    this.state.economy.hash -= cost;
    this.state.upgradePurchaseCounts['splash_density'] =
      (this.state.upgradePurchaseCounts['splash_density'] ?? 0) + 1;
    tower.splashDensityLevel += 1;
    this.notify();
    return true;
  }

  public dismissBanner(): void {
    this.state.activeBanner = null;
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
    patch: Partial<Pick<TowerGroupRule, 'targetingPriority' | 'energyBudget' | 'name'>>,
  ): void {
    const group = this.state.towerGroups.find((g) => g.id === groupId);
    if (!group) return;
    if (patch.targetingPriority !== undefined) group.targetingPriority = patch.targetingPriority;
    if (patch.energyBudget !== undefined) group.energyBudget = Math.max(0, patch.energyBudget);
    if (patch.name !== undefined && patch.name.trim()) group.name = patch.name.trim();
    this.notify();
  }

  public createManualGroup(name: string, towerId?: string): TowerGroupRule {
    const group: TowerGroupRule = {
      id: `manual-${this.state.nextEntitySeq++}`,
      name: name.trim() || `Squad ${this.state.towerGroups.length + 1}`,
      isSmartGroup: false,
      targetingPriority: 'first',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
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
    const tier =
      STORAGE_TIERS[
        Math.max(0, Math.min(STORAGE_TIERS.length - 1, this.state.economy.storageLevel - 1))
      ];
    this.state.economy.energyUseCapPerWave = Math.max(
      0,
      Math.min(tier.maxDischargePerWave, Math.round(cap)),
    );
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

  public setIdleHashSellRatio(ratio: number): void {
    this.state.economy.idleHashSellRatio = Math.max(0, Math.min(0.8, Number(ratio.toFixed(2))));
    this.notify();
  }

  public sellCoinAmount(amount: number): void {
    const res = sellCoin(this.state.economy, amount);
    if (res.sold <= 0) {
      this.events.emit('toast', { message: 'No coin available to sell', tone: 'warn' });
      return;
    }
    this.state.summary.totalFiatEarned = Number(
      (this.state.summary.totalFiatEarned + res.fiatReceived).toFixed(2),
    );
    this.events.emit('toast', {
      message: `Sold ${res.sold.toFixed(2)} Coin for $${res.fiatReceived.toFixed(2)} (Price $${res.priceBefore.toFixed(2)} -> $${res.priceAfter.toFixed(2)})`,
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
          : Math.max(1, Math.min(4, Math.round(patch.entranceCount)));
    }
    if (patch.pathLength !== undefined) {
      this.state.debugTileOverrides.pathLength =
        patch.pathLength === null
          ? null
          : Math.max(9, Math.min(34, Math.round(patch.pathLength)));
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
    );
    this.notify();
  }

  public debugOpenBanner(): void {
    const tower =
      this.state.towers.find((t) => t.id === this.state.selectedTowerId) ??
      this.state.towers[0];
    if (!tower) {
      this.events.emit('toast', {
        message: 'Place at least one tower first to open an upgrade banner',
        tone: 'warn',
      });
      return;
    }
    this.openBannerForTower(tower.id);
  }
}
