import { afterEach, describe, expect, it } from 'vitest';
import { BASE_TOWER_CONFIG } from '@/data/towers';
import { WAVE_CONFIG } from '@/data/waves';
import { TUNING } from '@/data/tuning';
import { applyTuning, bakeLinks, defaultState, effectiveValue, exportJson, normalize, setEffective } from '@/tuning/store';

afterEach(() => applyTuning(defaultState()));

describe('tuning store', () => {
  it('default tower range is 1', () => {
    expect(BASE_TOWER_CONFIG.baseRangeHex).toBe(1);
  });

  it('links scale members and respect locks', () => {
    const s = defaultState();
    s.links.creepPressure = 2;
    expect(effectiveValue(s, 'creep.count')).toBeCloseTo(2, 3);
    expect(effectiveValue(s, 'creep.speed')).toBeCloseTo(WAVE_CONFIG.baseMoveSpeedCellsPerSec * 2, 3);
    expect(effectiveValue(s, 'creep.interval')).toBeCloseTo(WAVE_CONFIG.spawnIntervalSec / 2, 3);
    s.locks['creep.speed'] = true;
    expect(effectiveValue(s, 'creep.speed')).toBeCloseTo(WAVE_CONFIG.baseMoveSpeedCellsPerSec, 3);
  });

  it('growth params scale the growth above 1', () => {
    const s = defaultState();
    s.links.escalation = 2;
    const g = WAVE_CONFIG.hpGrowthPerWave;
    expect(effectiveValue(s, 'creep.hpGrowth')).toBeCloseTo(1 + (g - 1) * 2, 3);
  });

  it('direct edits back-compute the base and bake keeps values', () => {
    let s = defaultState();
    s.links.creepPressure = 2;
    s = setEffective(s, 'creep.count', 3);
    expect(effectiveValue(s, 'creep.count')).toBeCloseTo(3, 3);
    const b = bakeLinks(s);
    expect(b.links.creepPressure).toBe(1);
    expect(effectiveValue(b, 'creep.count')).toBeCloseTo(3, 3);
  });

  it('export round-trips and applies to live config', () => {
    let s = defaultState();
    s = setEffective(s, 'creep.count', 1.5);
    const back = normalize(JSON.parse(exportJson(s)));
    expect(effectiveValue(back, 'creep.count')).toBeCloseTo(1.5, 3);
    applyTuning(back);
    expect(TUNING.creepCount).toBeCloseTo(1.5, 3);
  });
});
