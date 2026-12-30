import type { SeededRng } from '@/core/rng';
import { BASE_TOWER_CONFIG } from '@/data/towers';
import { type AttackModifierId } from '@/data/modifiers';
import {
  GENERIC_STATS,
  GENERIC_STAT_IDS,
  SKILL_HASH_CONFIG,
  CARD_TEXT,
  TOWER_SKILLS,
  getEntryRarityBoost,
  getSkillsForTowerType,
  getSkillsForTowerTypes,
  type BannerRarity,
  type DifficultyConfig,
  type GenericStatId,
  type GrowthCurve,
  type SkillEffectKey,
} from '@/data/bannerRules';
import {
  BANNER_CONFIG,
  rollBannerRarity,
  type ActiveBanner,
  type BannerOfferCard,
  type BannerToken,
} from '@/data/banners';

export interface TowerSlotEntry {
  entryId: string;
  kind: 'skill' | 'stat';
  /** Accumulated boost total (starts at 0, increases by banner rarity value each pick; no max level). */
  boostTotal: number;  /** Times this entry was picked (used to decide what survives a merge). */
  picks?: number;
  /** Compounding stat value (Hash Efficiency): starts at 1, each pick multiplies it by 1 + units x per-unit %. */
  value?: number;
  /** Waves this banner has been held (Veteran curve). */
  wavesHeld?: number;
  /** Sequence number of the latest pick (merge tie-break: most recent wins). */
  lastPick?: number;
  /** Skill that is off (not enough spare hash, or set to always off): no effect and no hash cost. */
  inactive?: boolean;
  /** Player setting for a skill: auto (default), always on (goes first for hash), or always off. */
  mode?: 'auto' | 'always_on' | 'always_off';
  /** Order the skill last turned on in; skills turn off newest first. */
  activeSeq?: number;
}

export interface StatEvalResult {
  effectiveValue: number;
  rawUncappedValue: number;
  cap: number | null;
  atCap: boolean;
}

export interface SkillEvalResult {
  effectiveValue: number;
  wholeSteps: number;
  fractionalRemainder: number;
  cap: number | null;
  atCap: boolean;
  /** What a Trade-off banner takes away. */
  drawback?: number;
  /** The banner's second value, if it has one. */
  second?: number;
}

/**
 * Evaluates a generic stat at a given boostTotal, applying hard caps and optional diminishing returns.
 */
export function evaluateGenericStat(
  statId: GenericStatId,
  boostTotal: number,
  difficulty: DifficultyConfig,
): StatEvalResult {
  const def = GENERIC_STATS[statId];
  const cap = difficulty.statCapOverrides[statId] ?? def.cap ?? null;
  const useDR = difficulty.enableDiminishingReturns && !!def.diminishingReturns && cap !== null;

  switch (statId) {
    case 'damage': {
      const mult = 1 + boostTotal * def.perBoostUnit;
      return {
        effectiveValue: BASE_TOWER_CONFIG.baseDamage * mult,
        rawUncappedValue: BASE_TOWER_CONFIG.baseDamage * mult,
        cap: null,
        atCap: false,
      };
    }
    case 'attack_speed': {
      const base = BASE_TOWER_CONFIG.baseAttackSpeed;
      const raw = base * (1 + boostTotal * def.perBoostUnit);
      if (cap === null) {
        return { effectiveValue: raw, rawUncappedValue: raw, cap: null, atCap: false };
      }
      if (useDR && boostTotal > 0) {
        const rate = def.diminishingRate ?? 0.16;
        const val = base + (cap - base) * (1 - Math.pow(1 - rate, boostTotal));
        return {
          effectiveValue: Math.min(cap, val),
          rawUncappedValue: raw,
          cap,
          atCap: val >= cap - 1e-4,
        };
      }
      const clamped = Math.min(cap, raw);
      return { effectiveValue: clamped, rawUncappedValue: raw, cap, atCap: raw >= cap - 1e-6 };
    }
    case 'range': {
      const base = BASE_TOWER_CONFIG.baseRangeHex;
      const raw = base + boostTotal * def.perBoostUnit;
      if (cap === null) {
        return { effectiveValue: raw, rawUncappedValue: raw, cap: null, atCap: false };
      }
      if (useDR && boostTotal > 0) {
        const rate = def.diminishingRate ?? 0.14;
        const val = base + (cap - base) * (1 - Math.pow(1 - rate, boostTotal));
        return {
          effectiveValue: Math.min(cap, val),
          rawUncappedValue: raw,
          cap,
          atCap: val >= cap - 1e-4,
        };
      }
      const clamped = Math.min(cap, raw);
      return { effectiveValue: clamped, rawUncappedValue: raw, cap, atCap: raw >= cap - 1e-6 };
    }
    case 'accuracy': {
      const base = BASE_TOWER_CONFIG.baseAccuracy;
      const raw = base + boostTotal * def.perBoostUnit;
      const ceiling = cap ?? 1.0;
      const clamped = Math.min(ceiling, raw);
      return { effectiveValue: clamped, rawUncappedValue: raw, cap: ceiling, atCap: raw >= ceiling - 1e-6 };
    }
    case 'hash_efficiency':
    case 'hash_production': {
      // Approximation from the total alone (one pick). Real value lives on the slot (slot.value).
      const raw = 1 + boostTotal * def.perBoostUnit;
      return { effectiveValue: raw, rawUncappedValue: raw, cap: null, atCap: false };
    }
    case 'crit':
    case 'corruption': {
      const base = statId === 'crit' ? BASE_TOWER_CONFIG.baseCritChance : 0;
      const raw = base + boostTotal * def.perBoostUnit;
      const ceiling = cap ?? 1.0;
      const clamped = Math.min(ceiling, raw);
      return { effectiveValue: clamped, rawUncappedValue: raw, cap: ceiling, atCap: raw >= ceiling - 1e-6 };
    }
  }
}

