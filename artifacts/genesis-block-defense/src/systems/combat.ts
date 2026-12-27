import { isSkillRetired } from '@/data/bannerRules';
import { HEX_SIZE, type Point2D } from '@/core/hex';
import type { SeededRng } from '@/core/rng';
import type { VisualEffect } from '@/core/events';
import {
  ATTACK_MODIFIERS,
  GLOBAL_MAX_SLOW,
  type AttackModifierId,
  type StatModifierId,
} from '@/data/modifiers';
import {
  DIFFICULTY_PRESETS,
  type DifficultyConfig,
  type SkillEffectKey,
} from '@/data/bannerRules';
import type { AutoPickFallback, BannerToken } from '@/data/banners';
import { ENEMY_DEFINITIONS } from '@/data/enemies';
import { COMBAT_CONFIG } from '@/data/simulation';
import { evaluateTowerSkill, getSkillContext, getWorkingSlots, type TowerSlotEntry } from './bannerSystem';
import { POOL_AURA_CONFIG, getPoolAura, poolHasNonce } from '@/data/pools';

/** One burn on a creep. A creep can carry several, and each one ticks on its own. */
export interface ActiveDot {
  /** Kept when Contagion passes the burn on, so the same burn never stacks twice on one creep. */
  id: string;
  /** Damage per second before armor. */
  damagePerSec: number;
  remainingSec: number;
  /** Contagion: how far it spreads when the creep dies. 0 = it does not spread. */
  spreadRadiusPx: number;
  sourceTowerId: string;
  /** Came from a dying creep instead of a hit. */
  caught?: boolean;
  /** Smolder: share of extra damage gained for every second it has burned. */
  growth?: number;
  ageSec?: number;
  /** Acidic Hash: armor the creep loses while this burns. */
  armorLoss?: number;
  /** Extra Burn Stacks: how many more burns the creep can catch. */
  catchBonus?: number;
}

/** Burn constants. Placeholders. */
export const BURN_CONFIG = {
  /** Smolder stops growing after this many seconds. */
  growthSec: 6,
  /** Seconds a burn lasts on a creep that caught it from another. */
  caughtSec: 3,
  /** Most burns a creep can catch from others. The strongest ones stay. */
  maxCaught: 5,
  /** Extra Burn Stacks raises that limit by 1 per boost, up to this much. */
  maxCaughtBonus: 10,
};

export function burnDamagePerSec(b: ActiveDot): number {
  return b.damagePerSec * (1 + (b.growth ?? 0) * Math.min(BURN_CONFIG.growthSec, b.ageSec ?? 0));
}

/** Armor after Acidic Hash. */
export function getBurnedArmor(enemy: CombatEnemy): number {
  let loss = 0;
  for (const b of enemy.dots) loss = Math.max(loss, b.armorLoss ?? 0);
  return Math.max(0, enemy.armor - loss);
}

/**
 * Every tower keeps its own burn on a creep, so its burn banners only change its own burn.
 * A hit adds a burn until that tower has `maxBurns` on the creep. After that it renews them and lifts the weakest.
 */
export function applyBurn(enemy: CombatEnemy, burn: Omit<ActiveDot, 'id'>, maxBurns: number): void {
  const own = enemy.dots.filter((b) => !b.caught && b.sourceTowerId === burn.sourceTowerId);
  for (const b of own) {
    Object.assign(b, { ...burn, damagePerSec: b.damagePerSec, remainingSec: Math.max(b.remainingSec, burn.remainingSec) });
  }
  if (own.length < maxBurns) {
    enemy.dots.push({ ...burn, id: `${enemy.id}:${burn.sourceTowerId}:${own.length}` });
    return;
  }
  const weakest = own.reduce((a, b) => (b.damagePerSec < a.damagePerSec ? b : a));
  weakest.damagePerSec = Math.max(weakest.damagePerSec, burn.damagePerSec);
}

/** Contagion: a dying creep's burns stack on top of whatever its neighbours already carry. */
export function spreadBurns(dead: CombatEnemy, enemies: CombatEnemy[]): void {
  for (const burn of dead.dots) {
    if (burn.spreadRadiusPx <= 0) continue;
    for (const other of enemies) {
      if (!other.alive || other.id === dead.id || distancePx(dead, other) > burn.spreadRadiusPx) continue;
      if (other.dots.some((b) => b.id === burn.id)) continue;
      other.dots.push({ ...burn, caught: true, remainingSec: BURN_CONFIG.caughtSec });
      const caught = other.dots.filter((b) => b.caught);
      const limit = BURN_CONFIG.maxCaught + Math.max(...other.dots.map((b) => b.catchBonus ?? 0));
      if (caught.length > limit) {
        const weakest = caught.reduce((a, b) => (burnDamagePerSec(b) < burnDamagePerSec(a) ? b : a));
        other.dots.splice(other.dots.indexOf(weakest), 1);
      }
    }
  }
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
  /** Extra damage from every tower at full stacks (Exposed Core). */
  vuln: number;
  /** Slow for each stack (Cripple). */
  slowPerStack: number;
}

/** Left by a Relay hit. Several Relays share one mark and keep the best of each value. */
export interface ActiveMark {
  remainingSec: number;
  /** Extra damage from every tower (Target Mark). */
  vuln: number;
  /** Extra damage from every tower (Spook). Adds to `vuln`. */
  spook: number;
  /** Extra walking speed (Spook's downside). */
  haste: number;
  /** Dodge chance taken away (Tracer). */
  dodgeLoss: number;
}

