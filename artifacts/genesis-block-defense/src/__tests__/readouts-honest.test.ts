import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { getTileCellsOf } from '@/systems/tileGen';
import { buildOfferCard } from '@/systems/bannerSystem';
import { DIFFICULTY_PRESETS, type SkillEffectKey } from '@/data/bannerRules';

const freeCells = (e: GameEngine) => getTileCellsOf(e.state.tiles[1]).filter((c) => e.canPlaceTowerAt(c));

describe('power preview', () => {
  it('counts only the power that reaches each tower', () => {
    const e = new GameEngine(1337);
    e.state.economy.fiat = 1000;
    for (let i = 0; i < 3; i++) e.placeTower(freeCells(e)[0], 'chain');
    e.updatePowerShares();
    expect(e.getPowerDelivery()).toEqual({ delivered: 0, shortTowers: 3 });
    e.placePowerBuilding(freeCells(e)[0], { kind: 'plant', plant: 'solar' });
    e.updatePowerShares();
    expect(e.getPowerDelivery()).toEqual({ delivered: e.getRigLoad().draw, shortTowers: 0 });
  });
});

describe('cards that change nothing yet', () => {
  const card = (id: SkillEffectKey, held: number) =>
    buildOfferCard(id, 'skill', held ? 'boost' : 'new_slot', 0, held, 'common', DIFFICULTY_PRESETS.standard, 1, []);

  it('warns between milestones, not before them or at the limit', () => {
    for (const id of ['chain_fork_chance', 'shred_max_stacks'] as SkillEffectKey[]) {
      for (const held of [6, 7, 8, 9, 10]) expect(card(id, held).noGainText).toBe('No gain until 12 boosts');
      expect(card(id, 5).noGainText).toBeUndefined();
      expect(card(id, 11).noGainText).toBeUndefined();
      expect(card(id, 12).noGainText).toBeUndefined();
      expect(card(id, 12).capWarningText).toBe('Already at max');
    }
    expect(card('chain_fork_chance', 1).noGainText).toBeUndefined();
  });

  it('shows Max Stacks in whole stacks', () => {
    expect(card('shred_max_stacks', 0)).toMatchObject({ valueAfter: '0 stacks', noGainText: 'No gain yet, counts toward the next stack' });
    expect(card('shred_max_stacks', 2)).toMatchObject({ valueBefore: '1 stacks', valueAfter: '1 stacks', noGainText: 'No gain yet, counts toward the next stack' });
    expect(card('shred_max_stacks', 1)).toMatchObject({ valueAfter: '1 stacks', noGainText: undefined });
  });
});
