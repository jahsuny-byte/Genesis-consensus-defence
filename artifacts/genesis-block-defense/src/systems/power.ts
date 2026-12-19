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
  /** Production-weighted efficiency. */
  efficiency: number;
  billFiat: number;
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
  let weighted = starter.production * starter.efficiency;
  let billFiat = starter.fiatCostPerWave;
  let pollution = starter.pollutionPerWave;
  let capacity = store.capacity;
  let maxDischarge = store.maxDischargePerWave;
  for (const b of econ.powerBuildings ?? []) {
    if (b.kind === 'plant') {
      const d = POWER_SOURCES[b.plant ?? 'solar'];
      production += d.production;
      weighted += d.production * d.efficiency;
      billFiat += d.fiatCostPerWave;
      pollution += d.pollutionPerWave;
    } else {
      const t = STORAGE_TIERS[Math.max(0, Math.min(STORAGE_TIERS.length - 1, (b.batteryLevel ?? 1) - 1))];
      capacity += t.capacity;
      maxDischarge += t.maxDischargePerWave;
    }
  }
  return {
    production,
    efficiency: production > 0 ? Number((weighted / production).toFixed(3)) : 1,
    billFiat,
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
