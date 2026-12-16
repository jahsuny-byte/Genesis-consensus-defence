import { describe, expect, it } from 'vitest';
import {
  calculateMitigatedDamage,
  getEffectiveSlow,
  rollHit,
  type ActiveArmorShred,
} from '@/systems/combat';
import { SeededRng } from '@/core/rng';
import { GLOBAL_MAX_SLOW } from '@/data/modifiers';

describe('combat damage, armor, evasion, and slow math', () => {
  it('subtracts flat armor with a 20% damage floor', () => {
    // 20 raw - 8 armor = 12
    expect(calculateMitigatedDamage(20, 8, false, null)).toBe(12);
    // 10 raw - 12 armor -> floored to 20% of 10 = 2
    expect(calculateMitigatedDamage(10, 12, false, null)).toBe(2);
    // 0 armor -> full damage
    expect(calculateMitigatedDamage(25, 0, false, null)).toBe(25);
  });

  it('DoT ticks ignore half of armor', () => {
    // 20 raw vs 10 armor -> half armor = 5 -> 15 dmg
    expect(calculateMitigatedDamage(20, 10, true, null)).toBe(15);
    // Still respects 20% floor: 5 raw vs 20 armor (half=10) -> floor 1
    expect(calculateMitigatedDamage(5, 20, true, null)).toBe(1);
  });

  it('armor shred strips flat armor and triggers +25% vulnerability at max stacks ultimate', () => {
    const partialShred: ActiveArmorShred = {
      stacks: 2,
      stripPerStack: 3,
      maxStacks: 5,
      remainingSec: 3,
      ultimateVuln: true,
    };
    // 10 armor - 6 = 4 effective armor -> 20 - 4 = 16
    expect(calculateMitigatedDamage(20, 10, false, partialShred)).toBe(16);

    const maxShred: ActiveArmorShred = {
      stacks: 5,
      stripPerStack: 3,
      maxStacks: 5,
      remainingSec: 3,
      ultimateVuln: true,
    };
    // Armor becomes 0, +25% damage -> 20 * 1.25 = 25
    expect(calculateMitigatedDamage(20, 10, false, maxShred)).toBe(25);
  });

  it('slows do not stack, strongest wins, capped at 80%', () => {
    expect(
      getEffectiveSlow([
        { amount: 0.2, remainingSec: 2 },
        { amount: 0.5, remainingSec: 1 },
        { amount: 0.35, remainingSec: 3 },
      ]),
    ).toBe(0.5);

    expect(
      getEffectiveSlow([
        { amount: 0.95, remainingSec: 2 },
        { amount: 0.4, remainingSec: 2 },
      ]),
    ).toBe(GLOBAL_MAX_SLOW);
  });

  it('accuracy reduces enemy evasion and true sight never misses', () => {
    const rng = new SeededRng(100);
    let hits = 0;
    for (let i = 0; i < 200; i++) {
      if (rollHit(0.5, 0.5, false, rng)) hits++;
    }
    expect(hits).toBe(200);

    let trueSightHits = 0;
    for (let i = 0; i < 100; i++) {
      if (rollHit(0.9, 0, true, rng)) trueSightHits++;
    }
    expect(trueSightHits).toBe(100);
  });
});
