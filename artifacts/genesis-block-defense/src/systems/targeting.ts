import { RETIRED_GENERIC_STATS, isSkillRetired } from '@/data/bannerRules';
import { HEX_SIZE } from '@/core/hex';
import { BASE_TOWER_CONFIG, type TargetingPriority, getTowerStatPercents } from '@/data/towers';
import { ATTACK_MODIFIERS, type AttackModifierId } from '@/data/modifiers';
import { MERGE_CONFIG } from '@/data/pools';
import {
  DIFFICULTY_PRESETS,
  type DifficultyConfig,
  type GenericStatId,
  type SkillEffectKey,
} from '@/data/bannerRules';
import type { AutoPickFallback } from '@/data/banners';
import { COMBAT_CONFIG } from '@/data/simulation';
import { evaluateGenericStat, evaluateTowerSkill, getCritMultiplier, getWorkingSlots } from './bannerSystem';
import {
  distancePx,
  type CombatEnemy,
  type CombatTower,
  type TowerEffectiveStats,
} from './combat';

export interface TowerGroupRule {
  id: string;
  name: string;
  isSmartGroup: boolean;
  /** For smart groups, matches all towers with this primary attack modifier (or 'base' for unmodified). */
  smartModifierKey?: AttackModifierId | 'base';
  targetingPriority: TargetingPriority;
  /** Optional priority list copied from a tower to sync across the group */
  priorityList: string[];
  autoPickFallback: AutoPickFallback;
}

export function getPrimaryModifierKey(tower: CombatTower): AttackModifierId | 'base' {
  if (tower.towerType) return tower.towerType;
  let bestKey: AttackModifierId | 'base' = 'base';
  let bestLvl = 0;
  for (const [k, lvl] of Object.entries(tower.attackModifiers)) {
    if ((lvl ?? 0) > bestLvl) {
      bestLvl = lvl ?? 0;
      bestKey = k as AttackModifierId;
    }
  }
  return bestKey;
}

function getStatBoost(tower: CombatTower, statId: GenericStatId): number {
  if (RETIRED_GENERIC_STATS.includes(statId)) return 0;
  const slot = getWorkingSlots(tower).find((s) => s.kind === 'stat' && s.entryId === statId);
  return slot ? slot.boostTotal : 0;
}

function getSkillEffect(
  tower: CombatTower,
  skillId: SkillEffectKey,
  difficulty: DifficultyConfig,
): number {
  const slot = getWorkingSlots(tower).find((s) => s.kind === 'skill' && s.entryId === skillId);
  if (!slot || isSkillRetired(skillId)) return 0;
  return evaluateTowerSkill(skillId, slot.boostTotal, difficulty).effectiveValue;
}

/** Bonuses a tower receives from nearby support auras (Pure and Beacon pools). */
export interface TowerSupport {
  damageBonus: number;
  speedBonus: number;
  rangeBonus: number;
}