export interface CombatEnemy {
  mark?: ActiveMark | null;
  /** Seconds its special power is switched off (Relay's Jammer). */
  jamSec?: number;
  /** Seconds until it can be jammed again. */
  jamImmuneSec?: number;
  /** Seconds left standing still (Arc's Paralyse). */
  stunSec?: number;
  /** Seconds until it can be stunned again. */
  stunImmuneSec?: number;
  /** Pixels left to slide back along the path (Drill's Hammer Drill). */
  pushPx?: number;
  /** Seconds until it can be knocked back again. */
  pushImmuneSec?: number;
  /** Times it has been knocked back. */
  pushCount?: number;
  /** Arc's Static Charge: extra damage waiting for a hit from another type of tower. */
  charge?: { damage: number; remainingSec: number } | null;
  /** Damage left over from the killing hit, before armor (Drill's Overrun). */
  overkill?: number;
  /** Shots each Drill with Deep Bore, or Relay with Opening Shot, has landed on this creep. */
  shotsBy?: Record<string, number>;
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
  /** Goal entrance on the leak tile. */
  goalIdx?: number;
  /** Null = shortest route; a number = seeded detour. */
  detourSeed?: number | null;
  waypointIdx: number;
  distanceTraveled: number;
  totalPathLength: number;
  alive: boolean;
  leaked: boolean;
  isClone: boolean;
  /** Pools whose boards this transaction has already crossed (leaked respawns). */
  visitedPools?: number[];
  /** Pool whose board leaked this creep into the mempool, if it is a respawn. */
  fromPool?: number;
  hasTeleported: boolean;
  hasDuplicated: boolean;
  droneSpawnTimer: number;
  /** Burns on this creep. */
  dots: ActiveDot[];
  slows: ActiveSlow[];
  armorShred: ActiveArmorShred | null;
  /** Takes extra damage from all towers (Static pool aura). */
  vuln?: { amount: number; remainingSec: number } | null;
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
  /** Fraction of enemy armor ignored (Corruption stat + Sabot Tip, max 1). */
  corruption: number;
  /** Hash Efficiency stat. Skill hash cost is divided by it. */
  hashEfficiency: number;
}

export interface CombatTower {
  id: string;
  q: number;
  r: number;
  x: number;
  y: number;
  cooldown: number;
  auraFreezeTimer: number;
  towerType: AttackModifierId;
  attackModifiers: Partial<Record<AttackModifierId, number>>;
  statModifiers: Partial<Record<StatModifierId, number>>;
  /** Exactly up to 3 slots holding unique skills or generic stats with boost totals */
  slots: TowerSlotEntry[];
  /** Share of this tower's energy draw that its tile meets (1 = powered). Below 1 = brownout. */
  powerShare?: number;
  /** Banners assigned to this tower (rarity always visible before spending) */
  assignedBanners: BannerToken[];
  /** Optional ordered priority list of up to 3 entry IDs */
  priorityList: string[];
  /** Fallback when auto-picking and none of the priority entries are offered */
  autoPickFallback: AutoPickFallback;
  /** Cosmetic custom name (null = use authored combination name or generated placeholder) */
  displayName: string | null;
  /** Total Hash spent building this tower (for sell refund) */
  totalHashInvested: number;
  /** Fiat paid to build this rig (and the rigs merged into it). Selling refunds a share. */
  totalFiatInvested?: number;
  /** Secondary upgrade axis for splash density (0..5) */
  splashDensityLevel: number;
  groupId: string;
  kills: number;
  totalDamage: number;
  exp: number;
  level: number;
  expToNextLevel: number;
  /** 1 = rig, 2 = pool. */
  tier?: number;
  /** The two rig types merged into this pool (same type twice = Pure pool). */
  poolTypes?: AttackModifierId[];
  /** Seconds until the next pool aura pulse. */
  poolAuraTimer?: number;
  /** Nonce stacking: current target and stacks. */
  nonceTargetId?: string | null;
  nonceStacks?: number;
  /** Drill's Spin-Up: speed stacks from pierced creeps. */
  spin?: { stacks: number; remainingSec: number };
  pendingLevelUps: number;
}

function getSlotSkillEval(
  tower: CombatTower,
  skillId: SkillEffectKey,
  difficulty: DifficultyConfig = DIFFICULTY_PRESETS.standard,
) {
  const slots = getWorkingSlots(tower);
  const slot = slots.find((s) => s.kind === 'skill' && s.entryId === skillId);
  if (!slot || isSkillRetired(skillId)) return null;
  return evaluateTowerSkill(skillId, slot.boostTotal, difficulty, getSkillContext(slots, skillId));
}

/** Exposed Core, Target Mark and Spook add up, and stop here together. */
const MAX_EXTRA_DAMAGE = 1;

/** Extra damage this creep takes from every tower, without Exposed Core. */
export function getExtraDamage(enemy: CombatEnemy): number {
  return (enemy.mark?.vuln ?? 0) + (enemy.mark?.spook ?? 0) + (enemy.vuln && enemy.vuln.remainingSec > 0 ? enemy.vuln.amount : 0);
}

/**
 * Armor blocks a share of every hit: armor / (armor + 25). 25 armor blocks half and 50 blocks two thirds.
 * Shred strips armor first. Then `ignored` takes away a share of what is left (Drill, Corruption).
 * Burns also ignore half. With Exposed Core, a creep at full shred stacks takes more damage.
 */
