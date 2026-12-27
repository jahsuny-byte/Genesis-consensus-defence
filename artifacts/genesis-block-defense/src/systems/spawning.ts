import { TUNING } from '@/data/tuning';
import { HEX_SIZE, type Point2D } from '@/core/hex';
import type { SeededRng } from '@/core/rng';
import { ENEMY_DEFINITIONS, type EnemyTypeId } from '@/data/enemies';
import {
  WAVE_CONFIG,
  getSecondsPerPoint,
  getWaveBaselineHp,
  getWaveBudget,
  getWaveComposition,
} from '@/data/waves';
import { SPAWN_AND_ECON_CONFIG } from '@/data/simulation';
import { TEST_WAVE, TEST_WAVE_HP, getTestGroup } from '@/data/testWave';
import type { TileData } from './tileGen';
import { buildFullPixelPath } from './pathing';
import {
  KNOCKBACK_CONFIG,
  slideBack,
  burnDamagePerSec,
  calculateMitigatedDamage,
  distancePx,
  getExtraDamage, isJammed, getCreepSlow,
  type CombatEnemy,
  getBurnedArmor,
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

/** Budget points a list of creeps uses. */
export function getBudgetCost(types: EnemyTypeId[]): number {
  return types.reduce((n, t) => n + ENEMY_DEFINITIONS[t].budgetCost, 0);
}

/**
 * Every creep type in a wave, one entry per creep, before shuffling. The mix sets the
 * proportions and the wave budget sets how many. The mix and the timing can change without
 * touching the budget curve.
 */
export function getWaveCreepTypes(wave: number, sizeMult: number = 1): EnemyTypeId[] {
  const budget = getWaveBudget(wave, sizeMult) * TUNING.creepCount;
  const groups = getWaveComposition(wave).map((g) => {
    const def = ENEMY_DEFINITIONS[g.type];
    const max = def.flags.boss ? 1 : def.maxCount ?? Infinity;
    return { type: g.type, cost: def.budgetCost, max, weight: def.baseCount * (g.countMultiplier ?? 1), count: 1 };
  });
  // One of each, then always the type furthest behind its share, while it fits.
  let left = budget - groups.reduce((n, g) => n + g.cost, 0);
  for (;;) {
    const open = groups.filter((g) => g.count < g.max && g.cost <= left + g.cost / 2);
    if (open.length === 0) break;
    const next = open.reduce((a, b) => (b.count / b.weight < a.count / a.weight ? b : a));
    next.count += 1;
    left -= next.cost;
  }
  return groups.flatMap((g) => Array<EnemyTypeId>(g.count).fill(g.type));
}

/** Seconds between spawns: the wave's time comes from its budget, spread evenly over its creeps. */
export function getSpawnGapSec(wave: number, types: EnemyTypeId[]): number {
  return (getBudgetCost(types) * getSecondsPerPoint(wave)) / Math.max(1, types.length);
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
  const gapSec = getSpawnGapSec(wave, flatTypes);

  // Interleave enemy types gently while keeping bosses near the back
  const bosses = flatTypes.filter((t) => ENEMY_DEFINITIONS[t].flags.boss);
  const regulars = rng.shuffle(flatTypes.filter((t) => !ENEMY_DEFINITIONS[t].flags.boss));
  const ordered = [...regulars, ...bosses];

  return ordered.map((type, idx) => ({
    type,
    entranceIndex: idx % entranceCount,
    delayRemainingSec: idx === 0 ? SPAWN_AND_ECON_CONFIG.initialSpawnDelaySec : gapSec,
    hpMultiplier: tileHpMult,
  }));
}

/** The fixed wave for testing towers and banners. It never uses luck. */
export function buildTestWaveQueue(entrances: number): PendingSpawn[] {
  return TEST_WAVE.map(([type, delayRemainingSec], i) => ({
    type,
    entranceIndex: i % Math.max(1, entrances),
    delayRemainingSec,
    hpMultiplier: TEST_WAVE_HP[getTestGroup(type)],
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
    dots: [],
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

    const stunned = (enemy.stunSec ?? 0) > 0;
    if (stunned) enemy.stunSec! -= dt;
    if (enemy.stunImmuneSec) enemy.stunImmuneSec = Math.max(0, enemy.stunImmuneSec - dt);

    if (enemy.vuln) {
      enemy.vuln.remainingSec -= dt;
      if (enemy.vuln.remainingSec <= 0) enemy.vuln = null;
    }

    if (enemy.mark && (enemy.mark.remainingSec -= dt) <= 0) enemy.mark = null;
    if (enemy.jamSec) enemy.jamSec = Math.max(0, enemy.jamSec - dt);
    if (enemy.jamImmuneSec) enemy.jamImmuneSec = Math.max(0, enemy.jamImmuneSec - dt);
    const jammed = isJammed(enemy);

    if (enemy.charge) {
      enemy.charge.remainingSec -= dt;
      if (enemy.charge.remainingSec <= 0) enemy.charge = null;
    }

    // 2. Update armor shred
    if (enemy.armorShred) {
      enemy.armorShred.remainingSec -= dt;
      if (enemy.armorShred.remainingSec <= 0) {
        enemy.armorShred = null;
      }
    }

    // 3. Burns ignore half of armor
    if (enemy.dots.length > 0) {
      let perSec = 0;
      for (const b of enemy.dots) {
        perSec += burnDamagePerSec(b);
        b.ageSec = (b.ageSec ?? 0) + dt;
        b.remainingSec -= dt;
      }
      enemy.hp -= calculateMitigatedDamage(perSec, getBurnedArmor(enemy), true, enemy.armorShred, 0, getExtraDamage(enemy)) * dt;
      // A creep killed by its last tick keeps its burns, so Contagion can still pass them on.
      if (enemy.hp > 0) enemy.dots = enemy.dots.filter((b) => b.remainingSec > 0);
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
      !jammed &&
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
      !jammed &&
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
    if (def.flags.heals && !jammed) {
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
    const pushed = (enemy.pushPx ?? 0) > 0;
    if (enemy.pushImmuneSec) enemy.pushImmuneSec = Math.max(0, enemy.pushImmuneSec - dt);
    if (pushed) {
      const back = Math.min(enemy.pushPx!, KNOCKBACK_CONFIG.hexPerSec * HEX_SIZE * Math.sqrt(3) * dt);
      slideBack(enemy, back);
      enemy.pushPx! -= back;
    }
    const slowFactor = stunned || pushed ? 0 : 1 - getCreepSlow(enemy);
    let moveRemaining = enemy.baseSpeed * (1 + (enemy.mark?.haste ?? 0)) * slowFactor * dt;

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
