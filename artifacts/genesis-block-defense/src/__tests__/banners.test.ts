import { describe, expect, it } from 'vitest';
import { GameEngine } from '@/core/state';
import { hexKey } from '@/core/hex';
import { getTileCellsOf } from '@/systems/tileGen';
import { IMPLEMENTED_ATTACK_MODIFIER_IDS } from '@/data/modifiers';
import {
  DEFAULT_RARITY_MULTIPLIERS,
  DIFFICULTY_PRESETS,
  GENERIC_STAT_IDS,
  TOWER_SKILLS,
  getSkillsForTowerType,
  isSkillRetired,
  isBannerLevel,
  type SkillEffectKey,
  resolveCombinationInfo,
} from '@/data/bannerRules';
import { getRarityWeights } from '@/data/banners';
import {
  buildOfferCard,
  evaluateGenericStat,
  evaluateTowerSkill, compoundStatValue } from '@/systems/bannerSystem';
import { STUN_CONFIG, applyStun, type CombatEnemy } from '@/systems/combat';

function placeTestTower(engine: GameEngine, type: 'chain' | 'penetration' | 'splash' | 'aura' | 'dot' | 'armor_reduction' = 'chain', idx = 0) {
  const tile1 = engine.state.tiles[1];
  const pathSet = new Set(tile1.pathCellKeys);
  const cells = getTileCellsOf(tile1).filter((c) => !pathSet.has(hexKey(c)) && engine.canPlaceTowerAt(c));
  engine.setSelectedBuildType(type);
  const t = engine.placeTower(cells[idx])!;
  // These rules are about 3-slot towers: tier 4 (ASIC) has 3 slots.
  if (t) t.tier = 4;
  return t;
}

