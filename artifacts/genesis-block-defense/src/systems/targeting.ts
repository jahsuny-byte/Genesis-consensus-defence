import { HEX_SIZE } from '@/core/hex';
import { BASE_TOWER_CONFIG, type TargetingPriority } from '@/data/towers';
import {
  ATTACK_MODIFIERS,
  STAT_MODIFIERS,
  type AttackModifierId,
} from '@/data/modifiers';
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
}

export function getPrimaryModifierKey(tower: CombatTower): AttackModifierId | 'base' {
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

export function computeTowerStats(
  tower: CombatTower,
  regulatorSlowed: boolean = false,
): TowerEffectiveStats {
  const dmgLvl = tower.statModifiers.damage ?? 0;
  const spdLvl = tower.statModifiers.attack_speed ?? 0;
  const rngLvl = tower.statModifiers.range ?? 0;
  const accLvl = tower.statModifiers.accuracy ?? 0;
  const critLvl = tower.statModifiers.crit ?? 0;
  const effLvl = tower.statModifiers.energy_efficiency ?? 0;
  const bntLvl = tower.statModifiers.bounty ?? 0;

  let damage =
    BASE_TOWER_CONFIG.baseDamage *
    (1 + dmgLvl * STAT_MODIFIERS.damage.perLevelValue);
  if (dmgLvl >= STAT_MODIFIERS.damage.maxLevel) {
    damage *= 1.35;
  }

  let attackSpeed =
    BASE_TOWER_CONFIG.baseAttackSpeed *
    (1 + spdLvl * STAT_MODIFIERS.attack_speed.perLevelValue);
  if (spdLvl >= STAT_MODIFIERS.attack_speed.maxLevel) {
    attackSpeed *= 1.25;
  }
  if (regulatorSlowed) {
    attackSpeed *= 0.8;
  }

  let rangeHex =
    BASE_TOWER_CONFIG.baseRangeHex *
    (1 + rngLvl * STAT_MODIFIERS.range.perLevelValue);
  if (rngLvl >= STAT_MODIFIERS.range.maxLevel) {
    rangeHex += 1.0;
  }
  // Stub hook for long_range modifier
  const lrLvl = tower.attackModifiers.long_range ?? 0;
  if (lrLvl > 0) {
    rangeHex += lrLvl * (ATTACK_MODIFIERS.long_range.params.longRangeBonusHex ?? 1.5);
  }

  const accuracy =
    BASE_TOWER_CONFIG.baseAccuracy +
    accLvl * STAT_MODIFIERS.accuracy.perLevelValue;

  const critChance = Math.min(
    0.9,
    BASE_TOWER_CONFIG.baseCritChance + critLvl * STAT_MODIFIERS.crit.perLevelValue,
  );
  let critMultiplier =
    BASE_TOWER_CONFIG.baseCritMultiplier +
    critLvl * (STAT_MODIFIERS.crit.secondaryPerLevel ?? 0.2);
  if (critLvl >= STAT_MODIFIERS.crit.maxLevel) {
    critMultiplier = Math.max(critMultiplier, 2.5);
  }

  let energyCostMultiplier = Math.max(
    0.2,
    1 - effLvl * STAT_MODIFIERS.energy_efficiency.perLevelValue,
  );
  if (effLvl >= STAT_MODIFIERS.energy_efficiency.maxLevel) {
    energyCostMultiplier *= 0.5;
  }

  let bountyMultiplier = 1 + bntLvl * STAT_MODIFIERS.bounty.perLevelValue;
  if (bntLvl >= STAT_MODIFIERS.bounty.maxLevel) {
    bountyMultiplier *= 2.0;
  }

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

  const clusterRadiusPx = 1.5 * HEX_SIZE * Math.sqrt(3);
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
    },
    {
      id: 'smart-chain',
      name: 'All Chain Towers',
      isSmartGroup: true,
      smartModifierKey: 'chain',
      targetingPriority: 'first',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
    },
    {
      id: 'smart-penetration',
      name: 'All Pierce Towers',
      isSmartGroup: true,
      smartModifierKey: 'penetration',
      targetingPriority: 'first',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
    },
    {
      id: 'smart-splash',
      name: 'All Splash Towers',
      isSmartGroup: true,
      smartModifierKey: 'splash',
      targetingPriority: 'strongest',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
    },
    {
      id: 'smart-aura',
      name: 'All Aura Towers',
      isSmartGroup: true,
      smartModifierKey: 'aura',
      targetingPriority: 'first',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
    },
    {
      id: 'smart-dot',
      name: 'All DoT Towers',
      isSmartGroup: true,
      smartModifierKey: 'dot',
      targetingPriority: 'strongest',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
    },
    {
      id: 'smart-armor_reduction',
      name: 'All Shred Towers',
      isSmartGroup: true,
      smartModifierKey: 'armor_reduction',
      targetingPriority: 'most_armored',
      energyBudget: BASE_TOWER_CONFIG.defaultEnergyBudget,
    },
  ];
}
