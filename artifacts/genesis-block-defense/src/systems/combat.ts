import { HEX_SIZE, type Point2D } from '@/core/hex';
import type { SeededRng } from '@/core/rng';
import type { VisualEffect } from '@/core/events';
import {
  ATTACK_MODIFIERS,
  GLOBAL_MAX_SLOW,
  type AttackModifierId,
  type StatModifierId,
} from '@/data/modifiers';

export interface ActiveDot {
  damagePerSec: number;
  remainingSec: number;
  spreadOnDeath: boolean;
  spreadRadiusPx: number;
  sourceTowerId: string;
}

export interface ActiveSlow {
  amount: number; // 0..0.8
  remainingSec: number;
}

export interface ActiveArmorShred {
  stacks: number;
  stripPerStack: number;
  maxStacks: number;
  remainingSec: number;
  ultimateVuln: boolean;
}

export interface CombatEnemy {
  id: string;
  type: import('@/data/enemies').EnemyTypeId;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  baseSpeed: number;
  armor: number;
  evasion: number;
  bounty: number;
  expReward: number;
  leakDamage: number;
  path: Point2D[];
  waypointIdx: number;
  distanceTraveled: number;
  totalPathLength: number;
  alive: boolean;
  leaked: boolean;
  isClone: boolean;
  hasTeleported: boolean;
  hasDuplicated: boolean;
  droneSpawnTimer: number;
  dot: ActiveDot | null;
  slows: ActiveSlow[];
  armorShred: ActiveArmorShred | null;
}

export interface TowerEffectiveStats {
  damage: number;
  attackSpeed: number;
  rangeHex: number;
  rangePx: number;
  accuracy: number;
  critChance: number;
  critMultiplier: number;
  bountyMultiplier: number;
  energyCostMultiplier: number;
}

export interface CombatTower {
  id: string;
  q: number;
  r: number;
  x: number;
  y: number;
  cooldown: number;
  auraFreezeTimer: number;
  attackModifiers: Partial<Record<AttackModifierId, number>>;
  statModifiers: Partial<Record<StatModifierId, number>>;
  /** Secondary upgrade axis for splash density (0..5) */
  splashDensityLevel: number;
  groupId: string;
  kills: number;
  totalDamage: number;
  exp: number;
  level: number;
  expToNextLevel: number;
  pendingLevelUps: number;
}

/**
 * Core damage & armor math:
 * - Armor subtracts a flat amount from each hit, with a floor of 20% of the raw hit.
 * - DoT ticks ignore half of effective armor.
 * - Armor shred ultimate at max stacks sets effective armor to 0 and amplifies damage by +25%.
 */
export function calculateMitigatedDamage(
  rawDamage: number,
  baseArmor: number,
  isDot: boolean = false,
  armorShred: ActiveArmorShred | null = null,
): number {
  if (rawDamage <= 0) return 0;

  let effectiveArmor = Math.max(0, baseArmor);
  let damageMultiplier = 1.0;

  if (armorShred && armorShred.stacks > 0) {
    if (armorShred.ultimateVuln && armorShred.stacks >= armorShred.maxStacks) {
      effectiveArmor = 0;
      damageMultiplier = 1 + (ATTACK_MODIFIERS.armor_reduction.params.armorUltimateVulnBonus ?? 0.25);
    } else {
      effectiveArmor = Math.max(0, effectiveArmor - armorShred.stacks * armorShred.stripPerStack);
    }
  }

  const appliedArmor = isDot ? effectiveArmor * 0.5 : effectiveArmor;
  const floorDamage = rawDamage * 0.2;
  const mitigated = Math.max(floorDamage, rawDamage - appliedArmor);
  return mitigated * damageMultiplier;
}

/**
 * Returns true if the attack hits (accounting for enemy evasion reduced by tower accuracy).
 */
export function rollHit(
  enemyEvasion: number,
  towerAccuracy: number,
  trueSightUltimate: boolean,
  rng: SeededRng,
): boolean {
  if (trueSightUltimate) return true;
  const effectiveEvasion = Math.max(0, Math.min(0.9, enemyEvasion - towerAccuracy));
  return !rng.chance(effectiveEvasion);
}

