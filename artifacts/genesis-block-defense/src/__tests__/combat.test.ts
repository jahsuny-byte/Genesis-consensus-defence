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

  it('locks each tower to a single attack modifier and only offers higher levels of it', () => {
    const engine = new GameEngine(555);
    engine.state.economy.hash = 5000;
    engine.state.rerollsRemaining = 5;

    const tile1 = engine.state.tiles[1];
    const pathSet = new Set(tile1.pathCellKeys);
    const buildCell = getTileCells(tile1.center).find((c) => !pathSet.has(hexKey(c)))!;
    const tower = engine.placeTower(buildCell)!;
    expect(tower).not.toBeNull();

    // First banner: pick an attack modifier
    const banner1 = engine.openBannerForTower(tower.id, 'common')!;
    const firstAtk = banner1.options.find((o) => o.kind === 'attack')!;
    expect(firstAtk).toBeDefined();
    expect(engine.selectBannerOption(firstAtk.id)).toBe(true);
    const chosenMod = firstAtk.modifierId;

    // Subsequent banners and rerolls must ONLY offer that same attack modifier
    for (let i = 0; i < 4; i++) {
      const b = engine.openBannerForTower(tower.id, 'common')!;
      const atkOptions = b.options.filter((o) => o.kind === 'attack');
      for (const opt of atkOptions) {
        expect(opt.modifierId).toBe(chosenMod);
      }
      engine.rerollActiveBanner();
      const rerolledAtk = engine.state.activeBanner!.options.filter((o) => o.kind === 'attack');
      for (const opt of rerolledAtk) {
        expect(opt.modifierId).toBe(chosenMod);
      }
      engine.dismissBanner();
    }
  });

  it('grants enemy EXP to every tower within range on death and levels up towers', () => {
    const engine = new GameEngine(777);
    engine.state.economy.hash = 5000;

    // Place one tower on tile-1 and one far away on tile-2
    const tile1 = engine.state.tiles[1];
    const tile2 = engine.state.tiles[2];
    const build1 = getTileCells(tile1.center).find((c) => !tile1.pathCellKeys.includes(hexKey(c)))!;
    const build2 = getTileCells(tile2.center).find((c) => !tile2.pathCellKeys.includes(hexKey(c)))!;

    const nearTower = engine.placeTower(build1)!;
    const farTower = engine.placeTower(build2)!;
    expect(nearTower.level).toBe(1);
    expect(nearTower.exp).toBe(0);

    // Spawn a high-EXP Whale right next to nearTower and kill it via DoT tick
    const whale = createEnemyInstance(
      'test-whale',
      'whale',
      1,
      [
        { x: nearTower.x + 10, y: nearTower.y },
        { x: nearTower.x + 100, y: nearTower.y },
      ],
      1,
      false,
    );
    whale.hp = 1;
    whale.dot = {
      damagePerSec: 1000,
      remainingSec: 2,
      spreadOnDeath: false,
      spreadRadiusPx: 0,
      sourceTowerId: nearTower.id,
    };

    engine.state.phase = 'wave_active';
    engine.state.enemies.push(whale);
    engine.step(0.05);

    const expectedExp = ENEMY_DEFINITIONS.whale.expReward; // 85 > 50 (baseExpToLevel)
    expect(nearTower.level).toBe(2);
    expect(nearTower.pendingLevelUps).toBe(1);
    expect(nearTower.exp).toBe(expectedExp - 50);
    // Far tower is outside range so it gains 0 EXP
    expect(farTower.exp).toBe(0);
    expect(farTower.level).toBe(1);
  });
});
