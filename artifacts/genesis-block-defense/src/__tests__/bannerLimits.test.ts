import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { getTileCellsOf } from '@/systems/tileGen';
import { TOWER_SKILLS, type SkillEffectKey } from '@/data/bannerRules';
import { isBannerMaxed } from '@/systems/bannerSystem';

const skill = (entryId: string, boostTotal: number) => ({ entryId, kind: 'skill' as const, boostTotal });
const stat = (entryId: string, boostTotal: number) => ({ entryId, kind: 'stat' as const, boostTotal });

function setup(tier: number, slots: ReturnType<typeof skill | typeof stat>[], towers = 1) {
  const e = new GameEngine(1337);
  e.autoOpenBanners = true;
  e.state.economy.fiat = 1000;
  for (let i = 0; i < towers; i++) e.placeTower(getTileCellsOf(e.state.tiles[1]).filter((c) => e.canPlaceTowerAt(c))[0], 'long_range');
  const t = e.state.towers[0];
  t.tier = tier;
  t.slots = slots;
  return { e, t };
}
const event = (id: string) => ({ id, rarity: 'common' as const, source: 'event' as const, assignedTowerId: null, allowedTowerTypes: null, label: 'event', waveEarned: 1 });

describe('banners at their limit', () => {
  it('are never offered on full towers: 2 cards, then 1, then none', () => {
    const { e, t } = setup(4, [skill('relay_jammer', 6), stat('damage', 2), stat('accuracy', 1)]);
    expect(e.debugOpenBanner('common')!.cards.map((c) => c.entryId)).toEqual(['damage', 'accuracy']);
    expect(e.rerollActiveBanner()).toBe(true);
    expect(e.state.activeBanner!.cards.map((c) => c.entryId)).toEqual(['damage', 'accuracy']);
    t.slots[2].boostTotal = 100;
    const one = e.debugOpenBanner('common')!;
    expect(one.cards.map((c) => c.entryId)).toEqual(['damage']);
    expect(e.selectBannerCard(one.cards[0].id)).toBe(true);
    expect(t.slots[1].boostTotal).toBeGreaterThan(2); // the right slot grew
    expect(t.slots[0].boostTotal).toBe(6);
  });

  it('are left out while a slot is open, and three cards are still offered', () => {
    const { e, t } = setup(4, [skill('relay_jammer', 6)]);
    for (let i = 0; i < 100; i++) {
      const o = e.debugOpenBanner('common')!;
      expect(o.cards.length).toBe(3);
      expect(o.cards.some((c) => c.entryId === 'relay_jammer')).toBe(false);
      t.assignedBanners = [];
    }
  });

  it('never block play or cost a reroll when nothing is left, and the roll is used once a slot opens', () => {
    const { e, t } = setup(1, [skill('relay_jammer', 6)]);
    e.state.phase = 'between_waves';
    const rerolls = e.state.rerollsRemaining;
    expect(e.debugOpenBanner('common')!.cards.length).toBe(0);
    expect(e.rerollActiveBanner()).toBe(false);
    expect(e.state.rerollsRemaining).toBe(rerolls);
    e.dismissBanner();
    expect(e.openNextPendingBanner()).toBe(false);
    expect(e.state.activeBanner).toBeNull();
    expect(t.assignedBanners.length).toBe(1);
    // The next wave can start.
    expect(e.revealFrontierTile(e.state.frontier[0].id)).toBe(true);
    // A rig upgrade opens a slot, so the kept roll is drawn again with real cards.
    e.state.phase = 'between_waves';
    t.tier = 2;
    expect(e.openNextPendingBanner()).toBe(true);
    expect(e.state.activeBanner!.cards.length).toBe(3);
  });

  it('send event banners to a tower that can use them', () => {
    const { e, t } = setup(1, [skill('relay_jammer', 6)], 2);
    e.state.phase = 'between_waves';
    e.state.unassignedBanners.push(event('tok-ev'));
    expect(e.openNextPendingBanner()).toBe(true);
    expect(e.state.activeBanner!.targetTowerId).toBe(e.state.towers[1].id);
    e.dismissBanner();
    e.state.towers[1].slots = [skill('relay_jammer', 6)];
    expect(e.getEligibleBannerTowers(e.state.unassignedBanners[0])).toEqual([]);
    expect(e.openNextPendingBanner()).toBe(false);
    expect(e.state.unassignedBanners.length).toBe(1);
    expect(t.slots[0].boostTotal).toBe(6);
  });

  it('redraws a saved offer whose card stopped being useful', () => {
    const { e, t } = setup(1, []);
    const first = e.debugOpenBanner('common')!; // new-slot cards, not picked
    e.dismissBanner();
    t.slots = [stat('damage', 1)]; // the only slot filled by another roll
    const again = e.openBannerToken(first.token.id)!;
    expect(again.cards.every((c) => c.action === 'boost')).toBe(true);
  });

  it('keeps a banner with a second value until both are at their limit', () => {
    const { e, t } = setup(1, []);
    for (const [id, def] of Object.entries(TOWER_SKILLS)) {
      if (!def.second) continue;
      const s = skill(id as SkillEffectKey, 1);
      expect(isBannerMaxed(s, [s], e.state.difficultyConfig)).toBe(false);
    }
    t.slots = [stat('crit', 60)];
    expect(isBannerMaxed(t.slots[0], t.slots, e.state.difficultyConfig)).toBe(false);
  });
});