/** What a curve may need to know about the tower around the banner. */
export interface SkillContext {
  /** Boost units on the tower's other working banners (Linked). */
  otherUnits?: number;
  /** Waves the banner has been held (Veteran). */
  wavesHeld?: number;
}

/** Context for one banner from the slots of its tower. */
export function getSkillContext(slots: TowerSlotEntry[] | undefined, entryId: string): SkillContext {
  let otherUnits = 0;
  let wavesHeld = 0;
  for (const s of slots ?? []) {
    if (s.entryId === entryId) wavesHeld = s.wavesHeld ?? 0;
    else otherUnits += s.boostTotal;
  }
  return { otherUnits, wavesHeld };
}

/** Value of a growth curve at n boost units. */
export function evaluateCurve(c: GrowthCurve, n: number, ctx: SkillContext = {}): SkillEvalResult {
  let value = 0;
  let cap: number | null = null;
  let atCap = false;
  let drawback: number | undefined;
  switch (c.kind) {
    case 'snowball':
      value = c.base * Math.pow(1 + c.rate, n);
      break;
    case 'steady':
      cap = c.limit;
      value = Math.min(cap, n * c.perUnit);
      atCap = value >= cap - 1e-6;
      break;
    case 'front_loaded':
      value = c.base + (c.limit - c.base) * (1 - Math.pow(1 - c.rate, n));
      break;
    case 'milestone': {
      const reached = c.steps.filter((s) => n >= s.at - 1e-6).pop();
      value = reached?.value ?? n * c.perUnit;
      cap = c.steps[c.steps.length - 1].value;
      atCap = value >= cap - 1e-6;
      break;
    }
    case 'linked':
      cap = c.limit;
      value = Math.min(cap, n * c.perUnit + Math.min(n, ctx.otherUnits ?? 0) * c.perMatched);
      atCap = value >= cap - 1e-6;
      break;
    case 'trade_off': {
      const u = Math.min(n, c.maxUnits);
      value = u * c.perUnit;
      drawback = u > 0 ? (c.drawbackBase ?? 0) + u * c.drawbackPerUnit : 0;
      cap = c.maxUnits * c.perUnit;
      atCap = n >= c.maxUnits;
      break;
    }
    case 'veteran':
      cap = c.limit;
      value = n > 0 ? Math.min(cap, n * c.perUnit + (ctx.wavesHeld ?? 0) * c.perWave) : 0;
      atCap = value >= cap - 1e-6;
      break;
  }
  return { effectiveValue: value, wholeSteps: Math.floor(value), fractionalRemainder: 0, cap, atCap, drawback };
}

/**
 * Evaluates a tower skill at a given boostTotal, handling fractional accumulation
 * (whole steps each time total reaches 1) and hard caps / 0% decay floors.
 */
export function evaluateTowerSkill(
  skillId: SkillEffectKey,
  boostTotal: number,
  difficulty: DifficultyConfig,
  ctx: SkillContext = {},
): SkillEvalResult {
  const def = TOWER_SKILLS[skillId];
  const scale = difficulty.skillMagnitudeScale;
  if (def.curve) {
    const res = evaluateCurve(def.curve, boostTotal * scale, ctx);
    if (def.second) res.second = Math.min(def.second.limit, def.second.base + def.second.perUnit * boostTotal * scale);
    return res;
  }
  const rawProgress = boostTotal * def.perBoostUnit * scale;

  if (def.capDirection === 'min' && typeof def.baseValue === 'number') {
    // E.g. decay starts at baseValue (0.25 or 0.5) and decreases toward floor (0)
    const floor = def.cap ?? 0;
    const rawVal = def.baseValue - rawProgress;
    const clamped = Math.max(floor, rawVal);
    return {
      effectiveValue: clamped,
      wholeSteps: Math.floor(clamped),
      fractionalRemainder: 0,
      cap: floor,
      atCap: rawVal <= floor + 1e-6,
    };
  }

  let effectiveValue = rawProgress;
  let atCap = false;
  const cap = typeof def.cap === 'number' ? def.cap : null;
  if (cap !== null && def.capDirection !== 'min') {
    if (rawProgress >= cap - 1e-6) {
      effectiveValue = cap;
      atCap = true;
    }
  }

  if (def.fractional) {
    const wholeSteps = Math.floor(effectiveValue + 1e-9);
    const fractionalRemainder = Math.max(0, effectiveValue - wholeSteps);
    return {
      effectiveValue,
      wholeSteps,
      fractionalRemainder,
      cap,
      atCap,
    };
  }

  return {
    effectiveValue,
    wholeSteps: Math.floor(effectiveValue),
    fractionalRemainder: 0,
    cap,
    atCap,
  };
}

