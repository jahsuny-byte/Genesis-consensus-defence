import { useState } from 'react';
import { Crosshair, Gift, Plus, Radar, Sparkles, X } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { computeTowerStats } from '@/systems/targeting';
import { TARGETING_PRIORITIES, type TargetingPriority } from '@/data/towers';
import { ATTACK_MODIFIERS, STAT_MODIFIERS, type AttackModifierId, type StatModifierId } from '@/data/modifiers';
import { BANNER_CONFIG, getInflatedUpgradeCost } from '@/data/banners';
import { Section, Stat, fmt } from './ui';

export function TowerPanel({ engine, state, onClose }: { engine: GameEngine; state: GameState; onClose: () => void }) {
  const [newName, setNewName] = useState('');
  const tower = state.towers.find((t) => t.id === state.selectedTowerId) ?? null;
  const groupId = tower ? tower.groupId : state.selectedGroupId ?? state.towerGroups[0]?.id;
  const group = state.towerGroups.find((g) => g.id === groupId) ?? (tower ? engine.getEffectiveRuleForTower(tower) : state.towerGroups[0]);
  const stats = tower ? computeTowerStats(tower, false) : null;
  const w = state.wave;
  const nextBanner = w < 1 ? 1 : Math.ceil((w + 1) / BANNER_CONFIG.everyNWaves) * BANNER_CONFIG.everyNWaves;
  const densityCost = getInflatedUpgradeCost(20, state.upgradePurchaseCounts['splash_density'] ?? 0);

  return (
    <div className="panel pointer-events-auto w-[320px] max-h-[calc(100dvh-180px)] overflow-y-auto p-4 rise" data-testid="panel-tower">
      <button className="absolute top-3 right-3 text-[hsl(var(--muted-foreground))] hover:text-white" onClick={onClose} data-testid="button-close-tower"><X size={15} /></button>

      {tower && stats ? (
        <Section title={`Hash Turret · Lv.${tower.level}`} icon={<Crosshair size={12} />}>
          <div className="mb-2">
            <div className="flex justify-between items-center mono text-[10px]">
              <span className="text-[var(--cyan)]">EXP {Math.floor(tower.exp)} / {tower.expToNextLevel}</span>
              {tower.pendingLevelUps > 0 && <span className="text-[var(--amber)] font-bold">+{tower.pendingLevelUps} LVL READY</span>}
            </div>
            <div className="bar mt-1"><i style={{ width: `${Math.min(100, (tower.exp / Math.max(1, tower.expToNextLevel)) * 100)}%`, background: 'var(--cyan)' }} /></div>
          </div>
          <div className="grid grid-cols-2 gap-x-4">
            <Stat k="DMG" v={fmt(stats.damage, 1)} color="var(--amber)" />
            <Stat k="SPD" v={`${fmt(stats.attackSpeed, 2)}/s`} />
            <Stat k="RNG" v={`${fmt(stats.rangeHex, 1)} hex`} />
            <Stat k="ACC" v={`${fmt(stats.accuracy * 100, 0)}%`} />
            <Stat k="CRIT" v={`${fmt(stats.critChance * 100, 0)}% x${fmt(stats.critMultiplier, 1)}`} />
            <Stat k="BOUNTY" v={`x${fmt(stats.bountyMultiplier, 2)}`} color="var(--emerald)" />
            <Stat k="KILLS" v={tower.kills} color="var(--cyan)" />
            <Stat k="DAMAGE" v={fmt(tower.totalDamage)} />
          </div>
          <div className="flex flex-wrap gap-1 mt-2">
            {Object.entries(tower.attackModifiers).filter(([, l]) => (l ?? 0) > 0).map(([id, l]) => {
              const d = ATTACK_MODIFIERS[id as AttackModifierId];
              return <span key={id} className="mono text-[10px] px-1.5 py-[2px] border" style={{ color: d.accentHex, borderColor: d.accentHex }}>{d.shortLabel} {l}/{d.maxLevel}{(l ?? 0) >= d.maxLevel ? ' ULT' : ''}</span>;
            })}
            {Object.entries(tower.statModifiers).filter(([, l]) => (l ?? 0) > 0).map(([id, l]) => {
              const d = STAT_MODIFIERS[id as StatModifierId];
              return <span key={id} className="mono text-[10px] px-1.5 py-[2px] bg-white/5" style={{ color: d.accentHex }}>{d.shortLabel} {l}</span>;
            })}
            {Object.keys(tower.attackModifiers).length + Object.keys(tower.statModifiers).length === 0 && <span className="text-[11px] text-[hsl(var(--muted-foreground))]">No modifiers installed yet (1 attack slot).</span>}
          </div>
          {(tower.attackModifiers.splash ?? 0) > 0 && tower.splashDensityLevel < 5 && (
            <button className="btn btn-amber w-full mt-2" onClick={() => engine.upgradeSplashDensity(tower.id)} data-testid="button-splash-density">
              <Sparkles size={13} />Upgrade Splash Density {tower.splashDensityLevel}/5 · <span className="mono">{densityCost} H</span>
            </button>
          )}
          {state.pendingBannersByTower[tower.id] ? (
            <button className="btn btn-amber w-full mt-2" onClick={() => engine.openBannerForTower(tower.id)} data-testid="button-open-banner">
              <Gift size={13} />Resume Upgrade Banner
            </button>
          ) : tower.pendingLevelUps > 0 ? (
            <button className="btn btn-amber w-full mt-2" onClick={() => engine.openLevelUpBanner(tower.id)} data-testid="button-level-up-banner">
              <Sparkles size={13} />Level Up Upgrade ({tower.pendingLevelUps} ready)
            </button>
          ) : (
            <button className="btn btn-primary w-full mt-2" onClick={() => engine.openBannerForTower(tower.id)} data-testid="button-open-banner"><Gift size={13} />Open Upgrade Banner</button>
          )}
          <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1 text-center">auto banner after wave {nextBanner}</div>
        </Section>
      ) : (
        <Section title="Squad Command" icon={<Radar size={12} />}>
          <div className="text-[12px] text-[hsl(var(--muted-foreground))]">
            {state.towers.length === 0 ? <>No turrets deployed. Click a buildable hex to place one for <span className="mono text-[var(--amber)]">{engine.getNextTowerCost()} Hash</span>.</> : <>Select a turret on the map, or tune a squad below. {state.towers.length} turret(s) online.</>}
          </div>
        </Section>
      )}

      <Section title="Tower Rules" icon={<Radar size={12} />}>
        <div className="label !text-[9px] mb-1">{tower ? 'Assigned Group' : 'Edit Group'}</div>
        <select className="sel" value={group?.id} data-testid="select-group"
          onChange={(ev) => (tower ? engine.assignTowerToGroup(tower.id, ev.target.value) : engine.selectGroup(ev.target.value))}>
          <optgroup label="Smart Groups">{state.towerGroups.filter((g) => g.isSmartGroup).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</optgroup>
          {state.towerGroups.some((g) => !g.isSmartGroup) && <optgroup label="Manual Groups">{state.towerGroups.filter((g) => !g.isSmartGroup).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</optgroup>}
        </select>
        <div className="flex gap-1 mt-1.5">
          <input className="sel flex-1" placeholder="New squad name" value={newName} onChange={(e) => setNewName(e.target.value)} data-testid="input-group-name" />
          <button className="btn btn-sm !h-7" onClick={() => { engine.createManualGroup(newName, tower?.id); setNewName(''); }} data-testid="button-new-group"><Plus size={12} />New Group</button>
        </div>
        {group && (
          <div className="mt-3 p-2 border border-[var(--line)] bg-white/[.02]">
            <div className="text-[12px] font-semibold mb-1.5">{group.name} <span className="mono text-[10px] text-[hsl(var(--muted-foreground))]">{group.isSmartGroup ? 'SMART' : 'MANUAL'}</span></div>
            <div className="label !text-[9px] mb-1">Targeting Priority</div>
            <div className="grid gap-1">
              {TARGETING_PRIORITIES.map((p) => (
                <button key={p.id} className={`btn btn-sm !justify-start ${group.targetingPriority === p.id ? 'btn-on' : ''}`} onClick={() => engine.updateGroupRule(group.id, { targetingPriority: p.id as TargetingPriority })} data-testid={`button-priority-${p.id}`}>{p.label}</button>
              ))}
            </div>
            <div className="flex justify-between mt-2"><span className="label !text-[9px]">Energy Budget</span><span className="mono text-[12px] text-[var(--cyan)]">{group.energyBudget}</span></div>
            <input type="range" className="range" min={0} max={50} value={group.energyBudget} onChange={(e) => engine.updateGroupRule(group.id, { energyBudget: Number(e.target.value) })} data-testid="input-energy-budget" />
          </div>
        )}
      </Section>
    </div>
  );
}
