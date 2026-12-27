import { describe, expect, it } from 'vitest';
import { calculateMitigatedDamage } from '@/systems/combat';

describe('Armor', () => {
  it('armor still mitigates when Corruption is zero', () => {
    expect(calculateMitigatedDamage(20, 10)).toBeCloseTo(20 * 25 / 35, 5);
    expect(calculateMitigatedDamage(20, 0)).toBe(20);
  });
});
