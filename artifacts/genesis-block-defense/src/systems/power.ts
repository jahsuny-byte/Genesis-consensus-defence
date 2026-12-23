import { POWER_SOURCES, POWER_SOURCE_ORDER, STORAGE_TIERS, type PowerSourceId } from '@/data/economy';

/**
 * Power buildings placed on map cells. They block creeps like towers, never move, and
 * refund POWER_BUILD_CONFIG.demolishRefund of their fiat cost when demolished.
 * The mempool keeps its starter grid (the economy's powerSource and storageLevel).
 */
export type PowerKind = 'plant' | 'battery';

export interface PowerBuilding {
  id: string;
  kind: PowerKind;
  /** Plant type, for plants. */
  plant?: PowerSourceId;
  /** Battery tier (1..4), for batteries. */
  batteryLevel?: number;
  q: number;
  r: number;
  /** Tile the building stands on. Its energy reaches this tile only. */
  tileId: string;
  costFiat: number;
  /** Switched off: makes no energy and no smog. A restarting plant is still off. */
  off?: boolean;
  /** Restarting: wave the plant is running again from. */
  onFromWave?: number;
  /** Ran at some point in the latest wave, so its smog counts even if switched off since. */
  ranThisWave?: boolean;
  /** Permanent upgrade picked for this plant (one per plant). */
  upgrade?: PlantUpgradeId;
  /** Wave this battery's overclock runs in. */
  overclockWave?: number;
}

export type PlantUpgradeId = 'output' | 'filter' | 'storage';

/** Plant upgrades. A plant takes one, for good. All numbers are placeholders. */
export const PLANT_UPGRADE_CONFIG = {
  /** Cost as a share of the plant's build cost. */
  costShare: 0.6,
  outputPower: 1.5,
  outputSmog: 1.5,
  filterPower: 0.85,
  filterSmog: 0.5,
  /** Hours of the plant's own output it can store, and feed back per wave. */
  storageHours: 2,
};

/** Every plant can grow. Dirty plants can clean up instead; clean plants can store instead. */
export function getPlantUpgradeOptions(plant: PowerSourceId): PlantUpgradeId[] {
  return ['output', POWER_SOURCES[plant].pollutionPerWave > 0 ? 'filter' : 'storage'];
}

const PLANT_UPGRADE_NAMES: Record<PowerSourceId, Partial<Record<PlantUpgradeId, string>>> = {
  solar: { output: 'Sun trackers', storage: 'Battery wall' },
  wind: { output: 'Longer blades', storage: 'Battery wall' },
  hydro: { output: 'Extra turbine', storage: 'Pumped storage' },
  gas: { output: 'Bigger turbine', filter: 'Clean burner' },
  coal: { output: 'Bigger boiler', filter: 'Smoke filter' },
};
export function plantUpgradeName(plant: PowerSourceId, up: PlantUpgradeId): string {
  return PLANT_UPGRADE_NAMES[plant][up] ?? up;
}

export function plantUpgradeCost(plant: PowerSourceId): number {
  return Math.round(powerBuildCost({ kind: 'plant', plant }) * PLANT_UPGRADE_CONFIG.costShare);
}

export interface PowerSpec { production: number; pollution: number; capacity: number; maxDischarge: number }

/** What a placed building gives when it is running, with its upgrade. */
export function powerSpec(b: Pick<PowerBuilding, 'kind' | 'plant' | 'batteryLevel' | 'upgrade'>): PowerSpec {
  if (b.kind === 'battery') {
    const t = storageTier(b.batteryLevel);
    return { production: 0, pollution: 0, capacity: t.capacity, maxDischarge: t.maxDischargePerWave };
  }
  const d = POWER_SOURCES[b.plant ?? 'solar'];
  const U = PLANT_UPGRADE_CONFIG;
  const power = b.upgrade === 'output' ? U.outputPower : b.upgrade === 'filter' ? U.filterPower : 1;
  const smog = b.upgrade === 'output' ? U.outputSmog : b.upgrade === 'filter' ? U.filterSmog : 1;
  const stored = b.upgrade === 'storage' ? d.production * U.storageHours : 0;
  return { production: d.production * power, pollution: Math.round(d.pollutionPerWave * smog), capacity: stored, maxDischarge: stored };
}