/** Crit multiplier from the merged Crit stat's boost total. */
/** Value a zero-start skill is set to by its first banner, before that banner's bonus applies. */
export const ZERO_START_VALUE = 0.1;

/**
 * Compounding rule: each pick multiplies the current value by 1 + units x per-unit %.
 * If the current value is 0, the pick first sets it to 10%, then applies its bonus
 * (common: 10% x 1.1 = 11%; legendary: 10% x 1.5 = 15%).
 */
export function compoundStatValue(current: number, units: number, perUnit: number): number {
  const start = current === 0 ? ZERO_START_VALUE : current;
  const next = start * (1 + units * perUnit);
  return Math.round(next * 10000) / 10000;
}

/** Starting value of a compounding entry before any banner (undefined if the entry doesn't compound). */
export function getCompoundBase(entryId: string): number | undefined {
  switch (entryId) {
    case 'hash_efficiency':
    case 'hash_production':
      return 1;
    default: {
      const def = TOWER_SKILLS[entryId as SkillEffectKey];
      return def?.compound ? 0 : undefined;
    }
  }
}

export function isCompoundEntry(entryId: string): boolean {
  return getCompoundBase(entryId) !== undefined;
}

/** Per-unit % of a compounding entry. */
export function getCompoundPerUnit(entryId: string): number {
  if (entryId === 'hash_efficiency' || entryId === 'hash_production') return GENERIC_STATS[entryId].perBoostUnit;
  return TOWER_SKILLS[entryId as SkillEffectKey]?.perBoostUnit ?? 0.1;
}

/** Current value of a compounding entry on a tower (its base if no slot holds it). */
export function getCompoundValue(slots: TowerSlotEntry[] | undefined, entryId: string): number {
  const base = getCompoundBase(entryId) ?? 0;
  const slot = slots?.find((s) => s.entryId === entryId);
  if (!slot) return base;
  return slot.value ?? compoundStatValue(base, slot.boostTotal, getCompoundPerUnit(entryId));
}

/** Hash per wave one skill slot costs: boost units x cost per unit, divided by Hash Efficiency. */
export function getSkillHashCost(boostTotal: number, efficiency: number): number {
  return Math.round((boostTotal * SKILL_HASH_CONFIG.costPerUnit / Math.max(efficiency, 1e-6)) * 10) / 10;
}

/** Total skill hash a tower draws from the player's shared pool each wave. */
export function getTowerSkillHashDraw(slots: TowerSlotEntry[] | undefined): number {
  const eff = getTowerHashEfficiency(slots);
  let total = 0;
  for (const s of slots ?? []) if (s.kind === 'skill' && !s.inactive) total += getSkillHashCost(s.boostTotal, eff);
  return Math.round(total * 10) / 10;
}

/** Slots after a card is picked, with the pick applied (used for hash previews). */
function slotsAfterPick(card: BannerOfferCard, slots: TowerSlotEntry[] | undefined): TowerSlotEntry[] {
  const next: TowerSlotEntry[] = (slots ?? []).map((s) => ({ ...s }));
  const existing = next.find((s) => s.entryId === card.entryId);
  if (existing) {
    existing.boostTotal = card.resultingTotal;
    existing.inactive = false;
    if (card.entryId === 'hash_efficiency') existing.value = compoundStatValue(getTowerHashEfficiency(slots), card.boostDelta, getCompoundPerUnit(card.entryId));
  } else {
    next.push({ kind: card.entryKind, entryId: card.entryId, boostTotal: card.boostDelta,
      ...(card.entryId === 'hash_efficiency' ? { value: compoundStatValue(1, card.boostDelta, getCompoundPerUnit(card.entryId)) } : {}) } as TowerSlotEntry);
  }
  return next;
}

/**
 * Hash check for a pick. The picked skill turns on only if the extra hash it needs fits in the
 * player's spare hash per wave (hash mined minus hash used by active skills).
 */
export function getPickHashCheck(card: BannerOfferCard, slots: TowerSlotEntry[] | undefined, spareHash: number): { before: number; after: number; extra: number; activates: boolean } {
  const before = getTowerSkillHashDraw(slots);
  const after = getTowerSkillHashDraw(slotsAfterPick(card, slots));
  const extra = Math.round((after - before) * 10) / 10;
  const activates = card.entryKind !== 'skill' || extra <= spareHash + 1e-6;
  return { before, after, extra, activates };
}

