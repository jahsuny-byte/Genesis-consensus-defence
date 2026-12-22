import { TUNING } from '@/data/tuning';
import { HEX_SIZE, type Point2D } from '@/core/hex';
import type { SeededRng } from '@/core/rng';
import { ENEMY_DEFINITIONS, type EnemyTypeId } from '@/data/enemies';
import {
  WAVE_CONFIG,
  getWaveBaselineHp,
  getWaveComposition,
} from '@/data/waves';
import { SPAWN_AND_ECON_CONFIG } from '@/data/simulation';
import type { TileData } from './tileGen';
import { buildFullPixelPath } from './pathing';
import {
  calculateMitigatedDamage,
  distancePx,
  getEffectiveSlow,
  type CombatEnemy,
} from './combat';
import type { VisualEffect } from '@/core/events';

export interface PendingSpawn {
  type: EnemyTypeId;
  entranceIndex: number;
  delayRemainingSec: number;
  hpMultiplier: number;
  /** Set for a leaked transaction respawning from the mempool. */
  visitedPools?: number[];
  fromPool?: number;
}

export function computePathTotalLength(path: Point2D[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += distancePx(path[i - 1], path[i]);
  }
  return total;
}

/** Every creep type in a wave, one entry per creep, before shuffling. */
export function getWaveCreepTypes(wave: number, countMult: number = 1): EnemyTypeId[] {
  const composition = getWaveComposition(wave);
  const countScale = 1 + Math.max(0, wave - 1) * WAVE_CONFIG.countGrowthPerWave;
  const flatTypes: EnemyTypeId[] = [];
  for (const group of composition) {
    const def = ENEMY_DEFINITIONS[group.type];
    let count = Math.max(
      1,
      Math.round(def.baseCount * (group.countMultiplier ?? 1) * countScale * TUNING.creepCount * countMult),
    );
    if (def.maxCount !== undefined) count = Math.min(def.maxCount, count);
    if (def.flags.boss) count = 1;
    for (let i = 0; i < count; i++) flatTypes.push(group.type);
  }
  return flatTypes;
}

/**
 * Builds the timed spawn queue for a newly revealed tile's wave, distributing across all entrances.
 */
export function buildWaveSpawnQueue(
  wave: number,
  tile: TileData,
  rng: SeededRng,
  /** Fewer transactions while the network is young (see getWaveCountMult). */
  countMult: number = 1,
): PendingSpawn[] {
  const entranceCount = Math.max(1, tile.entrances.length);
  const tileHpMult = tile.modifier?.enemyHpMultiplier ?? 1.0;
  const flatTypes = getWaveCreepTypes(wave, countMult);

  // Interleave enemy types gently while keeping bosses near the back
  const bosses = flatTypes.filter((t) => ENEMY_DEFINITIONS[t].flags.boss);
  const regulars = rng.shuffle(flatTypes.filter((t) => !ENEMY_DEFINITIONS[t].flags.boss));
  const ordered = [...regulars, ...bosses];

  return ordered.map((type, idx) => ({
    type,
    entranceIndex: idx % entranceCount,
    delayRemainingSec: idx === 0 ? SPAWN_AND_ECON_CONFIG.initialSpawnDelaySec : WAVE_CONFIG.spawnIntervalSec,
    hpMultiplier: tileHpMult,
  }));
}