function storageTier(level: number | undefined) {
  return STORAGE_TIERS[Math.max(0, Math.min(STORAGE_TIERS.length - 1, (level ?? 1) - 1))];
}

/** Extra fire rate and hash from emptying a battery, by battery tier. Placeholders. */
export const OVERCLOCK_CONFIG = { bonus: [0.25, 0.35, 0.5, 0.75] as number[] };

export function overclockBonus(batteryLevel: number | undefined): number {
  const i = Math.max(0, Math.min(OVERCLOCK_CONFIG.bonus.length - 1, (batteryLevel ?? 1) - 1));
  return OVERCLOCK_CONFIG.bonus[i];
}

/** Best overclock running on each tile in this wave. Batteries on one tile do not stack. */
export function getTileOverclocks(buildings: PowerBuilding[] | undefined, wave: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of buildings ?? []) {
    if (b.kind !== 'battery' || b.overclockWave !== wave) continue;
    out.set(b.tileId, Math.max(out.get(b.tileId) ?? 0, overclockBonus(b.batteryLevel)));
  }
  return out;
}

export interface PowerSelection {
  kind: PowerKind;
  plant?: PowerSourceId;
  batteryLevel?: number;
}

export const POWER_BUILD_CONFIG = {
  demolishRefund: 0.8,
  /** Floor on build cost (the cheapest tiers used to be free starters). */
  minPlantCostFiat: 40,
  minBatteryCostFiat: 30,
};

/** Plants with an on/off switch, and the full waves each needs to restart (0 = instant). */
export const PLANT_SWITCH: Partial<Record<PowerSourceId, { restartWaves: number }>> = {
  gas: { restartWaves: 0 },
  coal: { restartWaves: 1 },
};

/** Smog a player made this wave: every plant that ran, even if it was switched off part-way. */
export function getWavePollution(econ: { powerSource: PowerSourceId; powerBuildings?: PowerBuilding[]; demolishedPollution?: number }): number {
  let sum = POWER_SOURCES[econ.powerSource].pollutionPerWave + (econ.demolishedPollution ?? 0);
  for (const b of econ.powerBuildings ?? []) {
    if (b.kind === 'plant' && (!b.off || b.ranThisWave)) sum += powerSpec(b).pollution;
  }
  return sum;
}

export function powerBuildCost(sel: PowerSelection): number {
  if (sel.kind === 'plant') {
    return Math.max(POWER_BUILD_CONFIG.minPlantCostFiat, POWER_SOURCES[sel.plant ?? 'solar'].upgradeCostFiat);
  }
  const tier = STORAGE_TIERS[Math.max(0, Math.min(STORAGE_TIERS.length - 1, (sel.batteryLevel ?? 1) - 1))];
  return Math.max(POWER_BUILD_CONFIG.minBatteryCostFiat, tier.upgradeCostFiat);
}

export function powerBuildingName(b: PowerSelection): string {
  if (b.kind === 'plant') return POWER_SOURCES[b.plant ?? 'solar'].name;
  return STORAGE_TIERS[Math.max(0, (b.batteryLevel ?? 1) - 1)]?.name ?? 'Battery';
}

export interface PowerTotals {
  production: number;
  pollution: number;
  capacity: number;
  maxDischarge: number;
}

