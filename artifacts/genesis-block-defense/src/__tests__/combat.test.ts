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
import { hexDistance, hexKey } from '@/core/hex';
import { getTileCellsOf } from '@/systems/tileGen';
import { ENEMY_DEFINITIONS } from '@/data/enemies';
import { createEnemyInstance } from '@/systems/spawning';
import { selectTarget } from '@/systems/targeting';
import { generateTile } from '@/systems/tileGen';

describe('combat damage, armor, evasion, and slow math', () => {
  it('armor blocks a share of every hit, and less per point as it grows', () => {
    // 25 armor blocks half
    expect(calculateMitigatedDamage(20, 25, false, null)).toBeCloseTo(10, 5);
    // 50 armor (a whale) blocks two thirds
    expect(calculateMitigatedDamage(30, 50, false, null)).toBeCloseTo(10, 5);
    // 0 armor -> full damage
    expect(calculateMitigatedDamage(25, 0, false, null)).toBe(25);
  });

  it('DoT ticks ignore half of armor', () => {
    // 50 armor counts as 25
    expect(calculateMitigatedDamage(20, 50, true, null)).toBeCloseTo(10, 5);
    // A hit that also ignores half of armor (Drill)
    expect(calculateMitigatedDamage(20, 50, false, null, 0.5)).toBeCloseTo(10, 5);
  });

  it('armor shred strips armor, and Exposed Core adds damage at full stacks', () => {
    const partialShred: ActiveArmorShred = {
      stacks: 2,
      stripPerStack: 3,
      maxStacks: 5,
      remainingSec: 3,
      vuln: 0.25,
      slowPerStack: 0,
    };
    // 31 armor - 6 = 25 effective armor -> half
    expect(calculateMitigatedDamage(20, 31, false, partialShred)).toBeCloseTo(10, 5);

    const maxShred: ActiveArmorShred = {
      stacks: 5,
      stripPerStack: 3,
      maxStacks: 5,
      remainingSec: 3,
      vuln: 0.25,
      slowPerStack: 0,
    };
    // 15 stripped, no armor left, +25% damage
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
    const buildCell = getTileCellsOf(tile1).find((c) => !pathSet.has(hexKey(c)) && engine.canPlaceTowerAt(c))!;

    engine.setSelectedBuildType('splash');
    const tower = engine.placeTower(buildCell)!;
    expect(tower).not.toBeNull();
    expect(tower.attackModifiers.splash).toBe(1);
    expect(tower.groupId).toBe('smart-splash');

    // Banners offer 3 cards drawn from splash's own skill pool + 8 generic stats
    const b = engine.debugOpenBanner('common')!;
    expect(b.cards.length).toBe(3);
    const ids = b.cards.map((c) => c.entryId);
    expect(new Set(ids).size).toBe(3);
    expect(b.cards.some((c) => c.entryKind === 'skill')).toBe(true);
    expect(b.cards.some((c) => c.entryKind === 'stat')).toBe(true);
    expect(engine.rerollActiveBanner()).toBe(true);
    expect(engine.state.activeBanner!.cards.length).toBe(3);
    engine.dismissBanner();
  });

  it('preserves banner choices across dismiss and reopen so dismiss is not a free reroll', () => {
    const engine = new GameEngine(31415);
    engine.state.economy.hash = 5000;
    engine.state.rerollsRemaining = 2;

    const tile1 = engine.state.tiles[1];
    const pathSet = new Set(tile1.pathCellKeys);
    const buildCell = getTileCellsOf(tile1).find((c) => !pathSet.has(hexKey(c)) && engine.canPlaceTowerAt(c))!;

    engine.setSelectedBuildType('chain');
    const tower = engine.placeTower(buildCell)!;

    const first = engine.debugOpenBanner('rare')!;
    const firstCardIds = first.cards.map((c) => c.entryId);
    const firstTokenId = first.token.id;

    // Dismissing and reopening the same token must return the exact same banner and choices
    engine.dismissBanner();
    expect(engine.state.activeBanner).toBeNull();

    const reopened = engine.openBannerToken(firstTokenId, tower.id)!;
    expect(reopened.id).toBe(first.id);
    expect(reopened.token.rarity).toBe('rare');
    expect(reopened.cards.map((c) => c.entryId)).toEqual(firstCardIds);
    expect(engine.state.rerollsRemaining).toBe(2);

    // Selecting a card consumes the token and clears the cached offer
    const picked = engine.selectBannerCard(reopened.cards[0].id);
    expect(picked).toBe(true);
    expect(engine.state.pendingBannerOffersByTokenId[firstTokenId]).toBeUndefined();
    expect(tower.slots.length).toBe(1);
    expect(tower.slots[0].boostTotal).toBe(2); // rare = 2x
  });

  it('splits enemy EXP equally among all towers within range on death', () => {
    const engine = new GameEngine(777);
    engine.state.economy.hash = 5000;

    // Place two adjacent towers on tile-1 (both in range) and one far away on a second tile.
    // The run starts with a single tile, so build the second tile directly for this test.
    const tile1 = engine.state.tiles[1];
    const tile2 = generateTile('tile-2', 2, tile1, 0, 1, new SeededRng(5), 0, undefined, engine.state.tiles);
    engine.state.tiles.push(tile2);
    const buildable1 = getTileCellsOf(tile1).filter(
      (c) => !tile1.pathCellKeys.includes(hexKey(c)) && engine.canPlaceTowerAt(c),
    );
    const build2 = getTileCellsOf(tile2).find(
      (c) => !tile2.pathCellKeys.includes(hexKey(c)) && engine.canPlaceTowerAt(c),
    )!;

    const cellA = buildable1.find((c) => buildable1.some((d) => hexDistance(c, d) === 1))!;
    const cellB = buildable1.find((d) => hexDistance(cellA, d) === 1)!;
    const nearTowerA = engine.placeTower(cellA)!;
    const nearTowerB = engine.placeTower(cellB)!;
    const farTower = engine.placeTower(build2)!;
    // Triangle tiles are small enough that tile 2 is in range; move the far tower away.
    farTower.x += 2000;
    farTower.y += 2000;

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
    boss.dots = [{
      id: 'b',
      damagePerSec: 1000,
      remainingSec: 2,
      spreadRadiusPx: 0,
      sourceTowerId: nearTowerA.id,
    }];

    engine.state.phase = 'wave_active';
    engine.state.enemies.push(boss);
    engine.step(0.05);

    // 200 EXP split across 2 towers in range = 100 EXP each -> Lv 2 (costs 50 EXP), 50 EXP remaining
    // Banners are awarded at levels [3, 6, 10, 15, +5], so Lv 2 has 0 assigned banners
    const halfExp = ENEMY_DEFINITIONS.attacker_51.expReward / 2; // 100
    expect(nearTowerA.level).toBe(2);
    expect(nearTowerA.assignedBanners.length).toBe(0);
    expect(nearTowerA.exp).toBeCloseTo(halfExp - 50, 5);

    expect(nearTowerB.level).toBe(2);
    expect(nearTowerB.assignedBanners.length).toBe(0);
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
      towerType: 'chain' as const,
      attackModifiers: {},
      statModifiers: {},
      slots: [],
      assignedBanners: [],
      priorityList: [],
      autoPickFallback: 'ask' as const,
      displayName: null,
      totalHashInvested: 30,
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

  it('runs on a fixed tick rate so 30 FPS and 120 FPS produce identical simulation state', () => {
    const engine30 = new GameEngine(4242);
    const engine120 = new GameEngine(4242);

    const tile1 = engine30.state.tiles[1];
    const pathSet = new Set(tile1.pathCellKeys);
    const cell = getTileCellsOf(tile1).find((c) => !pathSet.has(hexKey(c)) && engine30.canPlaceTowerAt(c))!;

    engine30.placeTower(cell);
    engine120.placeTower(cell);

    engine30.revealFrontierTile(engine30.state.frontier[0].id);
    engine120.revealFrontierTile(engine120.state.frontier[0].id);

    // Simulate 2.0 seconds at 30 FPS (60 frames) vs 120 FPS (240 frames)
    for (let i = 0; i < 60; i++) engine30.step(1 / 30);
    for (let i = 0; i < 240; i++) engine120.step(1 / 120);

    expect(engine30.state.tick).toBe(120);
    expect(engine120.state.tick).toBe(120);
    expect(engine30.state.rng).toEqual(engine120.state.rng);
    expect(engine30.state.enemies.length).toBe(engine120.state.enemies.length);
    for (let i = 0; i < engine30.state.enemies.length; i++) {
      expect(engine30.state.enemies[i].x).toBeCloseTo(engine120.state.enemies[i].x, 6);
      expect(engine30.state.enemies[i].y).toBeCloseTo(engine120.state.enemies[i].y, 6);
      expect(engine30.state.enemies[i].hp).toBeCloseTo(engine120.state.enemies[i].hp, 6);
    }
  });
});