export function createEnemyInstance(
  id: string,
  type: EnemyTypeId,
  wave: number,
  path: Point2D[],
  extraHpMult: number = 1,
  isClone: boolean = false,
): CombatEnemy {
  const def = ENEMY_DEFINITIONS[type];
  const baseHp = getWaveBaselineHp(wave) * def.hpMultiplier * extraHpMult;
  const start = path[0] ?? { x: 0, y: 0 };
  const totalPathLength = computePathTotalLength(path);
  const speedPxPerSec =
    def.speed * WAVE_CONFIG.baseMoveSpeedCellsPerSec * HEX_SIZE * Math.sqrt(3);

  return {
    id,
    type,
    x: start.x,
    y: start.y,
    hp: baseHp,
    maxHp: baseHp,
    baseSpeed: speedPxPerSec,
    armor: def.armor * TUNING.creepArmor,
    evasion: Math.min(0.95, def.evasion * TUNING.creepEvasion),
    bounty: (isClone ? def.bounty * SPAWN_AND_ECON_CONFIG.cloneBountyRatio : def.bounty) * TUNING.bounty,
    expReward: (isClone ? Math.max(1, Math.round(def.expReward * SPAWN_AND_ECON_CONFIG.cloneExpRatio)) : def.expReward) * TUNING.exp,
    leakDamage: isClone ? Math.max(1, Math.floor(def.leakDamage * SPAWN_AND_ECON_CONFIG.cloneLeakDamageRatio)) : def.leakDamage,
    path,
    waypointIdx: 1,
    distanceTraveled: 0,
    totalPathLength,
    alive: true,
    leaked: false,
    isClone,
    hasTeleported: false,
    hasDuplicated: false,
    droneSpawnTimer: def.spawnIntervalSec ?? 3.5,
    dot: null,
    slows: [],
    armorShred: null,
  };
}

export function createPathForEnemyType(
  type: EnemyTypeId,
  tile: TileData,
  entranceIndex: number,
  tileMap: Map<string, TileData>,
): Point2D[] {
  const def = ENEMY_DEFINITIONS[type];
  const mode = def.flags.flying
    ? 'flying'
    : def.flags.climbing
      ? 'climbing'
      : 'ground';
  // Paths are built from the outer tile inward; creeps walk the other way,
  // emerging from the mempool at the center and leaking out of the newest tile.
  return buildFullPixelPath(tile, entranceIndex, tileMap, mode).reverse();
}

export interface EnemyTickCallbacks {
  onVfx: (effect: VisualEffect) => void;
  onEnemyLeaked: (enemy: CombatEnemy) => void;
  onSpawnExtraEnemy: (enemy: CombatEnemy) => void;
  onDotKilled: (enemy: CombatEnemy) => void;
  nextEnemyId: () => string;
}

/**
 * Advances all alive enemies by `dt` seconds: status timers, DoT ticks,
 * Market Maker heals, Rug Puller teleport, Double-Spender clone, 51% Attacker drone spawns, and movement.
 */
