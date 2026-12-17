import { describe, expect, it } from 'vitest';
import {
  calculateMitigatedDamage,
  getEffectiveSlow,
  rollHit,
  type ActiveArmorShred,
} from '@/systems/combat';
import { SeededRng } from '@/core/rng';
import { GLOBAL_MAX_SLOW } from '@/data/modifiers';
import { GameEngine } from '@/core/state';
import { getTileCells, hexKey } from '@/core/hex';
import { ENEMY_DEFINITIONS } from '@/data/enemies';
import { createEnemyInstance } from '@/systems/spawning';
import { selectTarget } from '@/systems/targeting';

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

  it('places player-chosen tower type and offers 2 distinct upgrade paths without changing tower type', () => {
    const engine = new GameEngine(555);
    engine.state.economy.hash = 5000;
    engine.state.rerollsRemaining = 5;

    const tile1 = engine.state.tiles[1];
    const pathSet = new Set(tile1.pathCellKeys);
    const buildCell = getTileCells(tile1.center).find((c) => !pathSet.has(hexKey(c)))!;

    engine.setSelectedBuildType('splash');
    const tower = engine.placeTower(buildCell)!;
    expect(tower).not.toBeNull();
    expect(tower.attackModifiers.splash).toBe(1);
    expect(tower.groupId).toBe('smart-splash');

    // Banners offer 2 distinct paths drawn from splash + 7 stat paths (never another attack modifier)
    for (let i = 0; i < 4; i++) {
      const b = engine.openBannerForTower(tower.id, 'common')!;
      expect(b.options.length).toBe(2);
      expect(b.options[0].modifierId).not.toBe(b.options[1].modifierId);
      for (const opt of b.options) {
        if (opt.kind === 'attack') {
          expect(opt.modifierId).toBe('splash');
        }
      }
      engine.rerollActiveBanner();
      const rerolled = engine.state.activeBanner!;
      expect(rerolled.options.length).toBe(2);
      for (const opt of rerolled.options) {
        if (opt.kind === 'attack') {
          expect(opt.modifierId).toBe('splash');
        }
      }
      engine.dismissBanner();
    }
  });

  it('preserves banner choices across dismiss and reopen so dismiss is not a free reroll', () => {
    const engine = new GameEngine(31415);
    engine.state.economy.hash = 5000;
    engine.state.rerollsRemaining = 2;

    const tile1 = engine.state.tiles[1];
    const pathSet = new Set(tile1.pathCellKeys);
    const buildCell = getTileCells(tile1.center).find((c) => !pathSet.has(hexKey(c)))!;

    engine.setSelectedBuildType('chain');
    const tower = engine.placeTower(buildCell)!;

    const first = engine.openBannerForTower(tower.id)!;
    const firstOptionIds = first.options.map((o) => o.modifierId);
    const firstRarity = first.rarity;

    // Dismissing and reopening must return the exact same banner and choices
    engine.dismissBanner();
    expect(engine.state.activeBanner).toBeNull();

    const reopened = engine.openBannerForTower(tower.id)!;
    expect(reopened.id).toBe(first.id);
    expect(reopened.rarity).toBe(firstRarity);
    expect(reopened.options.map((o) => o.modifierId)).toEqual(firstOptionIds);
    expect(engine.state.rerollsRemaining).toBe(2);

    // Purchasing an option clears the saved banner so the next open rolls fresh
    const bought = engine.selectBannerOption(reopened.options[0].id);
    expect(bought).toBe(true);
    expect(engine.state.pendingBannersByTower[tower.id]).toBeUndefined();

    const next = engine.openBannerForTower(tower.id)!;
    expect(next.id).not.toBe(first.id);
  });

  it('splits enemy EXP equally among all towers within range on death', () => {
    const engine = new GameEngine(777);
    engine.state.economy.hash = 5000;

    // Place two adjacent towers on tile-1 (both in range) and one far away on tile-2
    const tile1 = engine.state.tiles[1];
    const tile2 = engine.state.tiles[2];
    const buildable1 = getTileCells(tile1.center).filter(
      (c) => !tile1.pathCellKeys.includes(hexKey(c)),
    );
    const build2 = getTileCells(tile2.center).find(
      (c) => !tile2.pathCellKeys.includes(hexKey(c)),
    )!;

    const nearTowerA = engine.placeTower(buildable1[0])!;
    const nearTowerB = engine.placeTower(buildable1[1])!;
    const farTower = engine.placeTower(build2)!;

    // Spawn a high-EXP 51% Attacker (200 EXP) between nearTowerA and nearTowerB and kill it via DoT
    const midX = (nearTowerA.x + nearTowerB.x) / 2;
    const midY = (nearTowerA.y + nearTowerB.y) / 2;
    const boss = createEnemyInstance(
      'test-boss',
      'attacker_51',
      1,
      [
        { x: midX, y: midY },
        { x: midX + 100, y: midY },
      ],
      1,
      false,
    );
    boss.hp = 1;
    boss.dot = {
      damagePerSec: 1000,
      remainingSec: 2,
      spreadOnDeath: false,
      spreadRadiusPx: 0,
      sourceTowerId: nearTowerA.id,
    };

    engine.state.phase = 'wave_active';
    engine.state.enemies.push(boss);
    engine.step(0.05);

    // 200 EXP split across 2 towers in range = 100 EXP each -> Lv 2 (costs 50 EXP), 50 EXP remaining
    const halfExp = ENEMY_DEFINITIONS.attacker_51.expReward / 2; // 100
    expect(nearTowerA.level).toBe(2);
    expect(nearTowerA.pendingLevelUps).toBe(1);
    expect(nearTowerA.exp).toBeCloseTo(halfExp - 50, 5);

    expect(nearTowerB.level).toBe(2);
    expect(nearTowerB.pendingLevelUps).toBe(1);
    expect(nearTowerB.exp).toBeCloseTo(halfExp - 50, 5);

    // Far tower is outside range so it gains 0 EXP
    expect(farTower.exp).toBe(0);
    expect(farTower.level).toBe(1);
  });

  it('largest_group targeting selects the enemy in the densest cluster', () => {
    const dummyTower = {
      id: 't1',
      q: 0,
      r: 0,
      x: 0,
      y: 0,
      cooldown: 0,
      auraFreezeTimer: 0,
      attackModifiers: {},
      statModifiers: {},
      splashDensityLevel: 0,
      groupId: 'smart-base',
      kills: 0,
      totalDamage: 0,
      exp: 0,
      level: 1,
      expToNextLevel: 50,
      pendingLevelUps: 0,
    };

    const solo = createEnemyInstance('solo', 'drone', 1, [{ x: -80, y: 0 }, { x: -100, y: 0 }]);
    const c1 = createEnemyInstance('c1', 'drone', 1, [{ x: 60, y: 0 }, { x: 80, y: 0 }]);
    const c2 = createEnemyInstance('c2', 'drone', 1, [{ x: 65, y: 4 }, { x: 80, y: 0 }]);
    const c3 = createEnemyInstance('c3', 'drone', 1, [{ x: 58, y: -5 }, { x: 80, y: 0 }]);

    const picked = selectTarget(dummyTower, 150, [solo, c1, c2, c3], 'largest_group');
    expect(picked).not.toBeNull();
    expect(['c1', 'c2', 'c3']).toContain(picked!.id);
  });
});