/** Card line: the hash this pick costs, and a warning if the skill would stay off. */
export function getCardHashText(card: BannerOfferCard, slots: TowerSlotEntry[] | undefined, spareHash: number): { text: string; short: boolean } {
  const c = getPickHashCheck(card, slots, spareHash);
  if (!c.activates) return { text: `Needs ${c.extra} hash (${Math.round(spareHash)} spare)`, short: true };
  return { text: `${c.extra} hash`, short: false };
}

/** Brownout: the tower's tile can't meet its full energy draw. */
export function isBrownedOut(tower: { powerShare?: number }): boolean {
  return tower.powerShare !== undefined && tower.powerShare < 1 - 1e-9;
}

/** Slots whose banners apply: none in a brownout, and skills that are off are left out. */
export function getWorkingSlots(tower: { slots?: TowerSlotEntry[]; powerShare?: number }): TowerSlotEntry[] {
  if (isBrownedOut(tower)) return [];
  return (tower.slots ?? []).filter((s) => !(s.kind === 'skill' && s.inactive));
}

/** A tower's Hash Production multiplier (1 with no picks). */
export function getTowerHashProduction(slots: TowerSlotEntry[] | undefined): number {
  return getCompoundValue(slots, 'hash_production');
}

/** A tower's Hash Efficiency (1 with no picks). */
export function getTowerHashEfficiency(slots: TowerSlotEntry[] | undefined): number {
  return getCompoundValue(slots, 'hash_efficiency');
}

export function getCritMultiplier(boostTotal: number): number {
  return BASE_TOWER_CONFIG.baseCritMultiplier + boostTotal * (GENERIC_STATS.crit.secondaryPerBoostUnit ?? 0);
}

function formatStatValue(statId: GenericStatId, val: number): string {
  switch (statId) {
    case 'damage':
      return `${val.toFixed(1)} dmg`;
    case 'attack_speed':
      return `${val.toFixed(2)}/s`;
    case 'range':
      return `${val.toFixed(2)} hex`;
    case 'accuracy':
    case 'crit':
    case 'corruption':
      return `${Math.round(val * 100)}%`;
    case 'hash_efficiency':
    case 'hash_production':
      return `x${val.toFixed(2)}`;
  }
}

function formatSkillValue(skillId: SkillEffectKey, evalRes: SkillEvalResult): string {
  const def = TOWER_SKILLS[skillId];
  if (def.fractional) {
    return `+${evalRes.wholeSteps} ${def.unitLabel} (${evalRes.effectiveValue.toFixed(2)})`;
  }
  if (def.unitLabel.includes('%')) {
    return `${Math.round(evalRes.effectiveValue * 100)}${def.unitLabel}`;
  }
  return `${evalRes.effectiveValue.toFixed(2)} ${def.unitLabel}`;
}

function formatDrawback(c: Extract<GrowthCurve, { kind: 'trade_off' }>, value: number): string {
  const pct = `${Math.round(value * 100)}%`;
  return c.drawbackSuffix ? `${c.drawbackLabel} ${pct} ${c.drawbackSuffix}` : `${c.drawbackLabel} −${pct}`;
}

/** Card value: a bare percentage, or a number with its unit. */
function formatCardValue(skillId: SkillEffectKey, value: number, second?: number): string {
  const { unitLabel: unit, second: extra } = TOWER_SKILLS[skillId];
  if (extra && second !== undefined) return `${Math.round(value * 100)}%, ${Number(second.toFixed(1))}${extra.unit}`;
  if (skillId === 'shred_corrosion') return `−${Number(value.toFixed(2))} armor`;
  if (skillId === 'shred_cripple_slow') return `${Number((value * 100).toFixed(1))}% per stack`;
  if (skillId === 'relay_cross_check') return `${Math.round(value * 100)}% per effect`;
  if (skillId === 'relay_tracer') return `−${Math.round(value * 100)}% dodge`;
  if (skillId === 'relay_split_signal' && value < 1) return `${Math.round(value * 100)}% for +1`;
  if (skillId === 'pierce_overpen') return `${Number((value * 100).toFixed(1))}%`;
  if (unit.includes('%')) return `${Math.round(value * 100)}%${unit.startsWith('%/s') ? '/s' : ''}`;
  return `${Number(value.toFixed(2))} ${unit}`;
}

/** True when a banner is at its limit, so another boost would do nothing. */
export function isBannerMaxed(slot: TowerSlotEntry, slots: TowerSlotEntry[] | undefined, difficulty: DifficultyConfig): boolean {
  if (slot.kind === 'stat') {
    // Crit damage keeps growing after crit chance reaches 100%.
    if (slot.entryId === 'crit') return false;
    return evaluateGenericStat(slot.entryId as GenericStatId, slot.boostTotal, difficulty).atCap;
  }
  const def = TOWER_SKILLS[slot.entryId as SkillEffectKey];
  if (!def || def.compound) return false;
  const now = evaluateTowerSkill(slot.entryId as SkillEffectKey, slot.boostTotal, difficulty, getSkillContext(slots, slot.entryId));
  return now.atCap && (!def.second || (now.second ?? 0) >= def.second.limit - 1e-6);
}

