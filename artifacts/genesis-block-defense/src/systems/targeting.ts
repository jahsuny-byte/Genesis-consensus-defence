import { HEX_SIZE } from '@/core/hex';
import { BASE_TOWER_CONFIG, type TargetingPriority } from '@/data/towers';
import { type AttackModifierId } from '@/data/modifiers';
import {
  DIFFICULTY_PRESETS,
  type DifficultyConfig,
  type GenericStatId,
  type SkillEffectKey,
} from '@/data/bannerRules';
import type { AutoPickFallback } from '@/data/banners';
import { COMBAT_CONFIG } from '@/data/simulation';
import { evaluateGenericStat, evaluateTowerSkill } from './bannerSystem';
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
  energyBudget: number;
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
  const slot = tower.slots?.find((s) => s.kind === 'stat' && s.entryId === statId);
  return slot ? slot.boostTotal : 0;
}

function getSkillEffect(
  tower: CombatTower,
  skillId: SkillEffectKey,
  difficulty: DifficultyConfig,
): number {
  const slot = tower.slots?.find((s) => s.kind === 'skill' && s.entryId === skillId);
  if (!slot) return 0;
  return evaluateTowerSkill(skillId, slot.boostTotal, difficulty).effectiveValue;
}

export function computeTowerStats(
  tower: CombatTower,
  regulatorSlowed: boolean = false,
  difficulty: DifficultyConfig = DIFFICULTY_PRESETS.standard,
): TowerEffectiveStats {
  let damage = evaluateGenericStat('damage', getStatBoost(tower, 'damage'), difficulty).effectiveValue;
  const lineDmg = getSkillEffect(tower, 'pierce_line_damage', difficulty);
  const searingDmg = getSkillEffect(tower, 'dot_searing_amp', difficulty);
  const sunderDmg = getSkillEffect(tower, 'shred_sunder_dmg', difficulty);
  damage *= 1 + lineDmg + searingDmg + sunderDmg;

  let attackSpeed = evaluateGenericStat('attack_speed', getStatBoost(tower, 'attack_speed'), difficulty).effectiveValue;
  const surgeSpd = getSkillEffect(tower, 'chain_surge_speed', difficulty);
  const tempoSpd = getSkillEffect(tower, 'aura_harmonic_haste', difficulty);
  attackSpeed *= 1 + surgeSpd + tempoSpd;
  const spdCap = difficulty.statCapOverrides.attack_speed ?? 5.0;
  attackSpeed = Math.min(spdCap, attackSpeed);
  if (regulatorSlowed) {
    attackSpeed *= COMBAT_CONFIG.regulatorSlowMultiplier;
  }

  let rangeHex = evaluateGenericStat('range', getStatBoost(tower, 'range'), difficulty).effectiveValue;
  rangeHex += getSkillEffect(tower, 'pierce_velocity', difficulty);
  rangeHex += getSkillEffect(tower, 'aura_wide_field', difficulty);
  const rngCap = difficulty.statCapOverrides.range ?? 8.0;
  rangeHex = Math.min(rngCap, rangeHex);

  const accuracy = evaluateGenericStat('accuracy', getStatBoost(tower, 'accuracy'), difficulty).effectiveValue;
  const critChance = evaluateGenericStat('crit_chance', getStatBoost(tower, 'crit_chance'), difficulty).effectiveValue;
  let critMultiplier = evaluateGenericStat('crit_damage', getStatBoost(tower, 'crit_damage'), difficulty).effectiveValue;
  critMultiplier += getSkillEffect(tower, 'pierce_shatter_crit', difficulty);

  const effReduction = evaluateGenericStat('energy_efficiency', getStatBoost(tower, 'energy_efficiency'), difficulty).effectiveValue;
  const energyCostMultiplier = Math.max(COMBAT_CONFIG.minEnergyCostMultiplier, 1 - effReduction);

  let bountyMultiplier = evaluateGenericStat('bounty', getStatBoost(tower, 'bounty'), difficulty).effectiveValue;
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
    energyCostMultiplier,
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
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-chain',
      name: 'All Chain Towers',
      isSmartGroup: true,
      smartModifierKey: 'chain',
      targetingPriority: 'first',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-penetration',
      name: 'All Pierce Towers',
      isSmartGroup: true,
      smartModifierKey: 'penetration',
      targetingPriority: 'first',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-splash',
      name: 'All Splash Towers',
      isSmartGroup: true,
      smartModifierKey: 'splash',
      targetingPriority: 'strongest',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-aura',
      name: 'All Aura Towers',
      isSmartGroup: true,
      smartModifierKey: 'aura',
      targetingPriority: 'first',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-dot',
      name: 'All DoT Towers',
      isSmartGroup: true,
      smartModifierKey: 'dot',
      targetingPriority: 'strongest',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
      priorityList: [],
      autoPickFallback: 'ask',
    },
    {
      id: 'smart-armor_reduction',
      name: 'All Shred Towers',
      isSmartGroup: true,
      smartModifierKey: 'armor_reduction',
      targetingPriority: 'most_armored',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
      priorityList: [],
      autoPickFallback: 'ask',
    },
  ];
}
