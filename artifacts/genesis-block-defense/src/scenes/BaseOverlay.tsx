import { BatteryCharging, Coins, Cpu, Factory, X } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { MINING_HARDWARE, MINING_HARDWARE_ORDER, POWER_SOURCES, POWER_SOURCE_ORDER, STORAGE_TIERS } from '@/data/economy';
import { computeWaveProductionPreview } from '@/systems/economy';
import { POWER_BUILD_CONFIG, getPowerTotals, powerBuildCost, powerBuildingName } from '@/systems/power';
import { Section, Stat, fmt } from './ui';
import { MarketDepth } from './MarketDepth';

export function BaseOverlay({ engine, state, onClose }: { engine: GameEngine; state: GameState; onClose: () => void }) {
  const e = state.economy;
  const power = getPowerTotals(e);
  const rIdx = MINING_HARDWARE_ORDER.indexOf(e.miningHardware);
  const prev = computeWaveProductionPreview(e);

  return (
    <div className="!absolute right-2 top-[76px] bottom-2 w-[min(340px,calc(100vw-16px))] panel pointer-events-auto overflow-y-auto p-4 rise z-30" data-testid="panel-base">
      <div className="flex items-center justify-between mb-3">
        <div><div className="text-[16px] font-bold tracking-[.1em]">BASE OPERATIONS</div><div className="mono text-[10px] text-[hsl(var(--muted-foreground))]">fiat ${fmt(e.fiat, 2)}</div></div>
        <button onClick={onClose} className="text-[hsl(var(--muted-foreground))] hover:text-white" data-testid="button-close-base"><X size={16} /></button>
      </div>

      <Section title="Power Plants" icon={<Factory size={12} />}>
        <div className="grid grid-cols-2 gap-x-4">
          <Stat k="Production" v={`${power.production} E/w`} /><Stat k="Efficiency" v={`x${power.efficiency}`} />
          <Stat k="Upkeep" v={`$${power.billFiat}/w`} color="var(--danger)" /><Stat k="Pollution" v={e.pollutionTotal} />
        </div>
        <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1">Mempool grid: {POWER_SOURCES[e.powerSource].name}. Build more on your tiles; demolish refunds 80%.</div>
        <div className="grid gap-1 mt-2">
          {POWER_SOURCE_ORDER.map((id) => {
            const d = POWER_SOURCES[id];
            const cost = powerBuildCost({ kind: 'plant', plant: id });
            return <button key={id} className={`btn btn-sm !justify-between ${state.powerPlacement?.plant === id ? 'btn-on' : ''}`} disabled={e.fiat < cost} onClick={() => { engine.setPowerPlacement({ kind: 'plant', plant: id }); onClose(); }} data-testid={`button-power-${id}`}>
              <span>{d.name} <span className="mono text-[10px] text-[hsl(var(--muted-foreground))]">{d.production}E x{d.efficiency} ${d.fiatCostPerWave}/w</span></span><span className="mono">${cost}</span></button>;
          })}
        </div>
      </Section>

      <Section title="Batteries" icon={<BatteryCharging size={12} />}>
        <div className="flex justify-between"><span className="label !text-[9px]">Stored</span><span className="mono text-[12px]">{fmt(e.energy)}/{power.capacity}</span></div>
        <div className="bar !h-2 mt-1"><i style={{ width: `${(e.energy / Math.max(1, power.capacity)) * 100}%`, background: 'var(--cyan)' }} /></div>
        <div className="flex justify-between mt-2"><span className="label !text-[9px]">Energy Use Cap / Wave</span><span className="mono text-[12px] text-[var(--cyan)]">{e.energyUseCapPerWave}</span></div>
        <input type="range" className="range" min={0} max={power.maxDischarge} value={e.energyUseCapPerWave} onChange={(ev) => engine.setEnergyUseCap(Number(ev.target.value))} data-testid="input-energy-cap" />
        <div className="grid grid-cols-2 gap-1 mt-1">
          {STORAGE_TIERS.map((t) => {
            const cost = powerBuildCost({ kind: 'battery', batteryLevel: t.level });
            return <button key={t.level} className="btn btn-sm !h-auto py-1 flex-col !gap-0" disabled={e.fiat < cost} onClick={() => { engine.setPowerPlacement({ kind: 'battery', batteryLevel: t.level }); onClose(); }} data-testid={`button-battery-${t.level}`}>
              <span className="text-[11px]">{t.name}</span><span className="mono text-[9px] font-normal">{t.capacity} cap · ${cost}</span></button>;
          })}
        </div>
      </Section>

      {(e.powerBuildings ?? []).length > 0 && (
        <Section title="Placed Power" icon={<Factory size={12} />}>
          <div className="grid gap-1">
            {e.powerBuildings.map((b) => (
              <div key={b.id} className="flex items-center justify-between text-[12px]">
                <span>{powerBuildingName(b)} <span className="mono text-[10px] text-[hsl(var(--muted-foreground))]">{b.tileId}</span></span>
                <button className="btn btn-sm !h-6" onClick={() => engine.demolishPowerBuilding(b.id)} data-testid={`button-demolish-${b.id}`}>Demolish +${fmt(b.costFiat * POWER_BUILD_CONFIG.demolishRefund, 0)}</button>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title="Mining Rig" icon={<Cpu size={12} />}>
        <div className="grid grid-cols-4 gap-1">
          {MINING_HARDWARE_ORDER.map((id, i) => {
            const d = MINING_HARDWARE[id];
            const owned = i <= rIdx;
            return <button key={id} className={`btn !h-auto py-1.5 flex-col !gap-0 ${id === e.miningHardware ? 'btn-on' : ''}`} disabled={i <= rIdx || e.fiat < d.upgradeCostFiat} onClick={() => engine.upgradeMiningHardware(id)} data-testid={`button-rig-${id}`}>
              <span className="mono text-[12px]">{id.toUpperCase()}</span><span className="mono text-[9px] font-normal">{owned ? `${d.hashPerEnergy}h/e` : `$${d.upgradeCostFiat}`}</span></button>;
          })}
        </div>
        <div className="mt-2 p-2 bg-white/[.02] border border-[var(--line)]">
          <div className="label !text-[9px] mb-1">Next wave preview</div>
          <Stat k="Energy alloc" v={`${prev.energyAllocated} / ${prev.energyGenerated} gen`} />
          <Stat k="Hash produced" v={prev.hashProduced} color="var(--amber)" />
          <Stat k="Energy bill" v={`-$${prev.energyBillFiat}`} color="var(--danger)" />
          <Stat k="Tower upkeep (last wave)" v={`-${fmt(e.lastUpkeepPaid, 1)} / ${fmt(e.lastUpkeepDue, 1)} H`} color={e.lastUpkeepPaid + 1e-6 < e.lastUpkeepDue ? 'var(--danger)' : 'var(--amber)'} />
        </div>
      </Section>

      <Section title="Coin Market" icon={<Coins size={12} />}>
        <div className="flex items-end justify-between">
          <div className="mono text-[26px] font-bold text-[var(--emerald)]" data-testid="text-coin-price">${fmt(e.coinPrice, 2)}</div>
          <div className="text-right"><div className="mono text-[12px]">{fmt(e.coin, 3)} COIN</div><div className="mono text-[11px] text-[var(--amber)]">conviction +{fmt(e.convictionBonus * 100, 1)}%</div></div>
        </div>
        <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1">holdings value ${fmt(e.coin * e.coinPrice, 2)} · selling walks down the depth, holding builds conviction</div>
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
