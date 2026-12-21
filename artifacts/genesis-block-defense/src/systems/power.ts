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
    const plants = (econ.powerBuildings ?? []).filter((b) => b.tileId === tileId && b.kind === 'plant');
    const batteries = (econ.powerBuildings ?? []).filter((b) => b.tileId === tileId && b.kind === 'battery');
    let generation = plants.reduce((n, b) => n + POWER_SOURCES[b.plant ?? 'solar'].production, 0);
    let discharge = batteries.reduce((n, b) => n + STORAGE_TIERS[Math.max(0, Math.min(STORAGE_TIERS.length - 1, (b.batteryLevel ?? 1) - 1))].maxDischargePerWave, 0);
    if (tileId === baseTileId) {
      generation += POWER_SOURCES[econ.powerSource].production;
      discharge += STORAGE_TIERS[Math.max(0, Math.min(STORAGE_TIERS.length - 1, econ.storageLevel - 1))].maxDischargePerWave;
    }
    const sources = [...plants, ...batteries];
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
