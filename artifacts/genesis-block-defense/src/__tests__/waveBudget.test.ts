import { describe, expect, it } from 'vitest';
import { ENEMY_DEFINITIONS } from '@/data/enemies';
import { getSecondsPerPoint, getWaveBudget, getWaveComposition, getWaveCountMult } from '@/data/waves';
import { getBudgetCost, getSpawnGapSec, getWaveCreepTypes } from '@/systems/spawning';

describe('wave budget', () => {
  it('fills each wave to its budget, whatever the mix', () => {
    for (let w = 1; w <= 40; w++) {
      const size = getWaveCountMult(w);
      const types = getWaveCreepTypes(w, size);
      const mix = getWaveComposition(w).map((g) => g.type);
      // One of each type always comes, so a small wave with a boss may go over.
      const target = Math.max(getWaveBudget(w, size), getBudgetCost(mix));
      const biggest = Math.max(...mix.map((t) => ENEMY_DEFINITIONS[t].budgetCost));
      expect(Math.abs(getBudgetCost(types) - target)).toBeLessThanOrEqual(biggest / 2 + 1e-9);
      expect(new Set(types)).toEqual(new Set(mix));
    }
  });

  it('keeps one boss and the whale cap', () => {
    const count = (w: number, t: string) => getWaveCreepTypes(w).filter((x) => x === t).length;
    expect(count(30, 'attacker_51')).toBe(1);
    expect(count(28, 'whale')).toBeLessThanOrEqual(2);
  });

  it('sets the wave length from the budget, not the creep count', () => {
    const types = getWaveCreepTypes(22);
    expect(getSpawnGapSec(22, types) * types.length).toBeCloseTo(getBudgetCost(types) * getSecondsPerPoint(22), 6);
    expect(getSecondsPerPoint(1)).toBeGreaterThan(getSecondsPerPoint(20));
  });
});