export function calculateMitigatedDamage(
  rawDamage: number,
  baseArmor: number,
  isDot: boolean = false,
  armorShred: ActiveArmorShred | null = null,
  ignored: number = 0,
  /** Extra damage from every tower besides Exposed Core (see getExtraDamage). */
  extra: number = 0,
): number {
  if (rawDamage <= 0) return 0;
  let armor = Math.max(0, baseArmor);
  let exposed = 0;
  if (armorShred && armorShred.stacks > 0) {
    armor = Math.max(0, armor - armorShred.stacks * armorShred.stripPerStack);
    if (armorShred.stacks >= armorShred.maxStacks) exposed = armorShred.vuln;
  }
  armor *= (1 - Math.min(1, ignored)) * (isDot ? COMBAT_CONFIG.dotArmorFactor : 1);
  const multiplier = 1 + Math.min(MAX_EXTRA_DAMAGE, exposed + extra);
  return (rawDamage * multiplier * COMBAT_CONFIG.armorHalfPoint) / (COMBAT_CONFIG.armorHalfPoint + armor);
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
  const effectiveEvasion = Math.max(
    0,
    Math.min(COMBAT_CONFIG.maxEffectiveEvasion, enemyEvasion - towerAccuracy),
  );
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

/** Seconds a stunned creep stops, and the time before it can be stunned again. Placeholders. */
export const STUN_CONFIG = { durationSec: 0.5, immuneSec: 2 };

export function applyStun(enemy: CombatEnemy): void {
  if ((enemy.stunImmuneSec ?? 0) > 0) return;
  enemy.stunSec = STUN_CONFIG.durationSec;
  enemy.stunImmuneSec = STUN_CONFIG.durationSec + STUN_CONFIG.immuneSec;
}

/** Drill banner constants. Placeholders. */
/** Seconds a Static Charge waits on a creep. */
const CHARGE_SEC = 4;
/** Spin-Up: seconds a stack lasts, and the most stacks. A new stack renews them all. */
export const SPIN_CONFIG = { durationSec: 3, maxStacks: 5 };
const MARKSMAN_MAX_SHOTS = 10;
export const HEAVY_SLUG_PIERCE_LOSS = 2;
/**
 * A knocked back creep slides at this speed and can't be knocked back again for `immuneSec`.
 * `maxPerCreep` counts knockbacks from all towers, so a group of Drills can't hold a creep forever.
 */
export const KNOCKBACK_CONFIG = { hexPerSec: 4, immuneSec: 2, maxPerCreep: 3 };

export function applyKnockback(enemy: CombatEnemy, hexes: number): void {
  if ((enemy.pushImmuneSec ?? 0) > 0 || (enemy.pushCount ?? 0) >= KNOCKBACK_CONFIG.maxPerCreep || hexes <= 0) return;
  enemy.pushCount = (enemy.pushCount ?? 0) + 1;
  enemy.pushPx = hexes * HEX_SIZE * Math.sqrt(3);
  enemy.pushImmuneSec = KNOCKBACK_CONFIG.immuneSec;
}

/** Slides a creep back along its path. It can't go past the start. */
export function slideBack(enemy: CombatEnemy, distance: number): void {
  let left = distance;
  while (left > 1e-9 && enemy.waypointIdx > 0) {
    const prev = enemy.path[enemy.waypointIdx - 1];
    const d = distancePx(enemy, prev);
    if (d <= left) {
      enemy.x = prev.x;
      enemy.y = prev.y;
      enemy.distanceTraveled = Math.max(0, enemy.distanceTraveled - d);
      left -= d;
      if (enemy.waypointIdx <= 1) return;
      enemy.waypointIdx -= 1;
    } else {
      enemy.x += ((prev.x - enemy.x) / d) * left;
      enemy.y += ((prev.y - enemy.y) / d) * left;
      enemy.distanceTraveled = Math.max(0, enemy.distanceTraveled - left);
      return;
    }
  }
}

/** Damage of Split Signal's extra shots. */
const SPLIT_SIGNAL_DAMAGE = 0.3;

/** Dodge chance after Tracer. */
export function getDodge(enemy: CombatEnemy): number {
  return Math.max(0, enemy.evasion - (enemy.mark?.dodgeLoss ?? 0));
}

export function applyMark(enemy: CombatEnemy, hit: ActiveMark): void {
  const now = enemy.mark;
  enemy.mark = {
    remainingSec: Math.max(now?.remainingSec ?? 0, hit.remainingSec),
    vuln: Math.max(now?.vuln ?? 0, hit.vuln),
    spook: Math.max(now?.spook ?? 0, hit.spook),
    haste: Math.max(now?.haste ?? 0, hit.haste),
    dodgeLoss: Math.max(now?.dodgeLoss ?? 0, hit.dodgeLoss),
  };
}

/** A jam lasts at most this share of the time between two shots, so one Relay can't jam a creep all the time. */
export const JAM_CONFIG = { maxShotShare: 0.75, immuneSec: 3 };

export function applyJam(enemy: CombatEnemy, seconds: number): void {
  if ((enemy.jamImmuneSec ?? 0) > 0 || seconds <= 0 || ENEMY_DEFINITIONS[enemy.type].flags.boss) return;
  enemy.jamSec = seconds;
  enemy.jamImmuneSec = seconds + JAM_CONFIG.immuneSec;
}

export function isJammed(enemy: CombatEnemy): boolean {
  return (enemy.jamSec ?? 0) > 0;
}

/** Slow from shred stacks stops here (Cripple). */
const MAX_SHRED_SLOW = 0.6;

/** Adds 1 shred stack. Shred from several towers shares its stacks and keeps the best of each value. */
export function addShred(enemy: CombatEnemy, hit: ActiveArmorShred): void {
  const now = enemy.armorShred;
  const maxStacks = Math.max(now?.maxStacks ?? 0, hit.maxStacks);
  enemy.armorShred = {
    stacks: Math.min(maxStacks, (now?.stacks ?? 0) + 1),
    stripPerStack: Math.max(now?.stripPerStack ?? 0, hit.stripPerStack),
    maxStacks,
    remainingSec: Math.max(now?.remainingSec ?? 0, hit.remainingSec),
    vuln: Math.max(now?.vuln ?? 0, hit.vuln),
    slowPerStack: Math.max(now?.slowPerStack ?? 0, hit.slowPerStack),
  };
}

/** The strongest slow on a creep: from slowing hits, or from shred stacks (Cripple). */
export function getCreepSlow(enemy: CombatEnemy): number {
  const shred = enemy.armorShred;
  return Math.max(getEffectiveSlow(enemy.slows), shred ? Math.min(MAX_SHRED_SLOW, shred.stacks * shred.slowPerStack) : 0);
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
  difficulty: DifficultyConfig = DIFFICULTY_PRESETS.standard,
): void {
  const auraLevel = tower.attackModifiers.aura ?? 0;

  // 1. AURA modifier: tower pulses instead of firing
  if (auraLevel > 0) {
    const def = ATTACK_MODIFIERS.aura;
    const slowSkill = getSlotSkillEval(tower, 'aura_slow_power', difficulty);
    const tickSkill = getSlotSkillEval(tower, 'aura_tick_damage', difficulty);
    const echoSkill = getSlotSkillEval(tower, 'aura_pulse_echo', difficulty);
    const chillSkill = getSlotSkillEval(tower, 'aura_chill_duration', difficulty);
    const frostSkill = getSlotSkillEval(tower, 'aura_frostbite_amp', difficulty);
    const sapSkill = getSlotSkillEval(tower, 'aura_armor_sap', difficulty);
    const lockSkill = getSlotSkillEval(tower, 'aura_cryo_lock', difficulty);

    let slowAmt = Math.min(
      GLOBAL_MAX_SLOW,
      (def.params.auraSlowPercent ?? 0.2) + (slowSkill?.effectiveValue ?? 0),
    );
    let freezePulse = false;

    if (lockSkill && tower.auraFreezeTimer <= 0) {
      slowAmt = GLOBAL_MAX_SLOW;
      freezePulse = true;
      const baseInterval = def.params.auraFreezeIntervalSec ?? 4.5;
      tower.auraFreezeTimer = Math.max(1.5, baseInterval / (1 + lockSkill.effectiveValue));
    }

    const baseTickRatio = (def.params.auraTickDamageRatio ?? 0.35) + (tickSkill?.effectiveValue ?? 0);
    const tickDamage = stats.damage * baseTickRatio;
    const slowDur = (freezePulse ? 1.5 : 1.1) + (chillSkill?.effectiveValue ?? 0);
    const pulses = 1 + (echoSkill?.wholeSteps ?? 0);
    let hitAny = false;

    for (let p = 0; p < pulses; p++) {
      for (const enemy of allEnemies) {
        if (!enemy.alive) continue;
        if (distancePx(tower, enemy) <= stats.rangePx) {
          hitAny = true;
          const alreadySlowed = getCreepSlow(enemy) > 0;
          applySlow(enemy, slowAmt, slowDur);
          if (sapSkill && sapSkill.effectiveValue > 0) {
            enemy.armor = Math.max(0, enemy.armor - sapSkill.effectiveValue * 0.25);
          }
          const dmg = alreadySlowed && frostSkill
            ? tickDamage * (1 + frostSkill.effectiveValue)
            : tickDamage;
          applyDirectDamage(enemy, dmg, tower, stats, false, rng, callbacks, false, difficulty);
        }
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

  const trueSight = stats.accuracy >= 1.0;
  const relayLevel = tower.attackModifiers.long_range ?? 0;
  /** Opening Shot and Cross-Check, worked out before the hit lands. */
  const relayMult = (e: CombatEnemy, aimed: boolean) => {
    if (relayLevel <= 0) return 1;
    let mult = 1;
    const opening = getSlotSkillEval(tower, 'relay_opening', difficulty);
    if (opening && aimed) {
      const shots = (e.shotsBy ??= {})[tower.id] ?? 0;
      if (shots === 0) mult *= opening.effectiveValue;
      e.shotsBy[tower.id] = shots + 1;
    }
    const cross = getSlotSkillEval(tower, 'relay_cross_check', difficulty);
    if (cross) mult *= 1 + cross.effectiveValue * (Number(getCreepSlow(e) > 0) + Number(!!e.armorShred) + Number(e.dots.length > 0));
    return mult;
  };
  // Split Signal: weaker shots at the creeps furthest along the path. Each one rolls its own dodge and crit, and does not count for Opening Shot.
  const split = relayLevel > 0 ? getSlotSkillEval(tower, 'relay_split_signal', difficulty)?.effectiveValue ?? 0 : 0;
  if (split > 0) {
    const count = Math.floor(split) + (split % 1 > 0 && rng.chance(split % 1) ? 1 : 0);
    const left = (e: CombatEnemy) => e.totalPathLength - e.distanceTraveled;
    const others = allEnemies
      .filter((e) => e.alive && e !== primaryTarget && distancePx(tower, e) <= stats.rangePx)
      .sort((a, b) => left(a) - left(b))
      .slice(0, count);
    for (const e of others) {
      const hit = rollHit(getDodge(e), stats.accuracy, trueSight, rng);
      callbacks.onVfx({ kind: 'shot', from: { x: tower.x, y: tower.y }, to: { x: e.x, y: e.y }, color: hit ? 0xe2e8f0 : 0x94a3b8, ttl: 0.14, maxTtl: 0.14 });
      if (!hit) continue;
      const crit = rng.chance(Math.min(1, stats.critChance));
      const damage = stats.damage * (crit ? stats.critMultiplier : 1) * SPLIT_SIGNAL_DAMAGE * relayMult(e, false);
      applyDirectDamage(e, damage, tower, stats, crit, rng, callbacks, true, difficulty, allEnemies);
    }
  }

  const hitSuccess = rollHit(getDodge(primaryTarget), stats.accuracy, trueSight, rng);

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

  const brittleSkill = getSlotSkillEval(tower, 'shred_brittle_crit', difficulty);
  const effectiveCritChance = Math.min(
    1.0,
    stats.critChance + (brittleSkill && primaryTarget.armorShred ? brittleSkill.effectiveValue : 0),
  );
  const isCrit = rng.chance(effectiveCritChance);

  let primaryMult = 1.0;
  const overchargeSkill = getSlotSkillEval(tower, 'chain_overcharge', difficulty);
  const focusedCoreSkill = getSlotSkillEval(tower, 'splash_focused_core', difficulty);
  if (overchargeSkill) primaryMult += overchargeSkill.effectiveValue;
  if (focusedCoreSkill) primaryMult += focusedCoreSkill.effectiveValue;

  const fullHit = (isCrit ? stats.damage * stats.critMultiplier : stats.damage) * primaryMult;
  // Arc's Discharge moves damage from the first hit to the bounces.
  const discharge = chainLevel > 0 ? getSlotSkillEval(tower, 'chain_discharge', difficulty) : null;
  // Thermal's Heavy Shells moves damage from the direct hit to the blasts.
  const heavySkill = splashLevel > 0 ? getSlotSkillEval(tower, 'splash_heavy_shells', difficulty) : null;
  const hitBase = fullHit * (1 - (discharge?.drawback ?? 0) - (heavySkill?.drawback ?? 0));
  // Drill: Breakthrough and Fault Line depend on the creep's state, so they are worked out per creep hit.
  const executeSkill = pierceLevel > 0 ? getSlotSkillEval(tower, 'pierce_execute', difficulty) : null;
  const breachSkill = pierceLevel > 0 ? getSlotSkillEval(tower, 'pierce_breach', difficulty) : null;
  const railMult = (e: CombatEnemy) =>
    (1 + ((executeSkill?.effectiveValue ?? 1) - 1) * Math.max(0, 1 - e.hp / e.maxHp)) *
    (breachSkill && e.armorShred ? 1 + breachSkill.effectiveValue : 1);
  let rawHit = hitBase * railMult(primaryTarget) * relayMult(primaryTarget, true);
  // Deep Bore counts this tower's shots at each creep, so switching targets and coming back keeps the count.
  const marksSkill = pierceLevel > 0 ? getSlotSkillEval(tower, 'pierce_marksman', difficulty) : null;
  if (marksSkill) {
    const shots = (primaryTarget.shotsBy ??= {})[tower.id] ?? 0;
    rawHit *= 1 + marksSkill.effectiveValue * Math.min(MARKSMAN_MAX_SHOTS, shots);
    primaryTarget.shotsBy[tower.id] = shots + 1;
  }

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
    difficulty,
    allEnemies,
  );

  // 2. CHAIN modifier: bounces to furthest target within tower range measured from enemy hit
  if (chainLevel > 0) {
    const def = ATTACK_MODIFIERS.chain;
    const jumpSkill = getSlotSkillEval(tower, 'chain_jump_range', difficulty);
    const forkSkill = getSlotSkillEval(tower, 'chain_fork_chance', difficulty);
    const chargeSkill = getSlotSkillEval(tower, 'chain_static_charge', difficulty);
    const returnSkill = getSlotSkillEval(tower, 'chain_return_stroke', difficulty);
    const stunSkill = getSlotSkillEval(tower, 'chain_paralyse', difficulty);

    // Bounces (A6) and bounce damage (A7) are 1.5 and 0.75 before banners.
    // Whole bounces are guaranteed; the fraction is the chance of one more.
    const bounceValue = getSlotSkillEval(tower, 'chain_bounces', difficulty)?.effectiveValue ?? def.params.baseBounces ?? 1.5;
    const wholeBounces = Math.floor(bounceValue);
    const bounceCount = wholeBounces + (rng.chance(bounceValue - wholeBounces) ? 1 : 0);
    const bounceRatio = getSlotSkillEval(tower, 'chain_decay_reduction', difficulty)?.effectiveValue ?? def.params.bounceDamageRatio ?? 0.75;
    const jumpRangePx = stats.rangePx + (jumpSkill?.effectiveValue ?? 0) * HEX_SIZE * Math.sqrt(3);

    /** Charge and stun land on every creep the lightning hits, the first one included. */
    const shock = (e: CombatEnemy) => {
      if (chargeSkill && e.alive) e.charge = { damage: Math.max(e.charge?.damage ?? 0, stats.damage * chargeSkill.effectiveValue), remainingSec: CHARGE_SEC };
      if (stunSkill && rng.chance(stunSkill.effectiveValue)) applyStun(e);
    };
    shock(primaryTarget);

    const visited = new Set<string>([primaryTarget.id]);
    const chainPoints: Point2D[] = [
      { x: tower.x, y: tower.y },
      { x: primaryTarget.x, y: primaryTarget.y },
    ];

    let currentSource: Point2D = { x: primaryTarget.x, y: primaryTarget.y };
    let currentDamage = fullHit * (1 + (discharge?.effectiveValue ?? 0));
    let anyForked = false;

    for (let b = 0; b < bounceCount; b++) {
      currentDamage *= bounceRatio;
      const candidates = allEnemies
        .filter(
          (e) =>
            e.alive &&
            !visited.has(e.id) &&
            distancePx(currentSource, e) <= jumpRangePx,
        )
        .sort((a, c) => distancePx(currentSource, c) - distancePx(currentSource, a));

      if (candidates.length === 0) {
        // Return Stroke: nothing new in reach, so the lightning strikes the first creep once more.
        if (returnSkill && primaryTarget.alive) {
          applyDirectDamage(primaryTarget, rawHit * returnSkill.effectiveValue, tower, stats, false, rng, callbacks, true, difficulty);
          chainPoints.push({ x: primaryTarget.x, y: primaryTarget.y });
        }
        break;
      }

      const doFork = forkSkill ? rng.chance(forkSkill.effectiveValue) : false;
      if (doFork) anyForked = true;
      const targetsThisBounce = doFork ? candidates.slice(0, 2) : [candidates[0]];
      for (const nextTarget of targetsThisBounce) {
        visited.add(nextTarget.id);
        shock(nextTarget);
        applyDirectDamage(nextTarget, currentDamage, tower, stats, false, rng, callbacks, true, difficulty);
        if (doFork && targetsThisBounce.length > 1 && nextTarget !== targetsThisBounce[0]) {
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
      forked: anyForked,
    });
  }

  // 3. PENETRATION modifier
  if (pierceLevel > 0) {
    const def = ATTACK_MODIFIERS.penetration;
    const overrunSkill = getSlotSkillEval(tower, 'pierce_overrun', difficulty);
    const spinSkill = getSlotSkillEval(tower, 'pierce_overpen', difficulty);
    const slugSkill = getSlotSkillEval(tower, 'pierce_heavy_slug', difficulty);

    // Whole pierces are guaranteed; the fraction is the chance of one more.
    const pierces = 1 + (getSlotSkillEval(tower, 'pierce_count', difficulty)?.effectiveValue ?? 0) - (slugSkill ? HEAVY_SLUG_PIERCE_LOSS : 0);
    const maxPierces = pierces > 0 ? Math.floor(pierces + 1e-9) + (rng.chance(pierces % 1) ? 1 : 0) : 0;
    const pierceRatio = getSlotSkillEval(tower, 'pierce_decay_reduction', difficulty)?.effectiveValue ?? def.params.pierceDamageRatio ?? 0.5;

    if (slugSkill && primaryTarget.alive) applyKnockback(primaryTarget, slugSkill.effectiveValue);

    const dx = primaryTarget.x - tower.x;
    const dy = primaryTarget.y - tower.y;
    const len = Math.hypot(dx, dy) || 1;
    const dirX = dx / len;
    const dirY = dy / len;

    const hitSet = new Set<string>([primaryTarget.id]);
    let lastPos: Point2D = { x: primaryTarget.x, y: primaryTarget.y };
    const searchRange = stats.rangePx * (def.params.pierceRangeRatio ?? 0.5);
    let pierceDmg = hitBase;
    let endPos: Point2D = {
      x: primaryTarget.x + dirX * searchRange,
      y: primaryTarget.y + dirY * searchRange,
    };

    // Overrun: what a kill leaves over goes on to the next creep in line, even past the last pierce.
    const leftover = (e: CombatEnemy, killed: boolean) => (overrunSkill && killed ? (e.overkill ?? 0) * overrunSkill.effectiveValue : 0);
    let carried = leftover(primaryTarget, primaryKilled);
    let pierced = 0;

    for (let p = 0; p < maxPierces || carried > 0.01; p++) {
      let bestCandidate: CombatEnemy | null = null;
      let bestProj = Infinity;

      for (const e of allEnemies) {
        if (!e.alive || hitSet.has(e.id)) continue;
        const rx = e.x - lastPos.x;
        const ry = e.y - lastPos.y;
        const proj = rx * dirX + ry * dirY;
        if (proj <= 4 || proj > searchRange) continue;
        const perp = Math.abs(rx * -dirY + ry * dirX);
        if (perp <= COMBAT_CONFIG.pierceCorridorHalfWidthPx && proj < bestProj) {
          bestProj = proj;
          bestCandidate = e;
        }
      }

      if (!bestCandidate) break;
      hitSet.add(bestCandidate.id);
      pierced += 1;
      pierceDmg = p < maxPierces ? pierceDmg * pierceRatio : 0;
      const killed = applyDirectDamage(bestCandidate, pierceDmg * railMult(bestCandidate) + carried, tower, stats, false, rng, callbacks, true, difficulty);
      carried = leftover(bestCandidate, killed);
      lastPos = { x: bestCandidate.x, y: bestCandidate.y };
      endPos = lastPos;
    }

    if (spinSkill && pierced > 0) {
      tower.spin = { stacks: Math.min(SPIN_CONFIG.maxStacks, (tower.spin?.stacks ?? 0) + pierced), remainingSec: SPIN_CONFIG.durationSec };
    }

    callbacks.onVfx({
      kind: 'penetration',
      from: { x: tower.x, y: tower.y },
      to: endPos,
      color: def.color,
      ttl: 0.22,
      maxTtl: 0.22,
    });
  }

  // 4. SPLASH modifier
  if (splashLevel > 0) {
    const def = ATTACK_MODIFIERS.splash;
    const radiusSkill = getSlotSkillEval(tower, 'splash_radius', difficulty);
    const concussSkill = getSlotSkillEval(tower, 'splash_concussion_slow', difficulty);
    const payloadSkill = getSlotSkillEval(tower, 'splash_damage_ratio', difficulty);
    const clusterSkill = getSlotSkillEval(tower, 'splash_cluster_bombs', difficulty);
    const volatileSkill = getSlotSkillEval(tower, 'splash_volatile_kills', difficulty);

    const radiusHex = (def.params.splashRadiusHex ?? 1.0) + (radiusSkill?.effectiveValue ?? 0);
    const radiusPx = radiusHex * HEX_SIZE * Math.sqrt(3);
    const baseSplashDmg = fullHit * (def.params.splashDamageRatio ?? 0.5) * (payloadSkill?.effectiveValue ?? 1) * (1 + (heavySkill?.effectiveValue ?? 0));
    const density = 0.5;
    const detonation = volatileSkill?.effectiveValue ?? 0;
    if (primaryTarget.alive && concussSkill) applySlow(primaryTarget, concussSkill.effectiveValue, concussSkill.second ?? 1);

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
      detonation,
      difficulty,
    );

    // Whole blasts are guaranteed; the fraction is the chance of one more.
    const clusters = clusterSkill?.effectiveValue ?? 0;
    const extraClusters = Math.floor(clusters) + (rng.chance(clusters % 1) ? 1 : 0);
    for (let c = 0; c < extraClusters; c++) {
      triggerSplash(
        { x: primaryTarget.x + (c % 2 === 0 ? 18 : -18), y: primaryTarget.y + 12 },
        radiusPx * 0.65,
        baseSplashDmg * 0.55,
        density,
        primaryTarget.id,
        tower,
        stats,
        allEnemies,
        rng,
        callbacks,
        0,
        difficulty,
      );
    }

    if (primaryKilled && detonation > 0) {
      triggerSplash(
        { x: primaryTarget.x, y: primaryTarget.y },
        radiusPx,
        baseSplashDmg * detonation,
        density,
        primaryTarget.id,
        tower,
        stats,
        allEnemies,
        rng,
        callbacks,
        0,
        difficulty,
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
  /** Share of the blast damage a creep killed by it explodes for (0 = none). */
  detonation: number,
  difficulty: DifficultyConfig = DIFFICULTY_PRESETS.standard,
): void {
  callbacks.onVfx({
    kind: 'splash',
    center,
    radiusPx,
    color: ATTACK_MODIFIERS.splash.color,
    ttl: 0.26,
    maxTtl: 0.26,
  });

  const concussSkill = getSlotSkillEval(tower, 'splash_concussion_slow', difficulty);
  const shockSkill = getSlotSkillEval(tower, 'splash_shockwave', difficulty);

  const killedBySplash: CombatEnemy[] = [];
  for (const e of allEnemies) {
    if (!e.alive || e.id === excludeId) continue;
    const d = distancePx(center, e);
    if (d <= radiusPx) {
      const normalized = d / Math.max(1, radiusPx);
      const falloff = 1 - (1 - density) * normalized * COMBAT_CONFIG.splashFalloffScale;
      // The slow lands first, so Shockwave works with this tower's own Concussion.
      if (concussSkill) applySlow(e, concussSkill.effectiveValue, concussSkill.second ?? 1);
      const slowBonus = shockSkill && getCreepSlow(e) > 0 ? 1 + shockSkill.effectiveValue : 1;
      const killed = applyDirectDamage(
        e,
        baseDamage * falloff * slowBonus,
        tower,
        stats,
        false,
        rng,
        callbacks,
        true,
        difficulty,
      );
      if (killed) killedBySplash.push(e);
    }
  }

  if (detonation > 0) {
    for (const dead of killedBySplash) {
      triggerSplash(
        { x: dead.x, y: dead.y },
        radiusPx,
        baseDamage * detonation,
        density,
        dead.id,
        tower,
        stats,
        allEnemies,
        rng,
        callbacks,
        0,
        difficulty,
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
  rng: SeededRng,
  callbacks: CombatCallbacks,
  applyOnHitEffects: boolean,
  difficulty: DifficultyConfig = DIFFICULTY_PRESETS.standard,
  /** Every creep on the board, for hits that spread (Fracture Spray). */
  allEnemies: CombatEnemy[] = [],
): boolean {
  if (!enemy.alive) return false;

  // Armor Reduction applies before/on hit
  const shredLevel = tower.attackModifiers.armor_reduction ?? 0;
  if (applyOnHitEffects && shredLevel > 0) {
    const { params } = ATTACK_MODIFIERS.armor_reduction;
    const skill = (id: SkillEffectKey) => getSlotSkillEval(tower, id, difficulty);
    const corrosion = skill('shred_corrosion');
    const spray = skill('shred_splash_fracture');
    const shred: ActiveArmorShred = {
      stacks: 1,
      stripPerStack: skill('shred_strip_amount')?.effectiveValue ?? params.armorStripPerHit ?? 5,
      maxStacks: (params.armorMaxStacks ?? 5) + (skill('shred_max_stacks')?.wholeSteps ?? 0),
      remainingSec: (skill('shred_duration')?.effectiveValue ?? params.armorStripDurationSec ?? 4) * (1 - (corrosion?.drawback ?? 0)),
      vuln: skill('shred_vuln_amp')?.effectiveValue ?? 0,
      slowPerStack: skill('shred_cripple_slow')?.effectiveValue ?? 0,
    };
    // Corrosion only eats the armor of the creep that is hit.
    if (corrosion) enemy.armor = Math.max(0, enemy.armor - corrosion.effectiveValue);
    addShred(enemy, shred);
    if (spray) {
      const reach = spray.effectiveValue * HEX_SIZE * Math.sqrt(3);
      for (const near of allEnemies) if (near !== enemy && near.alive && distancePx(near, enemy) <= reach) addShred(near, shred);
    }
  }

  // Every Relay hit marks the creep. The mark does nothing until a banner gives it an effect.
  if (applyOnHitEffects && (tower.attackModifiers.long_range ?? 0) > 0) {
    const skill = (id: SkillEffectKey) => getSlotSkillEval(tower, id, difficulty);
    const spook = skill('relay_spook');
    applyMark(enemy, {
      remainingSec: skill('relay_long_signal')?.effectiveValue ?? ATTACK_MODIFIERS.long_range.params.markDurationSec ?? 2,
      vuln: skill('relay_mark')?.effectiveValue ?? 0,
      spook: spook?.effectiveValue ?? 0,
      haste: spook?.drawback ?? 0,
      dodgeLoss: skill('relay_tracer')?.effectiveValue ?? 0,
    });
    const jam = skill('relay_jammer');
    if (jam) applyJam(enemy, Math.min(jam.effectiveValue, JAM_CONFIG.maxShotShare / Math.max(0.01, stats.attackSpeed)));
  }

  const sabotSkill = getSlotSkillEval(tower, 'pierce_armor_ignore', difficulty);
  // Drill ignores half of armor. Corruption then ignores a share of the rest.
  const drillIgnores = (tower.attackModifiers.penetration ?? 0) > 0 ? ATTACK_MODIFIERS.penetration.params.armorIgnoreRatio ?? 0 : 0;
  const armorIgnored = 1 - (1 - drillIgnores) * (1 - Math.min(1, (stats.corruption ?? 0) + (sabotSkill?.effectiveValue ?? 0)));

  const afterArmor = calculateMitigatedDamage(rawDamage, getBurnedArmor(enemy), false, enemy.armorShred, armorIgnored, getExtraDamage(enemy));
  let finalDamage = afterArmor;

  // Nonce stacking (Nonce pool): consecutive hits on one target ramp up.
  if (applyOnHitEffects && poolHasNonce(tower.poolTypes)) {
    if (tower.nonceTargetId === enemy.id) tower.nonceStacks = Math.min(10, (tower.nonceStacks ?? 0) + 1);
    else {
      tower.nonceTargetId = enemy.id;
      tower.nonceStacks = 0;
    }
    finalDamage *= 1 + (tower.nonceStacks ?? 0) * (ATTACK_MODIFIERS.stacking_damage.params.stackingBonusPerHit ?? 0.08);
  }

  // Relay far shot: bonus damage per hex between tower and target.
  const farSkill = getSlotSkillEval(tower, 'relay_far_shot', difficulty);
  if (farSkill && farSkill.effectiveValue > 0) {
    const hexes = distancePx(tower, enemy) / (HEX_SIZE * Math.sqrt(3));
    finalDamage *= 1 + farSkill.effectiveValue * hexes;
  }

  // Flashpoint burst if re-hitting burning target
  const flashSkill = getSlotSkillEval(tower, 'dot_volatile_pop', difficulty);
  if (applyOnHitEffects && flashSkill && enemy.dots.length > 0) {
    finalDamage *= 1 + flashSkill.effectiveValue;
  }

  // Splinter: harder hits once shred has taken all the armor, or when there was none.
  const splinter = getSlotSkillEval(tower, 'shred_splinter', difficulty);
  if (splinter && getBurnedArmor(enemy) <= (enemy.armorShred ? enemy.armorShred.stacks * enemy.armorShred.stripPerStack : 0)) {
    finalDamage *= 1 + splinter.effectiveValue;
  }

  // Burns start from the hit before armor; armor counts once, on the burn itself.
  const burnFrom = afterArmor > 0 ? rawDamage * (finalDamage / afterArmor) : 0;

  // Static Charge: a hit from another type of tower sets it off.
  if (applyOnHitEffects && enemy.charge && !(tower.attackModifiers.chain ?? 0)) {
    finalDamage += calculateMitigatedDamage(enemy.charge.damage, getBurnedArmor(enemy), false, enemy.armorShred, 0, getExtraDamage(enemy));
    enemy.charge = null;
    callbacks.onVfx({ kind: 'chain', points: [{ x: enemy.x - 9, y: enemy.y - 9 }, { x: enemy.x + 3, y: enemy.y - 2 }, { x: enemy.x - 3, y: enemy.y + 2 }, { x: enemy.x + 9, y: enemy.y + 9 }], color: ATTACK_MODIFIERS.chain.color, ttl: 0.2, maxTtl: 0.2, forked: false });
  }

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

  // DoT modifier (or afterburn)
  const dotLevel = tower.attackModifiers.dot ?? 0;
  const afterburnSkill = getSlotSkillEval(tower, 'splash_afterburn', difficulty);
  if (applyOnHitEffects && (dotLevel > 0 || afterburnSkill)) {
    const def = ATTACK_MODIFIERS.dot;
    const powerSkill = getSlotSkillEval(tower, 'dot_burn_power', difficulty);
    const flashFire = getSlotSkillEval(tower, 'dot_flash_fire', difficulty);
    const pct =
      (dotLevel > 0 ? def.params.dotPercentPerSec ?? 0.4 : 0) * (powerSkill?.effectiveValue ?? 1) * (1 + (flashFire?.effectiveValue ?? 0)) +
      (afterburnSkill?.effectiveValue ?? 0);

    if (pct > 0) {
      const spreadSkill = getSlotSkillEval(tower, 'dot_spread_radius', difficulty);
      const duration =
        ((def.params.dotDurationSec ?? 3.0) + (getSlotSkillEval(tower, 'dot_duration', difficulty)?.effectiveValue ?? 0)) *
        (1 - (flashFire?.drawback ?? 0));
      const spreadHex = spreadSkill ? (def.params.dotSpreadRadiusHex ?? 1.6) + spreadSkill.effectiveValue : 0;
      const extraBurns = getSlotSkillEval(tower, 'dot_stack_cap', difficulty)?.effectiveValue ?? 0;
      const stackBoosts = extraBurns > 0 ? tower.slots?.find((s) => s.entryId === 'dot_stack_cap')?.boostTotal ?? 0 : 0;
      applyBurn(
        enemy,
        {
          damagePerSec: Math.max(1, burnFrom * pct),
          remainingSec: duration,
          spreadRadiusPx: spreadHex * HEX_SIZE * Math.sqrt(3),
          sourceTowerId: tower.id,
          growth: getSlotSkillEval(tower, 'dot_smolder_tick', difficulty)?.effectiveValue ?? 0,
          catchBonus: Math.min(BURN_CONFIG.maxCaughtBonus, stackBoosts),
          armorLoss: getSlotSkillEval(tower, 'dot_armor_pierce', difficulty)?.effectiveValue ?? 0,
        },
        1 + Math.floor(extraBurns + 1e-9) + (extraBurns % 1 > 0 && rng.chance(extraBurns % 1) ? 1 : 0),
      );
    }
  }

  if (enemy.hp <= 0) {
    enemy.overkill = finalDamage > 0 ? rawDamage * (-enemy.hp / finalDamage) : 0;
    enemy.hp = 0;
    enemy.alive = false;
    tower.kills += 1;
    callbacks.onEnemyKilled(enemy, tower, stats.bountyMultiplier);
    return true;
  }

  return false;
}

export function applyVulnerability(enemy: CombatEnemy, amount: number, durationSec: number): void {
  if (!enemy.vuln || enemy.vuln.remainingSec <= 0) enemy.vuln = { amount, remainingSec: durationSec };
  else {
    enemy.vuln.amount = Math.max(enemy.vuln.amount, amount);
    enemy.vuln.remainingSec = Math.max(enemy.vuln.remainingSec, durationSec);
  }
}

/**
 * Pulses a pool's creep aura (Latency, Inferno, Acid, Static) on creeps in range.
 * Support auras (Pure, Beacon) are applied through tower stats instead.
 * Returns true if any creep was in range.
 */
export function resolvePoolAura(
  tower: CombatTower,
  stats: TowerEffectiveStats,
  allEnemies: CombatEnemy[],
  rng: SeededRng,
  callbacks: CombatCallbacks,
  difficulty: DifficultyConfig = DIFFICULTY_PRESETS.standard,
): boolean {
  const aura = getPoolAura(tower.poolTypes);
  if (!aura || aura === 'pure' || aura === 'beacon') return false;
  const cfg = POOL_AURA_CONFIG;
  let hit = false;
  for (const enemy of allEnemies) {
    if (!enemy.alive || distancePx(tower, enemy) > stats.rangePx) continue;
    hit = true;
    if (aura === 'latency') applySlow(enemy, cfg.latencySlow, cfg.pulseSec + 0.2);
    else if (aura === 'acid') enemy.armor = Math.max(0, enemy.armor - cfg.acidArmorPerPulse);
    else if (aura === 'static') applyVulnerability(enemy, cfg.staticVulnerability, cfg.pulseSec + 0.2);
    else if (aura === 'inferno') {
      applyDirectDamage(enemy, stats.damage * cfg.infernoDamageRatio, tower, stats, false, rng, callbacks, false, difficulty);
    }
  }
  if (hit) {
    const color = aura === 'latency' ? 0x7dd3fc : aura === 'inferno' ? 0xf97316 : aura === 'acid' ? 0x84cc16 : 0xfacc15;
    callbacks.onVfx({ kind: 'aura', center: { x: tower.x, y: tower.y }, radiusPx: stats.rangePx, color, ttl: 0.3, maxTtl: 0.3 });
  }
  return hit;
}
