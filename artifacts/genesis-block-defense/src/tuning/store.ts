import { LINKS, PARAMS, PARAM_BY_ID, type TuneParam } from './params';

/** Saved tuning: base values, link slider values and per-param locks. */
export interface TuneState {
  version: 1;
  base: Record<string, number>;
  links: Record<string, number>;
  locks: Record<string, boolean>;
}

export const STORAGE_KEY = 'gbd.tuning.v1';
export const PRESETS_KEY = 'gbd.tuning.presets';

/** Shipped values, captured before anything is applied. */
export const DEFAULTS: Record<string, number> = Object.fromEntries(PARAMS.map((p) => [p.id, p.get()]));

export function defaultState(): TuneState {
  return {
    version: 1,
    base: { ...DEFAULTS },
    links: Object.fromEntries(LINKS.map((l) => [l.id, 1])),
    locks: {},
  };
}

/** Combined link factor for one param (1 when locked or unlinked). */
export function linkFactor(s: TuneState, id: string): number {
  if (s.locks[id]) return 1;
  let f = 1;
  for (const l of LINKS) {
    const exp = l.members[id];
    if (!exp) continue;
    const v = s.links[l.id] ?? 1;
    if (v > 0) f *= Math.pow(v, exp);
  }
  return f;
}

function clampRound(p: TuneParam, v: number): number {
  let x = Math.min(p.max, Math.max(p.min, v));
  if (p.int) x = Math.round(x);
  else x = Number(x.toFixed(4));
  return x;
}

export function effectiveValue(s: TuneState, id: string): number {
  const p = PARAM_BY_ID.get(id)!;
  const base = s.base[id] ?? DEFAULTS[id];
  const f = linkFactor(s, id);
  const v = p.kind === 'growth' ? 1 + (base - 1) * f : base * f;
  return clampRound(p, v);
}

/** Sets a param's displayed (effective) value, back-computing its base through the links. */
export function setEffective(s: TuneState, id: string, v: number): TuneState {
  const p = PARAM_BY_ID.get(id)!;
  const f = linkFactor(s, id) || 1;
  const base = p.kind === 'growth' ? 1 + (v - 1) / f : v / f;
  return { ...s, base: { ...s.base, [id]: base } };
}

/** Folds every link into the base values and resets links to 1. */
export function bakeLinks(s: TuneState): TuneState {
  const base: Record<string, number> = {};
  for (const p of PARAMS) base[p.id] = effectiveValue(s, p.id);
  return { ...s, base, links: Object.fromEntries(LINKS.map((l) => [l.id, 1])) };
}

/** Writes effective values into the live game config objects. */
export function applyTuning(s: TuneState): void {
  for (const p of PARAMS) p.set(effectiveValue(s, p.id));
}

export function normalize(raw: unknown): TuneState {
  const d = defaultState();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<TuneState> & { effective?: Record<string, number> };
  const num = (o: unknown) =>
    Object.fromEntries(
      Object.entries((o as Record<string, unknown>) ?? {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)),
    ) as Record<string, number>;
  return {
    version: 1,
    base: { ...d.base, ...num(r.base ?? r.effective) },
    links: { ...d.links, ...num(r.links) },
    locks: { ...(r.locks ?? {}) },
  };
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadSaved(): TuneState {
  const ls = storage();
  if (!ls) return defaultState();
  try {
    const raw = ls.getItem(STORAGE_KEY);
    return raw ? normalize(JSON.parse(raw)) : defaultState();
  } catch {
    return defaultState();
  }
}

export function saveCurrent(s: TuneState): void {
  storage()?.setItem(STORAGE_KEY, JSON.stringify(s));
}

export function clearSaved(): void {
  storage()?.removeItem(STORAGE_KEY);
}

export function listPresets(): Record<string, TuneState> {
  try {
    const raw = storage()?.getItem(PRESETS_KEY);
    const obj = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, normalize(v)]));
  } catch {
    return {};
  }
}

export function savePreset(name: string, s: TuneState): void {
  const all = listPresets();
  all[name] = s;
  storage()?.setItem(PRESETS_KEY, JSON.stringify(all));
}

export function deletePreset(name: string): void {
  const all = listPresets();
  delete all[name];
  storage()?.setItem(PRESETS_KEY, JSON.stringify(all));
}

/** JSON for download. Includes effective values so the file is readable on its own. */
export function exportJson(s: TuneState, name = 'tuning'): string {
  const effective = Object.fromEntries(PARAMS.map((p) => [p.id, effectiveValue(s, p.id)]));
  const changed = Object.fromEntries(Object.entries(effective).filter(([id, v]) => v !== DEFAULTS[id]));
  return JSON.stringify({ name, exportedAt: new Date().toISOString(), ...s, effective, changedFromDefault: changed }, null, 2);
}

/** Applies saved tuning at boot, before the first match is created. */
export function bootTuning(): TuneState {
  const s = loadSaved();
  applyTuning(s);
  return s;
}
