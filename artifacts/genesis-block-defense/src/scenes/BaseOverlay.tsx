import { BatteryCharging, Coins, Cpu, Factory, X } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { POWER_SOURCES, POWER_SOURCE_ORDER, STORAGE_TIERS } from '@/data/economy';
import { computeWaveProductionPreview } from '@/systems/economy';
import { PLANT_SWITCH, POWER_BUILD_CONFIG, getPowerTotals, powerBuildCost, powerBuildingName } from '@/systems/power';
import { Section, Stat, fmt } from './ui';
import { MarketDepth } from './MarketDepth';

export function BaseOverlay({ engine, state, onClose }: { engine: GameEngine; state: GameState; onClose: () => void }) {
  const e = state.economy;
  const power = getPowerTotals(e);
  const prev = computeWaveProductionPreview(e, engine.getRigLoad());
  const { delivered, shortTowers } = engine.getPowerDelivery();

  return (
    <div className="!absolute right-2 top-[76px] bottom-2 w-[min(340px,calc(100vw-16px))] panel pointer-events-auto overflow-y-auto p-4 rise z-30" data-testid="panel-base">
      <div className="flex items-center justify-between mb-3">
        <div><div className="serif text-[18px] font-bold tracking-[.1em]">BASE OPERATIONS</div><div className="mono text-[10px] text-[hsl(var(--muted-foreground))]">fiat ${fmt(e.fiat, 2)}</div></div>
        <button onClick={onClose} className="text-[hsl(var(--muted-foreground))] hover:text-white" data-testid="button-close-base"><X size={16} /></button>
      </div>

      <Section title="Power Plants" icon={<Factory size={12} />}>
        <div className="grid grid-cols-2 gap-x-4">
          <Stat k="Production" v={`${power.production} MW`} /><Stat k="Smog" v={`${power.pollution} AQI/w`} />
        </div>
        <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1">Mempool grid: {POWER_SOURCES[e.powerSource].name}. Build more on your tiles; tap one to upgrade it.</div>
        <div className="grid gap-1 mt-2">
          {POWER_SOURCE_ORDER.map((id) => {
            const d = POWER_SOURCES[id];
            const cost = powerBuildCost({ kind: 'plant', plant: id });
            return <button key={id} className={`btn btn-sm !justify-between ${state.powerPlacement?.plant === id ? 'btn-on' : ''}`} disabled={e.fiat < cost} onClick={() => { engine.setPowerPlacement({ kind: 'plant', plant: id }); }} data-testid={`button-power-${id}`}>
              <span>{d.name} <span className="mono text-[10px] text-[hsl(var(--muted-foreground))]">{d.production} MW · smog {d.pollutionPerWave}</span></span><span className="mono">${cost}</span></button>;
          })}
        </div>
      </Section>

      <Section title="Batteries" icon={<BatteryCharging size={12} />}>
        <div className="flex justify-between"><span className="label !text-[9px]">Stored</span><span className="mono text-[12px]">{fmt(e.energy)}/{power.capacity} MWh</span></div>
        <div className="bar !h-2 mt-1"><i style={{ width: `${(e.energy / Math.max(1, power.capacity)) * 100}%`, background: 'var(--cyan)' }} /></div>
        <div className="grid grid-cols-2 gap-1 mt-1">
          {STORAGE_TIERS.map((t) => {
            const cost = powerBuildCost({ kind: 'battery', batteryLevel: t.level });
            return <button key={t.level} className="btn btn-sm !h-auto py-1 flex-col !gap-0" disabled={e.fiat < cost} onClick={() => { engine.setPowerPlacement({ kind: 'battery', batteryLevel: t.level }); }} data-testid={`button-battery-${t.level}`}>
              <span className="text-[11px]">{t.name}</span><span className="mono text-[9px] font-normal">{t.capacity} MWh · ${cost}</span></button>;
          })}
        </div>
      </Section>

      {(e.powerBuildings ?? []).length > 0 && (
        <Section title="Placed Power" icon={<Factory size={12} />}>
          <div className="grid gap-1">
            {e.powerBuildings.map((b) => (
              <div key={b.id} className="flex items-center justify-between text-[12px]">
                <button className="text-left underline decoration-dotted underline-offset-2" onClick={() => engine.selectPowerBuilding(b.id)} data-testid={`button-open-${b.id}`}>{powerBuildingName(b)} <span className="mono text-[10px] text-[hsl(var(--muted-foreground))]">{b.tileId}</span></button>
                {b.kind === 'plant' && PLANT_SWITCH[b.plant ?? 'solar'] && (
                  <button className={`btn btn-sm !h-6 ml-auto mr-1 ${b.off ? '' : 'btn-on'}`} onClick={() => engine.togglePlant(b.id)} data-testid={`button-switch-${b.id}`}>{b.onFromWave !== undefined ? `On in W${b.onFromWave}` : b.off ? 'Off' : 'On'}</button>
                )}
                <button className="btn btn-sm !h-6" onClick={() => engine.demolishPowerBuilding(b.id)} data-testid={`button-demolish-${b.id}`}>Demolish +${fmt(b.costFiat * POWER_BUILD_CONFIG.demolishRefund, 0)}</button>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title="Towers" icon={<Cpu size={12} />}>
        <div className="mono text-[10px] text-[hsl(var(--muted-foreground))]">Towers are the rigs: they cost fiat to build, draw power, and make hash. Skills use hash. Hash left over mines coin.</div>
        <div className="mt-2 p-2 bg-white/[.02] border border-[var(--line)]">
          <div className="label !text-[9px] mb-1">Next wave preview</div>
          <Stat k="Energy draw" v={`${delivered} / ${prev.energyDraw} MW`} color={shortTowers > 0 ? 'var(--danger)' : undefined} />
          {shortTowers > 0 && (
            <div className="text-[11px] leading-snug text-[#fca5a5]" data-testid="text-power-short">
              {shortTowers === 1 ? '1 tower needs' : `${shortTowers} towers need`} more power. Build a plant on the same tile.
            </div>
          )}
          <Stat k="Hash made" v={prev.hashProduced} color="var(--amber)" />
          <Stat k="Used by skills" v={fmt(engine.getRigLoad().skillHash ?? 0)} />
          <Stat k="Left to mine coin" v={fmt(Math.max(0, engine.getSpareHash()))} color="var(--emerald)" />
        </div>
      </Section>

      <Section title="Coin Market" icon={<Coins size={12} />}>
        <div className="flex items-end justify-between">
          <div className="mono text-[26px] font-bold text-[var(--emerald)]" data-testid="text-coin-price">${fmt(e.coinPrice, 2)}</div>
          <div className="text-right"><div className="mono text-[12px]">{fmt(e.coin, 3)} COIN</div></div>
        </div>
        <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1">holdings value ${fmt(e.coin * e.coinPrice, 2)} · selling lowers the price, holding keeps coin scarce</div>
        <div className="grid grid-cols-3 gap-1 mt-2">
          {[0.25, 0.5, 1].map((f) => (
            <button key={f} className="btn btn-sm" disabled={e.coin <= 0.0001} onClick={() => engine.sellCoinAmount(e.coin * f)} data-testid={`button-sell-${f * 100}`}>{f === 1 ? 'Sell All' : `Sell ${f * 100}%`}</button>
          ))}
        </div>
        <MarketDepth engine={engine} state={state} />
      </Section>
    </div>
  );
}