export function computeTowerStats(
  tower: CombatTower,
  regulatorSlowed: boolean = false,
  difficulty: DifficultyConfig = DIFFICULTY_PRESETS.standard,
  support?: TowerSupport | null,
): TowerEffectiveStats {
  const isPool = !!tower.poolTypes && tower.poolTypes.length >= 2;
  const pct = getTowerStatPercents(Object.keys(tower.attackModifiers)[0], tower.tier);
  let damage = evaluateGenericStat('damage', getStatBoost(tower, 'damage'), difficulty).effectiveValue;
  const lineDmg = getSkillEffect(tower, 'pierce_line_damage', difficulty);
  const searingDmg = getSkillEffect(tower, 'dot_searing_amp', difficulty);
  const sunderDmg = getSkillEffect(tower, 'shred_sunder_dmg', difficulty);
  damage *= 1 + lineDmg + searingDmg + sunderDmg;
  if (isPool) damage *= MERGE_CONFIG.poolDamageMult;
  damage *= pct.damage / 100;
  if (support) damage *= 1 + support.damageBonus;

  let attackSpeed = evaluateGenericStat('attack_speed', getStatBoost(tower, 'attack_speed'), difficulty).effectiveValue;
  const surgeSpd = getSkillEffect(tower, 'chain_surge_speed', difficulty);
  const tempoSpd = getSkillEffect(tower, 'aura_harmonic_haste', difficulty);
  attackSpeed *= 1 + surgeSpd + tempoSpd + getSkillEffect(tower, 'relay_cadence', difficulty);
  if (isPool) attackSpeed *= MERGE_CONFIG.poolSpeedMult;
  attackSpeed *= pct.attackSpeed / 100;
  if (support) attackSpeed *= 1 + support.speedBonus;
  // Drill's Hammer Drill pays for its knockback with slower shots.
  const slug = getWorkingSlots(tower).find((s) => s.entryId === 'pierce_heavy_slug');
  if (slug) attackSpeed *= 1 - (evaluateTowerSkill('pierce_heavy_slug', slug.boostTotal, difficulty).drawback ?? 0);
  // Drill's Spin-Up: faster for every creep it pierced lately.
  const spin = tower.spin ? getWorkingSlots(tower).find((s) => s.entryId === 'pierce_overpen') : undefined;
  if (spin) attackSpeed *= 1 + evaluateTowerSkill('pierce_overpen', spin.boostTotal, difficulty).effectiveValue * tower.spin!.stacks;
  const spdCap = difficulty.statCapOverrides.attack_speed ?? 5.0;
  attackSpeed = Math.min(spdCap, attackSpeed);
  if (regulatorSlowed) {
    attackSpeed *= COMBAT_CONFIG.regulatorSlowMultiplier;
  }

  let rangeHex = evaluateGenericStat('range', getStatBoost(tower, 'range'), difficulty).effectiveValue;
  rangeHex += BASE_TOWER_CONFIG.baseRangeHex * (pct.range / 100 - 1);
  rangeHex += getSkillEffect(tower, 'pierce_velocity', difficulty);
  rangeHex += getSkillEffect(tower, 'aura_wide_field', difficulty);
  rangeHex += getSkillEffect(tower, 'relay_reach', difficulty);
  if (support) rangeHex += support.rangeBonus;
  const rngCap = difficulty.statCapOverrides.range ?? 8.0;
  rangeHex = Math.min(rngCap, rangeHex);

  const accuracy = evaluateGenericStat('accuracy', getStatBoost(tower, 'accuracy'), difficulty).effectiveValue + BASE_TOWER_CONFIG.baseAccuracy * (pct.accuracy / 100 - 1);
  const critChance = evaluateGenericStat('crit', getStatBoost(tower, 'crit'), difficulty).effectiveValue + BASE_TOWER_CONFIG.baseCritChance * (pct.crit / 100 - 1);
  let critMultiplier = getCritMultiplier(getStatBoost(tower, 'crit'));
  critMultiplier += (BASE_TOWER_CONFIG.baseCritMultiplier - 1) * (pct.crit / 100 - 1);
  const corruption = evaluateGenericStat('corruption', getStatBoost(tower, 'corruption'), difficulty).effectiveValue;
  const hashEfficiency = evaluateGenericStat('hash_efficiency', getStatBoost(tower, 'hash_efficiency'), difficulty).effectiveValue;
  critMultiplier += getSkillEffect(tower, 'pierce_shatter_crit', difficulty);

  let bountyMultiplier = 1;
  bountyMultiplier += getSkillEffect(tower, 'aura_drain_bounty', difficulty);
  bountyMultiplier += getSkillEffect(tower, 'dot_ember_bounty', difficulty);
  bountyMultiplier += getSkillEffect(tower, 'shred_breach_bounty', difficulty);

  return {
    damage,
    attackSpeed,
    rangeHex,
    rangePx: rangeHex * HEX_SIZE * Math.sqrt(3),
    accuracy,
    critChance,
    critMultiplier,
    bountyMultiplier,
    corruption,
    hashEfficiency,
  };
}

export function selectTarget(
  tower: CombatTower,
  rangePx: number,
  enemies: CombatEnemy[],
  priority: TargetingPriority,
): CombatEnemy | null {
  const inRange = enemies.filter(
    (e) => e.alive && distancePx(tower, e) <= rangePx,
  );
  if (inRange.length === 0) return null;

  const clusterRadiusPx = COMBAT_CONFIG.clusterGroupRadiusHex * HEX_SIZE * Math.sqrt(3);
  const groupCount = (target: CombatEnemy): number => {
    let count = 0;
    for (const e of enemies) {
      if (e.alive && distancePx(target, e) <= clusterRadiusPx) {
        count++;
      }
    }
    return count;
  };

  inRange.sort((a, b) => {
    switch (priority) {
      case 'first': {
        const remA = a.totalPathLength - a.distanceTraveled;
        const remB = b.totalPathLength - b.distanceTraveled;
        return remA - remB;
      }
      case 'strongest':
        return b.hp - a.hp;
      case 'weakest':
        return a.hp - b.hp;
      case 'fastest':
        return b.baseSpeed - a.baseSpeed;
      case 'most_armored':
        return b.armor - a.armor;
      case 'largest_group': {
        const diff = groupCount(b) - groupCount(a);
        if (diff !== 0) return diff;
        return (a.totalPathLength - a.distanceTraveled) - (b.totalPathLength - b.distanceTraveled);
      }
      default:
        return 0;
    }
  });

  return inRange[0];
}

export function createDefaultGroups(): TowerGroupRule[] {
  return [
    {
      id: 'smart-base',
      name: 'All Base Turrets',
      isSmartGroup: true,
      smartModifierKey: 'base',
      targetingPriority: 'first',
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-chain',
      name: 'All Arc Rigs',
      isSmartGroup: true,
      smartModifierKey: 'chain',
      targetingPriority: 'first',
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-penetration',
      name: 'All Drill Rigs',
      isSmartGroup: true,
      smartModifierKey: 'penetration',
      targetingPriority: 'first',
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-splash',
      name: 'All Thermal Rigs',
      isSmartGroup: true,
      smartModifierKey: 'splash',
      targetingPriority: 'strongest',
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-long_range',
      name: 'All Relay Rigs',
      isSmartGroup: true,
      smartModifierKey: 'long_range',
      targetingPriority: 'strongest',
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-dot',
      name: 'All Burn Rigs',
      isSmartGroup: true,
      smartModifierKey: 'dot',
      targetingPriority: 'strongest',
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-armor_reduction',
      name: 'All Shred Rigs',
      isSmartGroup: true,
      smartModifierKey: 'armor_reduction',
      targetingPriority: 'most_armored',
      priorityList: [],
      autoPickFallback: 'ask',
    },
  ];
}
