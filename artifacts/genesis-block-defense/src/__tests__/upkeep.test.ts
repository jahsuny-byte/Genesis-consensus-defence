import { describe, expect, it } from 'vitest';
import { TOWER_UPKEEP_CONFIG, getTowerUpkeep } from '@/data/towers';
import { calculateMitigatedDamage } from '@/systems/combat';

describe('Tower hash upkeep', () => {
  it('rises with level and is reduced by Hash Efficiency', () => {
    const l1 = getTowerUpkeep(1);
    const l5 = getTowerUpkeep(5);
    expect(l1).toBeCloseTo(TOWER_UPKEEP_CONFIG.baseHashPerWave);
    expect(l5).toBeGreaterThan(l1);
    expect(getTowerUpkeep(5, 0.3)).toBeCloseTo(l5 * 0.7);
  });

  it('armor still mitigates when Corruption is zero', () => {
    expect(calculateMitigatedDamage(20, 10)).toBe(10);
    expect(calculateMitigatedDamage(20, 0)).toBe(20);
  });
});