export function tickEnemies(
  enemies: CombatEnemy[],
  dt: number,
  wave: number,
  callbacks: EnemyTickCallbacks,
): void {
  const newSpawns: CombatEnemy[] = [];

  for (const enemy of enemies) {
    if (!enemy.alive) continue;
    const def = ENEMY_DEFINITIONS[enemy.type];

    // 1. Update slows
    for (const s of enemy.slows) {
      s.remainingSec -= dt;
    }
    enemy.slows = enemy.slows.filter((s) => s.remainingSec > 0);

    if (enemy.vuln) {
      enemy.vuln.remainingSec -= dt;
      if (enemy.vuln.remainingSec <= 0) enemy.vuln = null;
    }

    // 2. Update armor shred
    if (enemy.armorShred) {
      enemy.armorShred.remainingSec -= dt;
      if (enemy.armorShred.remainingSec <= 0) {
        enemy.armorShred = null;
      }
    }

    // 3. Apply DoT tick (ignores half of armor)
    if (enemy.dot) {
      const tickRaw = enemy.dot.damagePerSec * dt;
      const dmg = calculateMitigatedDamage(tickRaw, enemy.armor, true, enemy.armorShred);
      enemy.hp -= dmg;
      enemy.dot.remainingSec -= dt;
      if (enemy.dot.remainingSec <= 0) {
        enemy.dot = null;
      }
      if (enemy.hp <= 0) {
        enemy.hp = 0;
        enemy.alive = false;
        callbacks.onDotKilled(enemy);
        continue;
      }
    }

    // 4. Rug Puller: at <= 50% HP vanishes and reappears further down the path
    if (
      def.flags.teleports &&
      !enemy.hasTeleported &&
      enemy.hp <= enemy.maxHp * 0.5 &&
      enemy.waypointIdx < enemy.path.length - 1
    ) {
      enemy.hasTeleported = true;
      const from = { x: enemy.x, y: enemy.y };
      const jump = def.teleportJumpCells ?? 4;
      const targetIdx = Math.min(enemy.path.length - 1, enemy.waypointIdx + jump);
      for (let k = enemy.waypointIdx; k <= targetIdx; k++) {
        const prev = k === enemy.waypointIdx ? from : enemy.path[k - 1];
        enemy.distanceTraveled += distancePx(prev, enemy.path[k]);
      }
      enemy.waypointIdx = Math.min(enemy.path.length - 1, targetIdx + 1);
      enemy.x = enemy.path[targetIdx].x;
      enemy.y = enemy.path[targetIdx].y;
      callbacks.onVfx({
        kind: 'blink',
        from,
        to: { x: enemy.x, y: enemy.y },
        color: def.color,
        ttl: 0.35,
        maxTtl: 0.35,
      });
    }

    // 5. Double-Spender: spawns a half-HP clone at 25% of its path
    if (
      def.flags.duplicates &&
      !enemy.hasDuplicated &&
      !enemy.isClone &&
      enemy.totalPathLength > 0 &&
      enemy.distanceTraveled >= enemy.totalPathLength * 0.25
    ) {
      enemy.hasDuplicated = true;
      const clone = createEnemyInstance(
        callbacks.nextEnemyId(),
        'double_spender',
        wave,
        enemy.path,
        0.5,
        true,
      );
      clone.x = enemy.x;
      clone.y = enemy.y;
      clone.hp = enemy.maxHp * 0.5;
      clone.maxHp = enemy.maxHp * 0.5;
      clone.waypointIdx = enemy.waypointIdx;
      clone.distanceTraveled = enemy.distanceTraveled;
      clone.hasDuplicated = true;
      newSpawns.push(clone);
    }

    // 6. Market Maker: heals nearby enemies 5% max HP per second
    if (def.flags.heals) {
      const healRadiusPx = (def.healRadiusHex ?? 2.2) * HEX_SIZE * Math.sqrt(3);
      const healPct = (def.healPercentPerSec ?? 0.05) * dt;
      for (const ally of enemies) {
        if (!ally.alive || ally.hp >= ally.maxHp) continue;
        if (distancePx(enemy, ally) <= healRadiusPx) {
          ally.hp = Math.min(ally.maxHp, ally.hp + ally.maxHp * healPct);
        }
      }
    }

    // 7. 51% Attacker boss: spawns Drones periodically
    if (def.flags.spawnsDrones) {
      enemy.droneSpawnTimer -= dt;
      if (enemy.droneSpawnTimer <= 0) {
        enemy.droneSpawnTimer = def.spawnIntervalSec ?? 3.5;
        const drone = createEnemyInstance(
          callbacks.nextEnemyId(),
          'drone',
          wave,
          enemy.path,
          0.75,
          true,
        );
        drone.x = enemy.x;
        drone.y = enemy.y;
        drone.waypointIdx = enemy.waypointIdx;
        drone.distanceTraveled = enemy.distanceTraveled;
        newSpawns.push(drone);
      }
    }

    // 8. Move along waypoints
    const slowFactor = 1 - getEffectiveSlow(enemy.slows);
    let moveRemaining = enemy.baseSpeed * slowFactor * dt;

    while (moveRemaining > 0 && enemy.waypointIdx < enemy.path.length) {
      const target = enemy.path[enemy.waypointIdx];
      const dx = target.x - enemy.x;
      const dy = target.y - enemy.y;
      const dist = Math.hypot(dx, dy);

      if (dist <= moveRemaining) {
        enemy.x = target.x;
        enemy.y = target.y;
        enemy.distanceTraveled += dist;
        moveRemaining -= dist;
        enemy.waypointIdx += 1;
      } else {
        enemy.x += (dx / dist) * moveRemaining;
        enemy.y += (dy / dist) * moveRemaining;
        enemy.distanceTraveled += moveRemaining;
        moveRemaining = 0;
      }
    }

    // 9. Reached base
    if (enemy.waypointIdx >= enemy.path.length) {
      enemy.alive = false;
      enemy.leaked = true;
      callbacks.onEnemyLeaked(enemy);
    }
  }

  for (const spawned of newSpawns) {
    callbacks.onSpawnExtraEnemy(spawned);
  }
}