/** Starter grid at the mempool plus every placed plant and battery. */
export function getPowerTotals(econ: {
  powerSource: PowerSourceId;
  storageLevel: number;
  powerBuildings?: PowerBuilding[];
}): PowerTotals {
  const starter = POWER_SOURCES[econ.powerSource];
  const store = STORAGE_TIERS[Math.max(0, Math.min(STORAGE_TIERS.length - 1, econ.storageLevel - 1))];
  let production = starter.production;
  let pollution = starter.pollutionPerWave;
  let capacity = store.capacity;
  let maxDischarge = store.maxDischargePerWave;
  for (const b of econ.powerBuildings ?? []) {
    const d = powerSpec(b);
    // A stopped plant makes nothing, but its storage still works.
    if (!b.off) {
      production += d.production;
      pollution += d.pollution;
    }
    capacity += d.capacity;
    maxDischarge += d.maxDischarge;
  }
  return {
    production,
    pollution,
    capacity,
    maxDischarge,
  };
}

/** Best plant tier a player has placed (for bots choosing what to build next). */
export function highestPlantIdx(buildings: PowerBuilding[] | undefined, starter: PowerSourceId): number {
  let best = POWER_SOURCE_ORDER.indexOf(starter);
  for (const b of buildings ?? []) if (b.kind === 'plant') best = Math.max(best, POWER_SOURCE_ORDER.indexOf(b.plant ?? 'solar'));
  return best;
}

/** A tower's place and energy draw, for working out tile brownouts. */
export interface TowerPowerNeed {
  id: string;
  q: number;
  r: number;
  tileId: string;
  draw: number;
}

/**
 * Per-tile power. A tile is supplied only by its own plants, then its own batteries
 * (battery output is limited by each battery's discharge rate and by stored energy).
 * The mempool tile also gets the starter grid. Within a tile, towers nearest a plant
 * are served first. Returns the share of each tower's draw that is met (1 = fully powered).
 * A tower with a share below 1 is browned out.
 */
export function computeTowerPowerShares(
  econ: { powerSource: PowerSourceId; storageLevel: number; energy: number; powerBuildings?: PowerBuilding[] },
  towers: TowerPowerNeed[],
  baseTileId: string | null,
): Map<string, number> {
  const shares = new Map<string, number>();
  const byTile = new Map<string, TowerPowerNeed[]>();
  for (const t of towers) {
    const list = byTile.get(t.tileId) ?? [];
    list.push(t);
    byTile.set(t.tileId, list);
  }
  let stored = Math.max(0, econ.energy);
  const tileIds = [...byTile.keys()].sort();
  for (const tileId of tileIds) {
    const list = byTile.get(tileId)!;
    const sources = (econ.powerBuildings ?? []).filter((b) => b.tileId === tileId && (!b.off || powerSpec(b).maxDischarge > 0));
    let generation = sources.reduce((n, b) => n + (b.off ? 0 : powerSpec(b).production), 0);
    let discharge = sources.reduce((n, b) => n + powerSpec(b).maxDischarge, 0);
    if (tileId === baseTileId) {
      generation += POWER_SOURCES[econ.powerSource].production;
      discharge += STORAGE_TIERS[Math.max(0, Math.min(STORAGE_TIERS.length - 1, econ.storageLevel - 1))].maxDischargePerWave;
    }
    const dist = (t: TowerPowerNeed) =>
      sources.length === 0
        ? 0
        : Math.min(...sources.map((b) => (Math.abs(b.q - t.q) + Math.abs(b.r - t.r) + Math.abs(b.q + b.r - t.q - t.r)) / 2));
    list.sort((a, b) => dist(a) - dist(b) || (a.id < b.id ? -1 : 1));
    const fromBattery = Math.min(discharge, stored);
    let supply = generation + fromBattery;
    let usedBattery = 0;
    for (const t of list) {
      const got = Math.min(t.draw, supply);
      shares.set(t.id, t.draw > 0 ? got / t.draw : 1);
      supply -= got;
    }
    usedBattery = Math.max(0, Math.min(fromBattery, generation + fromBattery - supply - generation));
    stored -= usedBattery;
  }
  return shares;
}
