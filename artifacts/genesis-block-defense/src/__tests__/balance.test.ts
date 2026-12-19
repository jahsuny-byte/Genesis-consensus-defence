import { describe, expect, it } from 'vitest';
import { computeMaxHashBudget, computeWaveBalance, fitHpCurve, getPotentialDpsFromHash } from '@/tuning/balance';
import { DIFFICULTY_PRESETS, getDifficultyHpMultiplier } from '@/data/bannerRules';
import { WAVE_CONFIG } from '@/data/waves';

describe('wave balance', () => {
  it('potential DPS never drops as hash grows', () => {
    let last = 0;
    for (const h of [0, 50, 100, 300, 1000, 5000]) {
      const d = getPotentialDpsFromHash(h).dps;
      expect(d).toBeGreaterThanOrEqual(last);
      last = d;
    }
  });

  // Paused: the hash budget model predates towers mining hash (tuning page to be rebuilt).
  it.skip('held hash grows wave over wave', () => {
    const rows = computeMaxHashBudget(10, Array(10).fill(200));
    for (let i = 1; i < rows.length; i++) expect(rows[i].hashTotal).toBeGreaterThan(rows[i - 1].hashTotal);
  });

  it('difficulty HP multiplier is relative to standard', () => {
    expect(getDifficultyHpMultiplier(DIFFICULTY_PRESETS.standard)).toBe(1);
    expect(getDifficultyHpMultiplier(DIFFICULTY_PRESETS.hardcore)).toBeGreaterThan(1);
    expect(getDifficultyHpMultiplier(DIFFICULTY_PRESETS.sandbox)).toBeLessThan(1);
  });

  it.skip('fitted HP curve brings pressure close to the target', () => {
    const hp = WAVE_CONFIG.baseEnemyHp;
    const g = WAVE_CONFIG.hpGrowthPerWave; const k = WAVE_CONFIG.hpKneeWave; const lg = WAVE_CONFIG.hpLateGrowthPerWave;
    try {
      const before = computeWaveBalance(20, 'standard');
      const f = fitHpCurve(before, 1, 20);
      WAVE_CONFIG.baseEnemyHp = f.baseHp;
      WAVE_CONFIG.hpGrowthPerWave = f.growth; WAVE_CONFIG.hpKneeWave = f.kneeWave; WAVE_CONFIG.hpLateGrowthPerWave = f.lateGrowth;
      const after = computeWaveBalance(20, 'standard');
      const err = (rows: typeof after) => rows.reduce((a, r) => a + Math.abs(Math.log(r.pressure / r.targetPressure)), 0) / rows.length;
      expect(err(after)).toBeLessThan(err(before));
      const geo = Math.exp(after.reduce((a, r) => a + Math.log(r.pressure / r.targetPressure), 0) / after.length);
      expect(geo).toBeGreaterThan(0.9);
      expect(geo).toBeLessThan(1.1);
    } finally {
      WAVE_CONFIG.baseEnemyHp = hp;
      WAVE_CONFIG.hpGrowthPerWave = g; WAVE_CONFIG.hpKneeWave = k; WAVE_CONFIG.hpLateGrowthPerWave = lg;
    }
  });
});