/** True when a banner roll can still do something for this tower: an open slot, or a banner below its limit. */
export function canUseBanner(slots: TowerSlotEntry[], maxSlots: number, difficulty: DifficultyConfig): boolean {
  return slots.length < maxSlots || slots.some((s) => !isBannerMaxed(s, slots, difficulty));
}

/** True when a saved offer no longer fits its tower: it is empty, or a card would do nothing. */
export function isOfferStale(offer: ActiveBanner, slots: TowerSlotEntry[], maxSlots: number, difficulty: DifficultyConfig): boolean {
  if (offer.cards.length === 0) return true;
  return offer.cards.some((c) => {
    const held = slots.find((s) => s.entryId === c.entryId);
    if (c.action === 'new_slot') return !!held || slots.length >= maxSlots;
    return !held || isBannerMaxed(held, slots, difficulty);
  });
}

export function buildOfferCard(
  entryId: string,
  entryKind: 'skill' | 'stat',
  action: 'new_slot' | 'boost',
  slotIndex: number,
  currentTotal: number,
  rarity: BannerRarity,
  difficulty: DifficultyConfig,
  cardSeq: number,
  slots?: TowerSlotEntry[],
): BannerOfferCard {
  const boostDelta = getEntryRarityBoost(entryId, entryKind, rarity);
  const resultingTotal = Number((currentTotal + boostDelta).toFixed(4));

  if (entryKind === 'stat') {
    const statId = entryId as GenericStatId;
    const def = GENERIC_STATS[statId];
    const before = evaluateGenericStat(statId, currentTotal, difficulty);
    const after = evaluateGenericStat(statId, resultingTotal, difficulty);

    let wastesBeyondCap = false;
    let capWarningText: string | undefined;
    if (after.cap !== null) {
      if (before.atCap) {
        wastesBeyondCap = true;
        capWarningText = 'Already at max';
      } else if (after.rawUncappedValue > after.cap + 1e-6 && !difficulty.enableDiminishingReturns) {
        wastesBeyondCap = true;
        capWarningText = 'Reaches max, some wasted';
      } else if (after.atCap && after.rawUncappedValue > after.cap + 1e-6) {
        wastesBeyondCap = true;
        capWarningText = 'Reaches max, some wasted';
      }
    }

    const deltaVal = after.effectiveValue - before.effectiveValue;
    let effectDeltaText: string;
    if (statId === 'crit') {
      const dmgDelta = (resultingTotal - currentTotal) * (def.secondaryPerBoostUnit ?? 0);
      effectDeltaText = `+${Math.round(deltaVal * 100)}% chance, +${Math.round(dmgDelta * 100)}% crit dmg`;
    } else if (statId === 'accuracy') {
      effectDeltaText = `-${Math.round(deltaVal * 100)}% evasion`;
    } else if (statId === 'corruption') {
      effectDeltaText = `+${Math.round(deltaVal * 100)}% armor ignored`;
    } else if (statId === 'hash_efficiency') {
      effectDeltaText = `+${Math.round((resultingTotal - currentTotal) * def.perBoostUnit * 100)}% efficiency`;
    } else if (statId === 'hash_production') {
      effectDeltaText = `+${Math.round((resultingTotal - currentTotal) * def.perBoostUnit * 100)}% hash mined`;
    } else if (statId === 'attack_speed') {
      effectDeltaText = `+${deltaVal.toFixed(2)}/s`;
    } else if (statId === 'range') {
      effectDeltaText = `+${deltaVal.toFixed(2)} hex`;
    } else {
      effectDeltaText = `+${deltaVal.toFixed(1)} dmg`;
    }

    return {
      id: `card-${cardSeq}-${entryId}`,
      entryId,
      entryKind,
      action,
      slotIndex,
      name: def.name,
      shortLabel: def.shortLabel,
      description: def.description,
      cardText: CARD_TEXT[statId] ?? def.description,
      ...(isCompoundEntry(statId)
        ? {
            valueBefore: `×${getCompoundValue(slots, statId).toFixed(2)}`,
            valueAfter: `×${(getCompoundValue(slots, statId) * (1 + boostDelta * def.perBoostUnit)).toFixed(2)}`,
          }
        : {
            valueBefore: currentTotal > 0 ? formatStatValue(statId, before.effectiveValue) : undefined,
            valueAfter: formatStatValue(statId, after.effectiveValue),
          }),
      accentHex: def.accentHex,
      rarity,
      boostDelta,
      currentTotal,
      resultingTotal,
      effectDeltaText,
      resultingEffectText:
        statId === 'crit'
          ? `${Math.round(after.effectiveValue * 100)}% chance, x${getCritMultiplier(resultingTotal).toFixed(2)} crit dmg`
          : formatStatValue(statId, after.effectiveValue),
      wastesBeyondCap: statId === 'crit' ? false : wastesBeyondCap,
      capWarningText: statId === 'crit' ? undefined : capWarningText,
    };
  }

  const skillId = entryId as SkillEffectKey;
  const def = TOWER_SKILLS[skillId];
  if (def.compound) {
    const pct = Math.round(boostDelta * def.perBoostUnit * 100);
    const zeroStart = getCompoundBase(skillId) === 0 && action === 'new_slot';
    return {
      id: `card-${cardSeq}-${entryId}`,
      entryId,
      entryKind,
      action,
      slotIndex,
      name: def.name,
      shortLabel: def.shortLabel,
      description: def.description,
      cardText: CARD_TEXT[skillId] ?? def.description,
      valueAfter: `+${pct}%`,
      accentHex: def.accentHex,
      rarity,
      boostDelta,
      currentTotal,
      resultingTotal,
      effectDeltaText: zeroStart ? `Sets to ${Math.round(ZERO_START_VALUE * (1 + boostDelta * def.perBoostUnit) * 1000) / 10}%` : `+${pct}% of current`,
      resultingEffectText: `Boost ${resultingTotal}`,
      wastesBeyondCap: false,
      tags: def.tags,
    };
  }
  const ctx = getSkillContext(slots, skillId);
  const before = evaluateTowerSkill(skillId, currentTotal, difficulty, ctx);
  const after = evaluateTowerSkill(skillId, resultingTotal, difficulty, ctx);

  let wastesBeyondCap = false;
  let capWarningText: string | undefined;
  if (after.cap !== null) {
    if (before.atCap && (!def.second || (before.second ?? 0) >= def.second.limit - 1e-6)) {
      wastesBeyondCap = true;
      capWarningText =
        'Already at max';
    } else if (after.atCap && !def.curve) {
      const rawAfter =
        def.capDirection === 'min' && typeof def.baseValue === 'number'
          ? def.baseValue - resultingTotal * def.perBoostUnit * difficulty.skillMagnitudeScale
          : resultingTotal * def.perBoostUnit * difficulty.skillMagnitudeScale;
      const overshot =
        def.capDirection === 'min' ? rawAfter < after.cap - 1e-6 : rawAfter > after.cap + 1e-6;
      if (overshot) {
        wastesBeyondCap = true;
        capWarningText =
          'Reaches max, some wasted';
      }
    }
  }

  // Max Stacks only counts whole stacks, so its card shows whole stacks too.
  const shown = (v: number) => (skillId === 'shred_max_stacks' ? Math.floor(v + 1e-9) : v);
  let noGainText: string | undefined;
  if (!wastesBeyondCap && def.curve?.kind === 'milestone' && shown(after.effectiveValue) <= shown(before.effectiveValue)) {
    const units = resultingTotal * difficulty.skillMagnitudeScale;
    const next = def.curve.steps.find((s) => s.at > units + 1e-6);
    noGainText =
      after.effectiveValue > before.effectiveValue
        ? 'No gain yet, counts toward the next stack'
        : `No gain until ${Math.ceil((next?.at ?? units) / difficulty.skillMagnitudeScale - 1e-6)} boosts`;
  }

  let effectDeltaText: string;
  if (def.fractional) {
    const rawStepDelta = boostDelta * def.perBoostUnit * difficulty.skillMagnitudeScale;
    const wholeGain = after.wholeSteps - before.wholeSteps;
    effectDeltaText =
      wholeGain > 0
        ? `+${rawStepDelta.toFixed(2)} (+${wholeGain} ${def.unitLabel})`
        : `+${rawStepDelta.toFixed(2)} progress`;
  } else if (def.capDirection === 'min') {
    const reduction = before.effectiveValue - after.effectiveValue;
    effectDeltaText = `-${Math.round(reduction * 100)}% decay`;
  } else if (def.unitLabel.includes('%')) {
    const gain = after.effectiveValue - before.effectiveValue;
    effectDeltaText = `+${Math.round(gain * 100)}${def.unitLabel}`;
  } else {
    const gain = after.effectiveValue - before.effectiveValue;
    effectDeltaText = `+${gain.toFixed(2)} ${def.unitLabel}`;
  }
  if (after.drawback && def.curve?.kind === 'trade_off') effectDeltaText += `, ${formatDrawback(def.curve, after.drawback - (before.drawback ?? 0))}`;

  return {
    id: `card-${cardSeq}-${entryId}`,
    entryId,
    entryKind,
    action,
    slotIndex,
    name: def.name,
    shortLabel: def.shortLabel,
    description: def.description,
    cardText: CARD_TEXT[skillId] ?? def.description,
    valueBefore: before.effectiveValue > 0 ? formatCardValue(skillId, shown(before.effectiveValue), before.second) : undefined,
    valueAfter: formatCardValue(skillId, shown(after.effectiveValue), after.second),
    drawbackText: after.drawback && def.curve?.kind === 'trade_off' ? formatDrawback(def.curve, after.drawback) : undefined,
    accentHex: def.accentHex,
    rarity,
    boostDelta,
    currentTotal,
    resultingTotal,
    effectDeltaText,
    resultingEffectText: formatSkillValue(skillId, after),
    fractional: def.fractional,
    currentWholeSteps: def.fractional ? before.wholeSteps : undefined,
    resultingWholeSteps: def.fractional ? after.wholeSteps : undefined,
    wastesBeyondCap,
    capWarningText,
    noGainText,
    tags: def.tags,
  };
}

