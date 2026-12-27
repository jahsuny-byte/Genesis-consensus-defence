import type { EnemyTypeId } from './enemies';

/**
 * One wave for testing towers and banners. It holds four jobs, mixed together:
 * group (Drones, close together), runners (fast creeps that dodge), armor (Regulators) and whales.
 * Creeps with special tricks (teleport, split, heal, copy, fly) are left out, because they test
 * placement more than banners. This is a testing tool, not one of the game's waves.
 */
export type TestGroup = 'group' | 'runners' | 'armor' | 'whales';

const GROUP_OF: Partial<Record<EnemyTypeId, TestGroup>> = {
  drone: 'group', courier: 'runners', wash_trader: 'runners', regulator: 'armor', whale: 'whales',
};

export function getTestGroup(type: EnemyTypeId): TestGroup {
  return GROUP_OF[type] ?? 'group';
}

/**
 * HP multipliers on top of each creep's own HP. They make the four jobs equally hard for the
 * average of the six towers without banners. Measured in the tower lab; measure again after
 * changing tower stats, armor or creep HP.
 */
export const TEST_WAVE_HP: Record<TestGroup, number> = { group: 1.18, runners: 1.94, armor: 0.72, whales: 0.61 };

/** One round: the slow creeps walk first, then a group and runners catch up with them. */
const ROUND: [EnemyTypeId, number][] = [
  ['whale', 5], ['regulator', 1], ['regulator', 1.5],
  ...Array.from({ length: 10 }, (_, i): [EnemyTypeId, number] => ['drone', i ? 0.3 : 2]),
  ['courier', 3], ['courier', 0.4], ['wash_trader', 0.4], ['courier', 0.4], ['courier', 0.4], ['wash_trader', 0.4],
];

/** Creep type and seconds since the creep before it. Four rounds. */
export const TEST_WAVE: [EnemyTypeId, number][] = Array.from({ length: 4 }, () => ROUND).flat();
