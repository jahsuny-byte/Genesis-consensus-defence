import { X, Factory, BatteryCharging } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { getPlantUpgradeOptions, overclockBonus, PLANT_SWITCH, plantUpgradeCost, plantUpgradeName, POWER_BUILD_CONFIG, powerBuildingName, powerSpec, type PlantUpgradeId, type PowerBuilding } from '@/systems/power';
import { fmt } from './ui';

/** One decimal, dropped when it is zero. */
const num = (n: number) => String(Number(n.toFixed(1)));

/** What an upgrade changes, written from the real numbers. */
function upgradeText(b: PowerBuilding, up: PlantUpgradeId): string {
  const now = powerSpec(b);
  const next = powerSpec({ ...b, upgrade: up });
  const parts = [];
  if (next.production !== now.production) parts.push(`${num(now.production)} → ${num(next.production)} MW`);
  if (next.pollution !== now.pollution) parts.push(`smog ${now.pollution} → ${next.pollution}`);
  if (next.capacity !== now.capacity) parts.push(`stores ${next.capacity} MWh`);
  return parts.join(' · ');
}

/** Opens when a placed plant or battery is tapped. */
export function PowerPanel({ engine, state, onClose }: { engine: GameEngine; state: GameState; onClose: () => void }) {
  const b = (state.economy.powerBuildings ?? []).find((x) => x.id === state.selectedPowerId);
  if (!b) return null;
  const spec = powerSpec(b);
  const plant = b.plant ?? 'solar';
  const muted = 'mono text-[11px] text-[hsl(var(--muted-foreground))]';
  const blocker = b.kind === 'battery' ? engine.getOverclockBlocker(b) : null;
  const cost = plantUpgradeCost(plant);
  return (
    <div className="panel pointer-events-auto w-[300px] p-3 rise" data-testid="panel-power">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 serif text-[15px] font-bold">{b.kind === 'plant' ? <Factory size={14} /> : <BatteryCharging size={14} />}{powerBuildingName(b)}</span>
        <button onClick={onClose} className="text-[hsl(var(--muted-foreground))] hover:text-white" data-testid="button-close-power"><X size={15} /></button>
      </div>
      {b.kind === 'plant' ? (<>
        <div className={`${muted} mt-1`}>{b.off ? 'Off' : `${num(spec.production)} MW · smog ${spec.pollution}`}{spec.capacity > 0 ? ` · stores ${spec.capacity} MWh` : ''}</div>
        <div className="label !text-[9px] mt-3 mb-1">{b.upgrade ? 'Upgrade fitted' : `Pick one upgrade · $${cost} · permanent`}</div>
        {b.upgrade ? <div className="text-[12px]">{plantUpgradeName(plant, b.upgrade)}</div> : (
          <div className="grid gap-1.5">
            {getPlantUpgradeOptions(plant).map((up) => (
              <button key={up} className="btn !h-auto py-1.5 flex-col !items-start !gap-0.5 text-left" disabled={state.economy.fiat < cost} onClick={() => engine.upgradePlant(b.id, up)} data-testid={`button-upgrade-${up}`}>
                <span className="text-[12px]">{plantUpgradeName(plant, up)}</span>
                <span className="mono text-[10px] font-normal">{upgradeText(b, up)}</span>
              </button>
            ))}
          </div>
        )}
      </>) : (<>
        <div className={`${muted} mt-1`}>Stored {num(state.economy.energy)} MWh · overclock uses {spec.capacity}</div>
        <button className="btn w-full mt-2" disabled={!!blocker} onClick={() => engine.overclockBattery(b.id)} data-testid="button-overclock">OVERCLOCK +{Math.round(overclockBonus(b.batteryLevel) * 100)}%</button>
        <div className={`${muted} mt-1.5`}>{blocker ?? 'Every powered tower on this tile fires faster and makes more hash ' + (state.phase === 'wave_active' ? 'until this wave ends.' : 'for the next wave.')}</div>
      </>)}
      <div className="flex gap-1.5 mt-3">
        {b.kind === 'plant' && PLANT_SWITCH[plant] && (
          <button className={`btn btn-sm ${b.off ? '' : 'btn-on'}`} onClick={() => engine.togglePlant(b.id)} data-testid="button-power-switch">{b.onFromWave !== undefined ? `On in W${b.onFromWave}` : b.off ? 'Off' : 'On'}</button>
        )}
        <button className="btn btn-sm ml-auto" onClick={() => engine.demolishPowerBuilding(b.id)}>Demolish +${fmt(b.costFiat * POWER_BUILD_CONFIG.demolishRefund, 0)}</button>
      </div>
    </div>
  );
}
