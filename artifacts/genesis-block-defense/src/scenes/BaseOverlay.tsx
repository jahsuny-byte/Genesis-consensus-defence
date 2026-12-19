import { BatteryCharging, Coins, Cpu, Factory, X } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { MINING_HARDWARE, MINING_HARDWARE_ORDER, POWER_SOURCES, POWER_SOURCE_ORDER, STORAGE_TIERS } from '@/data/economy';
import { computeWaveProductionPreview } from '@/systems/economy';
import { Section, Stat, fmt } from './ui';
import { ENEMY_DEFINITIONS } from '@/data/enemies';

function describeSend(types: string[]): string {
  if (types.length === 0) return 'nothing';
  const counts = new Map<string, number>();
  for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].map(([t, n]) => `${n} ${ENEMY_DEFINITIONS[t as keyof typeof ENEMY_DEFINITIONS]?.name ?? t}`).join(', ');
}

export function BaseOverlay({ engine, state, onClose }: { engine: GameEngine; state: GameState; onClose: () => void }) {
  const e = state.economy;
  const plant = POWER_SOURCES[e.powerSource];
  const pIdx = POWER_SOURCE_ORDER.indexOf(e.powerSource);
  const storage = STORAGE_TIERS[Math.min(STORAGE_TIERS.length - 1, e.storageLevel - 1)];
  const nextStorage = STORAGE_TIERS[e.storageLevel];
  const rIdx = MINING_HARDWARE_ORDER.indexOf(e.miningHardware);
  const prev = computeWaveProductionPreview(e);

  return (
    <div className="!absolute right-2 top-[76px] bottom-2 w-[min(340px,calc(100vw-16px))] panel pointer-events-auto overflow-y-auto p-4 rise z-30" data-testid="panel-base">
      <div className="flex items-center justify-between mb-3">
        <div><div className="text-[16px] font-bold tracking-[.1em]">BASE OPERATIONS</div><div className="mono text-[10px] text-[hsl(var(--muted-foreground))]">fiat ${fmt(e.fiat, 2)}</div></div>
        <button onClick={onClose} className="text-[hsl(var(--muted-foreground))] hover:text-white" data-testid="button-close-base"><X size={16} /></button>
      </div>

      <Section title="Power Plant" icon={<Factory size={12} />}>
        <div className="text-[14px] font-semibold text-[var(--cyan)]">{plant.name}</div>
        <div className="grid grid-cols-2 gap-x-4 mt-1">
          <Stat k="Production" v={`${plant.production} E/w`} /><Stat k="Efficiency" v={`x${plant.efficiency}`} />
          <Stat k="Upkeep" v={`$${plant.fiatCostPerWave}/w`} color="var(--danger)" /><Stat k="Pollution" v={e.pollutionTotal} />
        </div>
        <div className="grid gap-1 mt-2">
          {POWER_SOURCE_ORDER.slice(pIdx + 1).map((id) => {
            const d = POWER_SOURCES[id];
            return <button key={id} className="btn btn-sm !justify-between" disabled={e.fiat < d.upgradeCostFiat} onClick={() => engine.upgradePowerSource(id)} data-testid={`button-power-${id}`}>
              <span>{d.name} <span className="mono text-[10px] text-[hsl(var(--muted-foreground))]">{d.production}E x{d.efficiency}</span></span><span className="mono">${d.upgradeCostFiat}</span></button>;
          })}
          {pIdx === POWER_SOURCE_ORDER.length - 1 && <div className="text-[11px] text-[var(--emerald)]">Top-tier reactor online.</div>}
        </div>
      </Section>

      <Section title="Energy Storage" icon={<BatteryCharging size={12} />}>
        <div className="flex justify-between"><span className="text-[13px] font-semibold">{storage.name}</span><span className="mono text-[12px]">{fmt(e.energy)}/{storage.capacity}</span></div>
        <div className="bar !h-2 mt-1"><i style={{ width: `${(e.energy / storage.capacity) * 100}%`, background: 'var(--cyan)' }} /></div>
        <div className="flex justify-between mt-2"><span className="label !text-[9px]">Energy Use Cap / Wave</span><span className="mono text-[12px] text-[var(--cyan)]">{e.energyUseCapPerWave}</span></div>
        <input type="range" className="range" min={0} max={storage.maxDischargePerWave} value={e.energyUseCapPerWave} onChange={(ev) => engine.setEnergyUseCap(Number(ev.target.value))} data-testid="input-energy-cap" />
        <button className="btn btn-sm w-full mt-1" disabled={!nextStorage || e.fiat < (nextStorage?.upgradeCostFiat ?? 0)} onClick={() => engine.upgradeStorage()} data-testid="button-upgrade-storage">
          {nextStorage ? <>Upgrade to {nextStorage.name} · <span className="mono">${nextStorage.upgradeCostFiat}</span></> : 'Max storage tier'}
        </button>
      </Section>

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
          <Stat k="Sold as compute" v={`${prev.hashSoldAsCompute} H -> $${fmt(prev.computeFiatEarned, 2)}`} />
          <Stat k="Energy bill" v={`-$${prev.energyBillFiat}`} color="var(--danger)" />
          <Stat k="Tower upkeep (last wave)" v={`-${fmt(e.lastUpkeepPaid, 1)} / ${fmt(e.lastUpkeepDue, 1)} H`} color={e.lastUpkeepPaid + 1e-6 < e.lastUpkeepDue ? 'var(--danger)' : 'var(--amber)'} />
        </div>
        <div className="flex justify-between mt-2"><span className="label !text-[9px]">Idle Hash to Fiat Compute</span><span className="mono text-[12px] text-[var(--amber)]">{Math.round(e.idleHashSellRatio * 100)}%</span></div>
        <input type="range" className="range" min={0} max={80} value={Math.round(e.idleHashSellRatio * 100)} onChange={(ev) => engine.setIdleHashSellRatio(Number(ev.target.value) / 100)} data-testid="input-idle-ratio" />
      </Section>

      <Section title="Coin Market" icon={<Coins size={12} />}>
        <div className="flex items-end justify-between">
          <div className="mono text-[26px] font-bold text-[var(--emerald)]" data-testid="text-coin-price">${fmt(e.coinPrice, 2)}</div>
          <div className="text-right"><div className="mono text-[12px]">{fmt(e.coin, 3)} COIN</div><div className="mono text-[11px] text-[var(--amber)]">conviction +{fmt(e.convictionBonus * 100, 1)}%</div></div>
        </div>
        <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1">holdings value ${fmt(e.coin * e.coinPrice, 2)} · selling drops price, holding builds conviction</div>
        <div className="grid grid-cols-3 gap-1 mt-2">
          {[0.25, 0.5, 1].map((f) => (
            <button key={f} className="btn btn-sm" disabled={e.coin <= 0.0001} onClick={() => engine.sellCoinAmount(e.coin * f)} data-testid={`button-sell-${f * 100}`}>{f === 1 ? 'Sell All' : `Sell ${f * 100}%`}</button>
          ))}
        </div>
        {engine.match && (
          <div className="mt-2 grid gap-0.5" data-testid="panel-send-preview">
            <div className="label !text-[9px]">Selling sends creeps to all rivals (you can't sign them)</div>
            <div className="mono text-[10px] text-[hsl(var(--muted-foreground))]">your volatility this round {fmt((e.sendVolatility ?? 0) * 100, 1)}%</div>
            {[0.25, 0.5, 1].map((f) => {
              const pv = engine.previewSale(e.coin * f);
              return (
                <div key={f} className="mono text-[10px]">
                  <span className="text-[var(--amber)]">{f === 1 ? 'All' : `${f * 100}%`}</span>
                  {` · -${fmt(pv.priceDrop * 100, 1)}% price · ${describeSend(pv.plan.types)}`}
                </div>
              );
            })}
          </div>
        )}
      </Section>
    </div>
  );
}