/**
 * Slows do not stack; only the strongest active slow applies, capped globally at 80%.
 */
export function getEffectiveSlow(slows: ActiveSlow[]): number {
  let strongest = 0;
  for (const s of slows) {
    if (s.remainingSec > 0 && s.amount > strongest) {
      strongest = s.amount;
    }
  }
  return Math.min(GLOBAL_MAX_SLOW, Math.max(0, strongest));
}

export function applySlow(enemy: CombatEnemy, amount: number, durationSec: number): void {
  const clamped = Math.min(GLOBAL_MAX_SLOW, Math.max(0, amount));
  enemy.slows.push({ amount: clamped, remainingSec: durationSec });
}

export function distancePx(a: Point2D, b: Point2D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export interface CombatCallbacks {
  onVfx: (effect: VisualEffect) => void;
  onEnemyKilled: (enemy: CombatEnemy, killerTower: CombatTower, bountyMult: number) => void;
  onEnemyDamaged: (enemy: CombatEnemy, amount: number, killerTower: CombatTower) => void;
}

/**
 * Resolves a single tower firing action against its primary target (or pulsing if Aura tower).
 */
export function resolveTowerAttack(
  tower: CombatTower,
  stats: TowerEffectiveStats,
  primaryTarget: CombatEnemy | null,
  allEnemies: CombatEnemy[],
  rng: SeededRng,
  callbacks: CombatCallbacks,
): void {
  const auraLevel = tower.attackModifiers.aura ?? 0;

  // 1. AURA modifier: tower pulses instead of firing
  if (auraLevel > 0) {
    const def = ATTACK_MODIFIERS.aura;
    const isUltimate = auraLevel >= def.maxLevel;
    let slowAmt =
      (def.params.auraSlowPercent ?? 0.2) +
      (auraLevel - 1) * (def.params.auraSlowPerLevel ?? 0.08);
    let freezePulse = false;

    if (isUltimate && tower.auraFreezeTimer <= 0) {
      slowAmt = GLOBAL_MAX_SLOW;
      freezePulse = true;
      tower.auraFreezeTimer = def.params.auraFreezeIntervalSec ?? 4.5;
    }

    const tickDamage = stats.damage * (def.params.auraTickDamageRatio ?? 0.35);
    let hitAny = false;

    for (const enemy of allEnemies) {
      if (!enemy.alive) continue;
      if (distancePx(tower, enemy) <= stats.rangePx) {
        hitAny = true;
        applySlow(enemy, slowAmt, freezePulse ? 1.5 : 1.1);
        applyDirectDamage(enemy, tickDamage, tower, stats, false, rng, callbacks, false);
      }
    }

    if (hitAny || freezePulse) {
      callbacks.onVfx({
        kind: 'aura',
        center: { x: tower.x, y: tower.y },
        radiusPx: stats.rangePx,
        color: freezePulse ? 0x38bdf8 : def.color,
        ttl: 0.38,
        maxTtl: 0.38,
        freeze: freezePulse,
      });
    }
    return;
  }

  if (!primaryTarget || !primaryTarget.alive) return;

  const trueSight = (tower.statModifiers.accuracy ?? 0) >= 5;
  const hitSuccess = rollHit(primaryTarget.evasion, stats.accuracy, trueSight, rng);

  // Basic shot visual if no overriding beam/chain
  const chainLevel = tower.attackModifiers.chain ?? 0;
  const pierceLevel = tower.attackModifiers.penetration ?? 0;
  const splashLevel = tower.attackModifiers.splash ?? 0;

  if (!hitSuccess) {
    callbacks.onVfx({
      kind: 'shot',
      from: { x: tower.x, y: tower.y },
      to: { x: primaryTarget.x, y: primaryTarget.y },
      color: 0x94a3b8,
      ttl: 0.14,
      maxTtl: 0.14,
    });
    callbacks.onVfx({
      kind: 'floatingText',
      pos: { x: primaryTarget.x, y: primaryTarget.y - 10 },
      text: 'MISS',
      color: '#cbd5e1',
      ttl: 0.55,
      maxTtl: 0.55,
    });
    return;
  }

  const isCrit = rng.chance(stats.critChance);
  const rawHit = isCrit ? stats.damage * stats.critMultiplier : stats.damage;

  if (chainLevel === 0 && pierceLevel === 0) {
    callbacks.onVfx({
      kind: 'shot',
      from: { x: tower.x, y: tower.y },
      to: { x: primaryTarget.x, y: primaryTarget.y },
      color: isCrit ? 0xfbbf24 : 0xe2e8f0,
      ttl: 0.14,
      maxTtl: 0.14,
    });
  }

  // Primary hit
  const primaryKilled = applyDirectDamage(
    primaryTarget,
    rawHit,
    tower,
    stats,
    isCrit,
    rng,
    callbacks,
    true,
  );

  // 2. CHAIN modifier: bounces to furthest target within tower range measured from enemy hit
  if (chainLevel > 0) {
    const def = ATTACK_MODIFIERS.chain;
    const bounceCount = (def.params.baseBounces ?? 1) + (chainLevel - 1);
    const bounceRatio = def.params.bounceDamageRatio ?? 0.75;
    const forkedUltimate = chainLevel >= def.maxLevel;

    const visited = new Set<string>([primaryTarget.id]);
    const chainPoints: Point2D[] = [
      { x: tower.x, y: tower.y },
      { x: primaryTarget.x, y: primaryTarget.y },
    ];

    let currentSource: Point2D = { x: primaryTarget.x, y: primaryTarget.y };
    let currentDamage = rawHit;

    for (let b = 0; b < bounceCount; b++) {
      currentDamage *= bounceRatio;
      const candidates = allEnemies
        .filter(
          (e) =>
            e.alive &&
            !visited.has(e.id) &&
            distancePx(currentSource, e) <= stats.rangePx,
        )
        .sort((a, c) => distancePx(currentSource, c) - distancePx(currentSource, a)); // furthest first

      if (candidates.length === 0) break;

      const targetsThisBounce = forkedUltimate ? candidates.slice(0, 2) : [candidates[0]];
      for (const nextTarget of targetsThisBounce) {
        visited.add(nextTarget.id);
        applyDirectDamage(nextTarget, currentDamage, tower, stats, false, rng, callbacks, true);
        if (forkedUltimate && targetsThisBounce.length > 1 && nextTarget !== targetsThisBounce[0]) {
          // Draw separate fork lightning line
          callbacks.onVfx({
            kind: 'chain',
            points: [currentSource, { x: nextTarget.x, y: nextTarget.y }],
            color: 0x7dd3fc,
            ttl: 0.24,
            maxTtl: 0.24,
            forked: true,
          });
        }
      }
      chainPoints.push({ x: targetsThisBounce[0].x, y: targetsThisBounce[0].y });
      currentSource = { x: targetsThisBounce[0].x, y: targetsThisBounce[0].y };
    }

    callbacks.onVfx({
      kind: 'chain',
      points: chainPoints,
      color: def.color,
      ttl: 0.24,
      maxTtl: 0.24,
      forked: forkedUltimate,
    });
  }

  // 3. PENETRATION modifier: straight line to first target within 50% range from last hit, 50% range decay per hit
  if (pierceLevel > 0) {
    const def = ATTACK_MODIFIERS.penetration;
    const pierceDmgRatio = def.params.pierceDamageRatio ?? 0.5;
    const rangeDecay = def.params.pierceRangeDecay ?? 0.5;
    const isUltimate = pierceLevel >= def.maxLevel;
    const maxPierces = 1 + pierceLevel;

    const dx = primaryTarget.x - tower.x;
    const dy = primaryTarget.y - tower.y;
    const len = Math.hypot(dx, dy) || 1;
    const dirX = dx / len;
    const dirY = dy / len;

    if (isUltimate) {
      applySlow(primaryTarget, def.params.pierceUltimateSlow ?? 0.5, 2.0);
    }

    const hitSet = new Set<string>([primaryTarget.id]);
    let lastPos: Point2D = { x: primaryTarget.x, y: primaryTarget.y };
    let searchRange = stats.rangePx * (def.params.pierceRangeRatio ?? 0.5);
    let pierceDmg = rawHit * pierceDmgRatio;
    let slowStrength = (def.params.pierceUltimateSlow ?? 0.5) * 0.5;
    let endPos: Point2D = {
      x: primaryTarget.x + dirX * searchRange,
      y: primaryTarget.y + dirY * searchRange,
    };

    for (let p = 0; p < maxPierces && searchRange >= 12; p++) {
      let bestCandidate: CombatEnemy | null = null;
      let bestProj = Infinity;

      for (const e of allEnemies) {
        if (!e.alive || hitSet.has(e.id)) continue;
        const rx = e.x - lastPos.x;
        const ry = e.y - lastPos.y;
        const proj = rx * dirX + ry * dirY;
        if (proj <= 4 || proj > searchRange) continue;
        const perp = Math.abs(rx * -dirY + ry * dirX);
        if (perp <= 20 && proj < bestProj) {
          bestProj = proj;
          bestCandidate = e;
        }
      }

      if (!bestCandidate) break;
      hitSet.add(bestCandidate.id);
      applyDirectDamage(bestCandidate, pierceDmg, tower, stats, false, rng, callbacks, true);
      if (isUltimate && slowStrength > 0.05) {
        applySlow(bestCandidate, slowStrength, 1.8);
        slowStrength *= 0.5;
      }
      lastPos = { x: bestCandidate.x, y: bestCandidate.y };
      endPos = lastPos;
      searchRange *= rangeDecay;
      pierceDmg *= 0.85;
    }

    callbacks.onVfx({
      kind: 'penetration',
      from: { x: tower.x, y: tower.y },
      to: endPos,
      color: def.color,
      ttl: 0.22,
      maxTtl: 0.22,
      slowed: isUltimate,
    });
  }

  // 4. SPLASH modifier: explosion radius 1 hex (+0.25/lvl), 50% damage, density flattens falloff; ultimate secondary blast on kill
  if (splashLevel > 0) {
    const def = ATTACK_MODIFIERS.splash;
    const radiusHex =
      (def.params.splashRadiusHex ?? 1.0) +
      (splashLevel - 1) * (def.params.splashRadiusPerLevel ?? 0.25);
    const radiusPx = radiusHex * HEX_SIZE * Math.sqrt(3);
    const baseSplashDmg = rawHit * (def.params.splashDamageRatio ?? 0.5);
    // Density (0..1) flattens center-to-edge falloff
    const density = Math.min(
      1,
      0.25 + tower.splashDensityLevel * (def.params.splashDensityPerLevel ?? 0.12),
    );
    const isUltimate = splashLevel >= def.maxLevel;

    triggerSplash(
      { x: primaryTarget.x, y: primaryTarget.y },
      radiusPx,
      baseSplashDmg,
      density,
      primaryTarget.id,
      tower,
      stats,
      allEnemies,
      rng,
      callbacks,
      isUltimate,
    );

    if (primaryKilled && isUltimate) {
      triggerSplash(
        { x: primaryTarget.x, y: primaryTarget.y },
        radiusPx * 0.65,
        baseSplashDmg * 0.6,
        density,
        primaryTarget.id,
        tower,
        stats,
        allEnemies,
        rng,
        callbacks,
        false,
      );
    }
  }
}

function triggerSplash(
  center: Point2D,
  radiusPx: number,
  baseDamage: number,
  density: number,
  excludeId: string,
  tower: CombatTower,
  stats: TowerEffectiveStats,
  allEnemies: CombatEnemy[],
  rng: SeededRng,
  callbacks: CombatCallbacks,
  canChainExplode: boolean,
): void {
  callbacks.onVfx({
    kind: 'splash',
    center,
    radiusPx,
    color: ATTACK_MODIFIERS.splash.color,
    ttl: 0.26,
    maxTtl: 0.26,
  });

  const killedBySplash: CombatEnemy[] = [];
  for (const e of allEnemies) {
    if (!e.alive || e.id === excludeId) continue;
    const d = distancePx(center, e);
    if (d <= radiusPx) {
      const normalized = d / Math.max(1, radiusPx);
      const falloff = 1 - (1 - density) * normalized * 0.6;
      const killed = applyDirectDamage(
        e,
        baseDamage * falloff,
        tower,
        stats,
        false,
        rng,
        callbacks,
        true,
      );
      if (killed) killedBySplash.push(e);
    }
  }

  if (canChainExplode) {
    for (const dead of killedBySplash) {
      triggerSplash(
        { x: dead.x, y: dead.y },
        radiusPx * 0.6,
        baseDamage * 0.55,
        density,
        dead.id,
        tower,
        stats,
        allEnemies,
        rng,
        callbacks,
        false,
      );
    }
  }
}

/**
 * Applies direct damage + on-hit modifiers (DoT, Armor Reduction) and returns true if enemy died.
 */
function applyDirectDamage(
  enemy: CombatEnemy,
  rawDamage: number,
  tower: CombatTower,
  stats: TowerEffectiveStats,
  isCrit: boolean,
  _rng: SeededRng,
  callbacks: CombatCallbacks,
  applyOnHitEffects: boolean,
): boolean {
  if (!enemy.alive) return false;

  // Armor Reduction applies before/on hit
  const shredLevel = tower.attackModifiers.armor_reduction ?? 0;
  if (applyOnHitEffects && shredLevel > 0) {
    const def = ATTACK_MODIFIERS.armor_reduction;
    const stripPerStack = (def.params.armorStripPerHit ?? 2) + (shredLevel - 1);
    const maxStacks = def.params.armorMaxStacks ?? 5;
    const duration = def.params.armorStripDurationSec ?? 4.0;
    const ultimateVuln = shredLevel >= def.maxLevel;

    if (!enemy.armorShred) {
      enemy.armorShred = {
        stacks: 1,
        stripPerStack,
        maxStacks,
        remainingSec: duration,
        ultimateVuln,
      };
    } else {
      enemy.armorShred.stacks = Math.min(maxStacks, enemy.armorShred.stacks + 1);
      enemy.armorShred.stripPerStack = Math.max(enemy.armorShred.stripPerStack, stripPerStack);
      enemy.armorShred.remainingSec = duration;
      enemy.armorShred.ultimateVuln = enemy.armorShred.ultimateVuln || ultimateVuln;
    }
  }

  const finalDamage = calculateMitigatedDamage(rawDamage, enemy.armor, false, enemy.armorShred);
  enemy.hp -= finalDamage;
  tower.totalDamage += finalDamage;
  callbacks.onEnemyDamaged(enemy, finalDamage, tower);

  if (isCrit) {
    callbacks.onVfx({
      kind: 'floatingText',
      pos: { x: enemy.x, y: enemy.y - 12 },
      text: `${Math.round(finalDamage)}!`,
      color: '#fbbf24',
      ttl: 0.55,
      maxTtl: 0.55,
    });
  }

  // DoT modifier: 20% hit dmg/sec for 3s, refreshes without stacking
  const dotLevel = tower.attackModifiers.dot ?? 0;
  if (applyOnHitEffects && dotLevel > 0) {
    const def = ATTACK_MODIFIERS.dot;
    const pct =
      (def.params.dotPercentPerSec ?? 0.2) +
      (dotLevel - 1) * (def.params.dotPercentPerLevel ?? 0.08);
    const dps = Math.max(1, finalDamage * pct);
    const spreadOnDeath = dotLevel >= def.maxLevel;
    const spreadRadiusPx = (def.params.dotSpreadRadiusHex ?? 1.6) * HEX_SIZE * Math.sqrt(3);

    enemy.dot = {
      damagePerSec: enemy.dot ? Math.max(enemy.dot.damagePerSec, dps) : dps,
      remainingSec: def.params.dotDurationSec ?? 3.0,
      spreadOnDeath: spreadOnDeath || Boolean(enemy.dot?.spreadOnDeath),
      spreadRadiusPx,
      sourceTowerId: tower.id,
    };
  }

  if (enemy.hp <= 0) {
    enemy.hp = 0;
    enemy.alive = false;
    tower.kills += 1;
    callbacks.onEnemyKilled(enemy, tower, stats.bountyMultiplier);
    return true;
  }

  return false;
}