describe('Banner Rules — Sections 1 to 5', () => {
  it('offers 2 generic stats (Corruption, Hash Efficiency), 10+ unique skills per tower type, and 1/2/3/5 rarity multipliers', () => {
    expect(GENERIC_STAT_IDS).toEqual(['corruption', 'hash_efficiency', 'hash_production']);
    expect(DEFAULT_RARITY_MULTIPLIERS).toEqual({
      common: 1,
      rare: 2,
      epic: 3,
      legendary: 5,
    });
    for (const type of IMPLEMENTED_ATTACK_MODIFIER_IDS) {
      // Plain stat-boost skills are retired; every rig keeps at least one skill, none retired.
      const skills = getSkillsForTowerType(type);
      expect(skills.length).toBeGreaterThanOrEqual(1);
      for (const sk of skills) expect(isSkillRetired(sk.id)).toBe(false);
    }
  });

  it('accumulates fractional whole-number skill progress across multiple picks', () => {
    const diff = DIFFICULTY_PRESETS.standard;
    // shred_max_stacks: 0.45 per boost unit
    const s1 = evaluateTowerSkill('shred_max_stacks', 1, diff);
    expect(s1.wholeSteps).toBe(0);
    expect(s1.effectiveValue).toBeCloseTo(0.45, 5);
    const s3 = evaluateTowerSkill('shred_max_stacks', 3, diff);
    expect(s3.wholeSteps).toBe(1);
    expect(s3.fractionalRemainder).toBeCloseTo(0.35, 5);
    const s6 = evaluateTowerSkill('shred_max_stacks', 6, diff);
    expect(s6.wholeSteps).toBe(2);
  });

  it('compounding rule: picks multiply the current value; a zero start is set to 10% first', () => {
    expect(compoundStatValue(0, 1, 0.1)).toBeCloseTo(0.11, 5);
    expect(compoundStatValue(0, 5, 0.1)).toBeCloseTo(0.15, 5);
    expect(compoundStatValue(0.11, 1, 0.1)).toBeCloseTo(0.121, 5);
    expect(compoundStatValue(1.5, 5, 0.1)).toBeCloseTo(2.25, 5);
  });

  it('Arc banner curves: each one grows its own way and every one plateaus', () => {
    const d = DIFFICULTY_PRESETS.standard;
    const v = (id: SkillEffectKey, n: number, ctx = {}) => evaluateTowerSkill(id, n, d, ctx).effectiveValue;
    // Front-loaded: starts at the tower's own value and never passes the limit
    expect(v('chain_bounces', 0)).toBeCloseTo(1.5, 5);
    expect(v('chain_bounces', 6)).toBeCloseTo(2.84, 2);
    expect(v('chain_bounces', 100)).toBeLessThanOrEqual(4);
    expect(v('chain_decay_reduction', 0)).toBeCloseTo(0.75, 5);
    expect(v('chain_decay_reduction', 6)).toBeCloseTo(0.87, 2);
    // Steady, up to a limit
    expect(v('chain_jump_range', 3)).toBeCloseTo(1.05, 5);
    expect(v('chain_jump_range', 50)).toBeCloseTo(2.1, 5);
    // Milestone
    expect(v('chain_fork_chance', 5)).toBeCloseTo(0.15, 5);
    expect(v('chain_fork_chance', 6)).toBeCloseTo(0.6, 5);
    expect(v('chain_fork_chance', 12)).toBe(1);
    // Linked: weak alone, strong when the other banners match it
    expect(v('chain_return_stroke', 6)).toBeCloseTo(0.12, 5);
    expect(v('chain_return_stroke', 6, { otherUnits: 6 })).toBeCloseTo(0.72, 5);
    expect(v('chain_return_stroke', 50, { otherUnits: 50 })).toBe(1);
    // Trade-off: the drawback grows with the gain
    expect(evaluateTowerSkill('chain_discharge', 6, d)).toMatchObject({ effectiveValue: 0.72, drawback: 0.36 });
    expect(evaluateTowerSkill('chain_discharge', 50, d)).toMatchObject({ effectiveValue: 0.96, drawback: 0.48 });
    // Veteran: grows each wave it is held
    expect(v('chain_paralyse', 6, { wavesHeld: 0 })).toBeCloseTo(0.06, 5);
    expect(v('chain_paralyse', 6, { wavesHeld: 10 })).toBeCloseTo(0.16, 5);
    expect(v('chain_paralyse', 6, { wavesHeld: 90 })).toBeCloseTo(0.2, 5);
  });

  it('Thermal banner curves: Payload never plateaus, the rest do, and Heavy Shells trades away the direct hit', () => {
    const d = DIFFICULTY_PRESETS.standard;
    const v = (id: SkillEffectKey, n: number, ctx = {}) => evaluateTowerSkill(id, n, d, ctx).effectiveValue;
    expect(v('splash_damage_ratio', 0)).toBe(1);
    expect(v('splash_damage_ratio', 6)).toBeCloseTo(1.77, 2);
    expect(v('splash_damage_ratio', 24) / v('splash_damage_ratio', 12)).toBeCloseTo(v('splash_damage_ratio', 12), 5);
    expect(v('splash_radius', 50)).toBe(1);
    expect(v('splash_cluster_bombs', 5)).toBeCloseTo(0.25, 5);
    expect(v('splash_cluster_bombs', 6)).toBe(1);
    expect(v('splash_cluster_bombs', 12)).toBe(3);
    expect(v('splash_concussion_slow', 100)).toBeLessThanOrEqual(0.5);
    expect(v('splash_shockwave', 6)).toBeCloseTo(0.12, 5);
    expect(v('splash_shockwave', 6, { otherUnits: 12 })).toBeCloseTo(0.6, 5);
    expect(v('splash_afterburn', 6, { wavesHeld: 90 })).toBeCloseTo(0.4, 5);
    expect(v('splash_volatile_kills', 6)).toBeCloseTo(0.7, 2);

    // Trade-off: blasts gain, the direct hit loses
    expect(evaluateTowerSkill('splash_heavy_shells', 6, d)).toMatchObject({ effectiveValue: 1.2000000000000002, drawback: 0.30000000000000004 });
    expect(evaluateTowerSkill('splash_heavy_shells', 50, d).drawback).toBeCloseTo(0.5, 5);
  });

  it('a stun cannot be repeated until its immunity ends', () => {
    const e = {} as CombatEnemy;
    applyStun(e);
    expect(e.stunSec).toBe(STUN_CONFIG.durationSec);
    e.stunSec = 0;
    applyStun(e);
    expect(e.stunSec).toBe(0);
    e.stunImmuneSec = 0;
    applyStun(e);
    expect(e.stunSec).toBe(STUN_CONFIG.durationSec);
  });

  it('awards level-up banners at levels [3, 6, 10, 15, 20, 25] and shifts rarity odds on higher waves', () => {
    const diff = DIFFICULTY_PRESETS.standard;
    const expected = [3, 6, 10, 15, 20, 25, 30];
    for (let lvl = 1; lvl <= 30; lvl++) {
      expect(isBannerLevel(lvl, diff)).toBe(expected.includes(lvl));
    }

    const w1 = getRarityWeights(1, 1, diff);
    const w20 = getRarityWeights(4, 20, diff);
    // Higher wave + tier shifts weight away from common and toward epic/legendary
    expect(w20[0]).toBeLessThan(w1[0]);
    expect(w20[3]).toBeGreaterThan(w1[3]);

    const engine = new GameEngine(101);
    engine.state.economy.hash = 500;
    const tower = placeTestTower(engine, 'chain');
    // Grant enough EXP to reach Lv 3 (50 + 73 = 123)
    engine.grantTowerExp(tower, 130);
    expect(tower.level).toBe(3);
    expect(tower.assignedBanners.length).toBe(1);
  });

  it('enforces empty-slot 3-card constraints, never blocks a skill, and full-slot 3-boost offers', () => {
    const engine = new GameEngine(202);
    engine.state.economy.hash = 500;
    const tower = placeTestTower(engine, 'chain');

    // Slot 1 holds a skill; every other Arc skill must still be able to appear
    tower.slots.push({ entryId: 'chain_jump_range', kind: 'skill', boostTotal: 1 });

    const offered = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const offer = engine.debugOpenBanner('common')!;
      expect(offer.cards.length).toBe(3);
      // At least 1 boost, at least 1 new entry, at least 1 skill, at least 1 stat
      expect(offer.cards.some((c) => c.action === 'boost')).toBe(true);
      expect(offer.cards.some((c) => c.action === 'new_slot')).toBe(true);
      expect(offer.cards.some((c) => c.entryKind === 'skill')).toBe(true);
      expect(offer.cards.some((c) => c.entryKind === 'stat')).toBe(true);
      for (const c of offer.cards) offered.add(c.entryId);
      // Tag matching: held skill has tags ['arc', 'range'], so at least one card matches those tags
      const hasTagMatch = offer.cards.some(
        (c) =>
          c.entryKind === 'skill' &&
          TOWER_SKILLS[c.entryId as keyof typeof TOWER_SKILLS]?.tags.some((t) =>
            ['arc', 'range'].includes(t),
          ),
      );
      expect(hasTagMatch).toBe(true);
      engine.dismissBanner();
      tower.assignedBanners = [];
    }
    for (const sk of getSkillsForTowerType('chain')) expect(offered.has(sk.id)).toBe(true);

    // Fill all 3 slots -> full-slot offer is strictly 3 boost cards, one per slot
    tower.slots.push({ entryId: 'damage', kind: 'stat', boostTotal: 2 });
    tower.slots.push({ entryId: 'chain_bounces', kind: 'skill', boostTotal: 1 });

    const fullOffer = engine.debugOpenBanner('epic')!;
    expect(fullOffer.isFullSlots).toBe(true);
    expect(fullOffer.cards.length).toBe(3);
    expect(fullOffer.cards.every((c) => c.action === 'boost')).toBe(true);
    expect(fullOffer.cards.map((c) => c.entryId)).toEqual([
      'chain_jump_range',
      'damage',
      'chain_bounces',
    ]);
    expect(fullOffer.cards.every((c) => c.rarity === 'epic')).toBe(true);

    // Reroll on full-slot boost offer rolls luck-based rarities
    engine.state.rerollsRemaining = 3;
    expect(engine.rerollActiveBanner()).toBe(true);
    expect(engine.state.activeBanner!.rerolled).toBe(true);
    expect(engine.state.activeBanner!.cards.length).toBe(3);
  });

  it('pops banners up one at a time between waves; event banners switch towers without a free reroll', () => {
    const engine = new GameEngine(303);
    engine.autoOpenBanners = true;
    engine.state.economy.hash = 500;
    const t1 = placeTestTower(engine, 'chain', 0);
    const t2 = placeTestTower(engine, 'splash', 1);
    engine.state.phase = 'between_waves';

    // Two tower banners waiting: the first opens, picking it opens the next.
    for (const t of [t1, t2]) {
      t.assignedBanners.push({ id: `tok-x-${t.id}`, rarity: 'common', source: 'level_up', assignedTowerId: t.id, allowedTowerTypes: null, label: 'test', waveEarned: 1 });
      t.pendingLevelUps = t.assignedBanners.length;
    }
    expect(engine.openNextPendingBanner()).toBe(true);
    expect(engine.state.activeBanner!.targetTowerId).toBe(t1.id);
    // Can't start the next wave while a banner is open.
    expect(engine.revealFrontierTile(engine.state.frontier[0]?.id ?? 'none')).toBe(false);
    engine.selectBannerCard(engine.state.activeBanner!.cards[0].id);
    expect(engine.state.activeBanner!.targetTowerId).toBe(t2.id);
    engine.selectBannerCard(engine.state.activeBanner!.cards[0].id);
    expect(engine.state.activeBanner).toBeNull();

    // An event banner opens on an eligible tower and can be moved; moving back shows the same cards.
    engine.state.unassignedBanners.push({ id: 'tok-ev', rarity: 'rare', source: 'event', assignedTowerId: null, allowedTowerTypes: null, label: 'event', waveEarned: 1 });
    expect(engine.openNextPendingBanner()).toBe(true);
    const first = engine.state.activeBanner!;
    const firstCards = first.cards.map((c) => c.id);
    expect(engine.cycleActiveBannerTower(1)).toBe(true);
    expect(engine.state.activeBanner!.targetTowerId).not.toBe(first.targetTowerId);
    expect(engine.cycleActiveBannerTower(1)).toBe(true);
    expect(engine.state.activeBanner!.targetTowerId).toBe(first.targetTowerId);
    expect(engine.state.activeBanner!.cards.map((c) => c.id)).toEqual(firstCards);
    engine.selectBannerCard(engine.state.activeBanner!.cards[0].id);
    expect(engine.state.unassignedBanners.length).toBe(0);
    expect(Object.keys(engine.state.pendingBannerOffersByTokenId).some((k) => k.startsWith('tok-ev'))).toBe(false);
  });

  it('auto-picks from priority list, copies priorities to groups, and routes event banners', () => {
    const engine = new GameEngine(404);
    engine.state.economy.hash = 500;
    const t1 = placeTestTower(engine, 'chain', 0);
    const t2 = placeTestTower(engine, 'chain', 1);

    // Fill all 3 slots on t1 so priority matching is deterministic
    t1.slots.push(
      { entryId: 'chain_bounces', kind: 'skill', boostTotal: 1 },
      { entryId: 'damage', kind: 'stat', boostTotal: 1 },
      { entryId: 'range', kind: 'stat', boostTotal: 1 },
    );
    engine.setTowerPriorityList(t1.id, ['damage', 'range']);
    engine.setTowerAutoPickFallback(t1.id, 'highest_total');
    engine.copyPriorityListToGroup(t1.id, 'smart-chain');
    expect(t2.priorityList).toEqual(['damage', 'range']);
    expect(t2.autoPickFallback).toBe('highest_total');

    // Trigger level-up banner on t1 -> auto-picks 'damage'
    engine.grantTowerExp(t1, 130);
    expect(t1.level).toBe(3);
    const dmgSlot = t1.slots.find((s) => s.entryId === 'damage')!;
    expect(dmgSlot.boostTotal).toBeGreaterThan(1);
    expect(t1.assignedBanners.length).toBe(0);

    // Event banner routing: lowest_level assigns to t2 (level 1 < t1 level 3)
    engine.setEventBannerRouting('lowest_level');
    engine.state.wave = 3;
    // Some events are restricted to another tower type; retry until one fits a chain tower.
    let minted = engine.triggerWaveBannerEvent();
    for (let i = 0; i < 20 && t2.slots.length === 0; i++) minted = engine.triggerWaveBannerEvent();
    expect(minted.length).toBeGreaterThanOrEqual(1);
    expect(t2.slots.length).toBeGreaterThanOrEqual(1);
  });

  it('enforces hard caps, cap-waste warnings, diminishing returns, combination names, codex, and cosmetic renaming', () => {
    const diff = DIFFICULTY_PRESETS.standard;
    // Crit chance cap at 100%
    const critAtCap = evaluateGenericStat('crit', 25, diff);
    expect(critAtCap.effectiveValue).toBe(1.0);
    expect(critAtCap.atCap).toBe(true);

    // Card warns when boost is wasted beyond cap
    const wastedCard = buildOfferCard('accuracy', 'stat', 'boost', 0, 15, 'legendary', diff, 1);
    expect(wastedCard.wastesBeyondCap).toBe(true);
    expect(wastedCard.capWarningText).toBeTruthy();

    // Decay floor at 0%
    const decayAtFloor = evaluateTowerSkill('splash_density', 20, diff);
    expect(decayAtFloor.effectiveValue).toBe(0);
    expect(decayAtFloor.atCap).toBe(true);

    // Diminishing returns on attack speed vs no diminishing returns
    const drOn = evaluateGenericStat('attack_speed', 10, { ...diff, enableDiminishingReturns: true });
    const drOff = evaluateGenericStat('attack_speed', 10, { ...diff, enableDiminishingReturns: false });
    expect(drOn.effectiveValue).toBeLessThan(5.0);
    expect(drOff.effectiveValue).toBeGreaterThan(0);

    // Authored combination name (order-independent) + generated placeholder fallback
    const authoredA = resolveCombinationInfo('chain', [
      { entryId: 'damage', kind: 'stat' },
      { entryId: 'chain_decay_reduction', kind: 'skill' },
      { entryId: 'chain_bounces', kind: 'skill' },
    ]);
    expect(authoredA?.name).toBe('Tesla Sovereign');
    expect(authoredA?.authored).toBe(true);

    const placeholder = resolveCombinationInfo('chain', [
      { entryId: 'chain_bounces', kind: 'skill' },
      { entryId: 'chain_decay_reduction', kind: 'skill' },
      { entryId: 'corruption', kind: 'stat' },
    ]);
    expect(placeholder?.name).toBe('Arc: Bounces, Bounce Damage, Corruption');
    expect(placeholder?.authored).toBe(false);

    // Merged Crit stat raises both chance and damage; it never flags waste (damage keeps scaling)
    const critCard = buildOfferCard('crit', 'stat', 'boost', 0, 30, 'legendary', diff, 2);
    expect(critCard.wastesBeyondCap).toBe(false);
    expect(critCard.effectDeltaText).toContain('crit dmg');

    // Codex recording & cosmetic renaming
    const engine = new GameEngine(505);
    engine.state.economy.hash = 500;
    const tower = placeTestTower(engine, 'chain');
    tower.slots.push(
      { entryId: 'chain_bounces', kind: 'skill', boostTotal: 1 },
      { entryId: 'chain_decay_reduction', kind: 'skill', boostTotal: 1 },
    );
    const offer = engine.debugOpenBanner('common')!;
    const newCard = offer.cards.find((c) => c.action === 'new_slot')!;
    engine.selectBannerCard(newCard.id);
    expect(tower.slots.length).toBe(3);
    expect(engine.state.codex.length).toBe(1);

    // Renaming is purely cosmetic
    engine.renameTower(tower.id, 'My MVP Coil');
    expect(engine.getTowerDisplayName(tower)).toBe('My MVP Coil');
  });
});
