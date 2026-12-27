import { DIFFICULTY_PRESETS } from '@/data/bannerRules';
import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { SeededRng } from '@/core/rng';
import { getTileCellsOf } from '@/systems/tileGen';
import { buildTestWaveQueue, createEnemyInstance } from '@/systems/spawning';
import { resolveTowerAttack, type CombatEnemy } from '@/systems/combat';
import { computeTowerStats } from '@/systems/targeting';
import { evaluateTowerSkill } from '@/systems/bannerSystem';
import { TEST_WAVE, TEST_WAVE_HP, getTestGroup } from '@/data/testWave';
import { TUNING } from '@/data/tuning';
import { ENEMY_DEFINITIONS } from '@/data/enemies';

const cb = { onVfx: () => {}, onEnemyKilled: () => {}, onEnemyDamaged: () => {} };
const D = DIFFICULTY_PRESETS.standard;
const rng = new SeededRng(1);

function tower(type: 'chain' | 'penetration' | 'splash' | 'long_range', slots: [string, number][] = []) {
  const e = new GameEngine(1337);
  e.state.economy.fiat = 1e6;
  const t = e.placeTower(getTileCellsOf(e.state.tiles[1]).find((c) => e.canPlaceTowerAt(c))!, type)!;
  Object.assign(t, { x: 0, y: 0, powerShare: 1, slots: slots.map(([entryId, boostTotal]) => ({ entryId, kind: 'skill', boostTotal })) });
  const stats = { ...computeTowerStats(t), critChance: 0, accuracy: 1 };
  return { t, stats, hit: (list: CombatEnemy[]) => resolveTowerAttack(t, stats, list[0], list, rng, cb) };
}
function line(hps: number[]): CombatEnemy[] {
  return hps.map((hp, i) => {
    const c = createEnemyInstance(`c${i}`, 'whale', 1, [{ x: 0, y: 0 }, { x: 400, y: 0 }]);
    return Object.assign(c, { x: 20 + i * 10, y: 0, hp, maxHp: hp, armor: 0, evasion: 0 });
  });
}

describe('Static Charge', () => {
  it('waits for a hit from another type of tower, then goes off once', () => {
    const arc = tower('chain', [['chain_static_charge', 6]]);
    const relay = tower('long_range');
    const [c] = line([1e6]);
    const loss = (f: () => void) => { const hp = c.hp; f(); return hp - c.hp; };
    const plain = loss(() => relay.hit([c]));
    const first = loss(() => arc.hit([c]));
    expect(loss(() => arc.hit([c]))).toBeCloseTo(first, 5);
    const bonus = arc.stats.damage * evaluateTowerSkill('chain_static_charge', 6, D).effectiveValue;
    expect(loss(() => relay.hit([c]))).toBeCloseTo(plain + bonus, 3);
    expect(loss(() => relay.hit([c]))).toBeCloseTo(plain, 3);
  });
});

describe('Overrun', () => {
  it('sends leftover kill damage to the next creep, even past the last pierce', () => {
    const plain = tower('penetration');
    const over = tower('penetration', [['pierce_overrun', 6]]);
    const d = plain.stats.damage;
    const run = (t: typeof plain) => { const l = line([d * 0.2, d * 0.1, 1e6]); t.hit(l); return 1e6 - l[2].hp; };
    expect(run(plain)).toBe(0);
    const k = evaluateTowerSkill('pierce_overrun', 6, D).effectiveValue;
    expect(run(over)).toBeCloseTo((d * 0.5 + d * 0.8 * k - d * 0.1) * k, 2);
  });
});

describe('Spin-Up', () => {
  it('adds speed for each pierced creep, up to 5 stacks', () => {
    const { t, hit } = tower('penetration', [['pierce_overpen', 6]]);
    const base = computeTowerStats(t).attackSpeed;
    hit(line([1e6, 1e6]));
    expect(computeTowerStats(t).attackSpeed / base).toBeCloseTo(1.09, 5);
    for (let i = 0; i < 9; i++) hit(line([1e6, 1e6]));
    expect(computeTowerStats(t).attackSpeed / base).toBeCloseTo(1.45, 5);
  });
});

describe('Concussion', () => {
  it('slows more and for longer with boosts', () => {
    const at = (n: number) => evaluateTowerSkill('splash_concussion_slow', n, D);
    expect([1, 3, 6, 12].map((n) => Math.round(at(n).effectiveValue * 100))).toEqual([10, 24, 37, 47]);
    expect([1, 3, 6, 12].map((n) => at(n).second)).toEqual([1.2, 1.6, 2.2, 3].map((x) => expect.closeTo(x, 5)));
  });
});

describe('Test wave', () => {
  it('is always the same and holds all four groups', () => {
    const q = buildTestWaveQueue(2);
    expect(q).toEqual(buildTestWaveQueue(2));
    expect(new Set(q.map((s) => getTestGroup(s.type)))).toEqual(new Set(Object.keys(TEST_WAVE_HP)));
    expect(q).toHaveLength(TEST_WAVE.length);
    expect(q.every((s) => ENEMY_DEFINITIONS[s.type])).toBe(true);
  });

  it('replaces every wave when it is switched on, and only then', () => {
    const queue = () => {
      const e = new GameEngine(1337);
      e.revealFrontierTile(e.state.frontier[0].id);
      return e.state.spawnQueue.map((s) => s.type);
    };
    expect(queue()).not.toEqual(TEST_WAVE.map(([type]) => type));
    TUNING.testWave = 1;
    try { expect(queue()).toEqual(TEST_WAVE.map(([type]) => type)); } finally { TUNING.testWave = 0; }
  });
});