/**
 * Generates the 3-card banner offer for a tower according to Section 3 rules.
 */
export function generateTowerBannerOffer(
  towerId: string,
  towerType: AttackModifierId | AttackModifierId[],
  towerLevel: number,
  slots: TowerSlotEntry[],
  token: BannerToken,
  wave: number,
  rng: SeededRng,
  difficulty: DifficultyConfig,
  nextSeq: () => number,
  isFullSlotLuckReroll: boolean = false,
  maxSlots: number = BANNER_CONFIG.maxSlots,
): ActiveBanner {
  const skillTypes = Array.isArray(towerType) ? towerType : [towerType];
  const isFullSlots = slots.length >= maxSlots;

  // Full slots: one boost per banner that is still below its limit (so 0 to 3 cards).
  // On reroll of a boost-only offer, each card gets a luck-rolled rarity.
  if (isFullSlots) {
    const levelTier = Math.max(1, Math.floor(towerLevel / 3));
    const cards = slots.slice(0, maxSlots).flatMap((slot, idx) => {
      if (isBannerMaxed(slot, slots, difficulty)) return [];
      const cardRarity = isFullSlotLuckReroll
        ? rollBannerRarity(levelTier, wave, rng, difficulty)
        : token.rarity;
      return buildOfferCard(
        slot.entryId,
        slot.kind,
        'boost',
        idx,
        slot.boostTotal,
        cardRarity,
        difficulty,
        nextSeq(),
        slots,
      );
    });
    return {
      id: `banner-${nextSeq()}`,
      token,
      targetTowerId: towerId,
      isFullSlots: true,
      cards,
      rerolled: isFullSlotLuckReroll,
    };
  }

  // Empty slots (< 3): build candidate pools with tag weighting (no skill blocks another)
  const heldEntryIds = new Set(slots.map((s) => s.entryId));
  const heldSkillIds = slots.filter((s) => s.kind === 'skill').map((s) => s.entryId as SkillEffectKey);
  const heldTags = new Set<string>();

  for (const sid of heldSkillIds) {
    const def = TOWER_SKILLS[sid];
    if (!def) continue;
    for (const tag of def.tags) heldTags.add(tag);
  }

  // Available new skills (not held). No skill blocks another.
  const allTowerSkills = getSkillsForTowerTypes(skillTypes).filter(
    (s) =>
      !heldEntryIds.has(s.id),
  );
  const tagMatchingSkills =
    heldTags.size > 0
      ? allTowerSkills.filter((s) => s.tags.some((t) => heldTags.has(t)))
      : [];
  const nonMatchingSkills =
    heldTags.size > 0
      ? allTowerSkills.filter((s) => !s.tags.some((t) => heldTags.has(t)))
      : allTowerSkills;

  // Available new stats (not already held)
  const availableNewStats = GENERIC_STAT_IDS.filter((id) => !heldEntryIds.has(id));

  // Existing slots available for boost (banners at their limit are left out)
  const existingBoostSlots = slots
    .map((s, idx) => ({ slot: s, idx }))
    .filter((e) => !isBannerMaxed(e.slot, slots, difficulty));

  const firstEmptySlot = slots.length;

  interface PickedSpec {
    entryId: string;
    entryKind: 'skill' | 'stat';
    action: 'new_slot' | 'boost';
    slotIndex: number;
    currentTotal: number;
  }

  const picked: PickedSpec[] = [];
  const usedIds = new Set<string>();

  const pickWeightedNewSkill = (requireTagMatch: boolean): PickedSpec | null => {
    const matchingAvail = tagMatchingSkills.filter((s) => !usedIds.has(s.id));
    const nonMatchingAvail = nonMatchingSkills.filter((s) => !usedIds.has(s.id));

    if (requireTagMatch && matchingAvail.length > 0) {
      const chosen = rng.pick(matchingAvail);
      usedIds.add(chosen.id);
      return {
        entryId: chosen.id,
        entryKind: 'skill',
        action: 'new_slot',
        slotIndex: firstEmptySlot,
        currentTotal: 0,
      };
    }

    if (matchingAvail.length > 0 && nonMatchingAvail.length > 0) {
      // 60% weight toward tag-matching skills
      const pool = rng.chance(BANNER_CONFIG.tagMatchWeight) ? matchingAvail : nonMatchingAvail;
      const chosen = rng.pick(pool);
      usedIds.add(chosen.id);
      return {
        entryId: chosen.id,
        entryKind: 'skill',
        action: 'new_slot',
        slotIndex: firstEmptySlot,
        currentTotal: 0,
      };
    }

    const fallback = matchingAvail.length > 0 ? matchingAvail : nonMatchingAvail;
    if (fallback.length === 0) return null;
    const chosen = rng.pick(fallback);
    usedIds.add(chosen.id);
    return {
      entryId: chosen.id,
      entryKind: 'skill',
      action: 'new_slot',
      slotIndex: firstEmptySlot,
      currentTotal: 0,
    };
  };

  const pickNewStat = (): PickedSpec | null => {
    const avail = availableNewStats.filter((id) => !usedIds.has(id));
    if (avail.length === 0) return null;
    const chosen = rng.pick(avail);
    usedIds.add(chosen);
    return {
      entryId: chosen,
      entryKind: 'stat',
      action: 'new_slot',
      slotIndex: firstEmptySlot,
      currentTotal: 0,
    };
  };

  const pickBoost = (preferredKind?: 'skill' | 'stat'): PickedSpec | null => {
    let avail = existingBoostSlots.filter((e) => !usedIds.has(e.slot.entryId));
    if (preferredKind) {
      const filtered = avail.filter((e) => e.slot.kind === preferredKind);
      if (filtered.length > 0) avail = filtered;
    }
    if (avail.length === 0) return null;
    const chosen = rng.pick(avail);
    usedIds.add(chosen.slot.entryId);
    return {
      entryId: chosen.slot.entryId,
      entryKind: chosen.slot.kind,
      action: 'boost',
      slotIndex: chosen.idx,
      currentTotal: chosen.slot.boostTotal,
    };
  };

  // Rule 1: If tower has existing entries that can still grow, guarantee at least 1 boost card.
  if (existingBoostSlots.length > 0) {
    const b = pickBoost();
    if (b) picked.push(b);
  }

  // Rule 2: Guarantee at least 1 skill and at least 1 stat when both are available,
  // and at least 1 new entry overall, and at least 1 tag-matching skill when tower holds tags.
  const hasSkillAlready = picked.some((p) => p.entryKind === 'skill');
  const hasStatAlready = picked.some((p) => p.entryKind === 'stat');

  if (!hasSkillAlready && allTowerSkills.length > 0) {
    const s = pickWeightedNewSkill(tagMatchingSkills.length > 0);
    if (s) picked.push(s);
  } else if (tagMatchingSkills.length > 0 && picked.length < BANNER_CONFIG.offerSize) {
    // Ensure at least one card matches tower's current tags
    const alreadyMatchesTag = picked.some(
      (p) =>
        p.entryKind === 'skill' &&
        TOWER_SKILLS[p.entryId as SkillEffectKey]?.tags.some((t) => heldTags.has(t)),
    );
    if (!alreadyMatchesTag) {
      const s = pickWeightedNewSkill(true);
      if (s) picked.push(s);
    }
  }

  if (!hasStatAlready && availableNewStats.length > 0 && picked.length < BANNER_CONFIG.offerSize) {
    const st = pickNewStat();
    if (st) picked.push(st);
  }

  // Guarantee at least 1 new entry if somehow only boosts were picked
  if (!picked.some((p) => p.action === 'new_slot') && picked.length < BANNER_CONFIG.offerSize) {
    const nextNew = pickWeightedNewSkill(tagMatchingSkills.length > 0) ?? pickNewStat();
    if (nextNew) picked.push(nextNew);
  }

  // Fill remaining slots up to 3 with a balanced mix of new skills, new stats, and boosts
  let guard = 0;
  while (picked.length < BANNER_CONFIG.offerSize && guard < 12) {
    guard++;
    const roll = rng.next();
    let candidate: PickedSpec | null = null;
    if (roll < 0.5) {
      candidate = pickWeightedNewSkill(false) ?? pickNewStat() ?? pickBoost();
    } else if (roll < 0.8) {
      candidate = pickNewStat() ?? pickWeightedNewSkill(false) ?? pickBoost();
    } else {
      candidate = pickBoost() ?? pickWeightedNewSkill(false) ?? pickNewStat();
    }
    if (!candidate) break;
    picked.push(candidate);
  }

  const ordered = rng.shuffle(picked);
  const cards = ordered.map((spec) =>
    buildOfferCard(
      spec.entryId,
      spec.entryKind,
      spec.action,
      spec.slotIndex,
      spec.currentTotal,
      token.rarity,
      difficulty,
      nextSeq(),
      slots,
    ),
  );

  return {
    id: `banner-${nextSeq()}`,
    token,
    targetTowerId: towerId,
    isFullSlots: false,
    cards,
    rerolled: false,
  };
}
