import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Crosshair,
  Gift,
  Pencil,
  Plus,
  Radar,
  Trash2,
  X,
} from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { TARGETING_PRIORITIES, TOWER_TIER_CONFIG, getTierName, getTowerEnergyDraw, type TargetingPriority } from '@/data/towers';
import {
  CURVE_NAMES,
  GENERIC_STATS,
  GENERIC_STAT_IDS,
  TOWER_SKILLS,
  getEntryAccent,
  getEntryName,
  getEntryShortLabel,
  getNextBannerLevel,
  getSkillsForTowerTypes,
  type SkillEffectKey,
} from '@/data/bannerRules';
import { BANNER_RARITIES, type AutoPickFallback } from '@/data/banners';
import { COMBAT_CONFIG } from '@/data/simulation';
import { evaluateTowerSkill, getCompoundValue, getSkillContext, isCompoundEntry } from '@/systems/bannerSystem';
import { MERGE_CONFIG, POOL_AURA_TEXT, getPoolAura, getSlotsForTier } from '@/data/pools';
import { Section, Stat, fmt } from './ui';

export function TowerPanel({ engine, state, onClose }: { engine: GameEngine; state: GameState; onClose: () => void }) {
  const [newName, setNewName] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [priorityPick, setPriorityPick] = useState('');

  const tower = state.towers.find((t) => t.id === state.selectedTowerId) ?? null;
  const groupId = tower ? tower.groupId : state.selectedGroupId ?? state.towerGroups[0]?.id;
  const group =
    state.towerGroups.find((g) => g.id === groupId) ??
    (tower ? engine.getEffectiveRuleForTower(tower) : state.towerGroups[0]);
  const stats = tower ? engine.getTowerStats(tower) : null;
  const maxSlots = tower ? getSlotsForTier(tower.tier) : 3;
  const poolAura = tower ? getPoolAura(tower.poolTypes) : null;

  const towerDisplayName = tower ? engine.getTowerDisplayName(tower) : '';
  const nextBannerLvl = tower ? getNextBannerLevel(tower.level, state.difficultyConfig) : 3;

  const availablePriorityEntries = tower
    ? [
        ...getSkillsForTowerTypes(tower.poolTypes ?? [tower.towerType]).map((s) => ({
          id: s.id,
          label: `[Skill] ${s.name}`,
        })),
        ...GENERIC_STAT_IDS.map((id) => ({
          id,
          label: `[Stat] ${GENERIC_STATS[id].name}`,
        })),
      ].filter((e) => !tower.priorityList.includes(e.id))
    : [];

  return (
    <div className="panel pointer-events-auto w-[340px] min-h-0 !shrink overflow-y-auto p-4 rise" data-testid="panel-tower">
      <button className="absolute top-3 right-3 text-[hsl(var(--muted-foreground))] hover:text-white" onClick={onClose} data-testid="button-close-tower"><X size={15} /></button>

      {tower && stats ? (
        <>
          <Section title={`Lv.${tower.level} · Next Banner Lv.${nextBannerLvl}`} icon={<Crosshair size={12} />}>
            <div className="flex items-center justify-between gap-2 mb-2">
              {editingName ? (
                <div className="flex gap-1 flex-1">
                  <input
                    className="sel flex-1 !h-7 text-[12px]"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    placeholder="Custom tower name"
                    data-testid="input-rename-tower"
                  />
                  <button
                    className="btn btn-sm btn-primary !h-7"
                    onClick={() => {
                      engine.renameTower(tower.id, renameDraft);
                      setEditingName(false);
                    }}
                    data-testid="button-save-rename"
                  >
                    Save
                  </button>
                </div>
              ) : (
                <>
                  <div className="text-[14px] font-bold truncate" data-testid="text-tower-display-name">
                    {towerDisplayName}
                  </div>
                  <button
                    className="btn btn-sm !h-6 !px-1.5"
                    onClick={() => {
                      setRenameDraft(tower.displayName ?? '');
                      setEditingName(true);
                    }}
                    title="Cosmetic rename"
                    data-testid="button-rename-tower"
                  >
                    <Pencil size={11} />
                  </button>
                </>
              )}
            </div>

            <div className="mb-2">
              <div className="flex justify-between items-center mono text-[10px]">
                <span className="text-[var(--cyan)]">EXP {Math.floor(tower.exp)} / {tower.expToNextLevel}</span>
                {tower.assignedBanners.length > 0 && (
                  <span className="text-[var(--amber)] font-bold">
                    {tower.assignedBanners.length} BANNER{tower.assignedBanners.length > 1 ? 'S' : ''}
                  </span>
                )}
              </div>
              <div className="bar mt-1">
                <i style={{ width: `${Math.min(100, (tower.exp / Math.max(1, tower.expToNextLevel)) * 100)}%`, background: 'var(--cyan)' }} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-4">
              <Stat k="DMG" v={fmt(stats.damage, 1)} color="var(--amber)" />
              <Stat k="SPD" v={`${fmt(stats.attackSpeed, 2)}/s`} />
              <Stat k="RNG" v={`${fmt(stats.rangeHex, 2)} hex`} />
              <Stat k="ACC" v={`${fmt(stats.accuracy * 100, 0)}%`} />
              <Stat k="CRIT" v={`${fmt(stats.critChance * 100, 0)}% x${fmt(stats.critMultiplier, 2)}`} />
              <Stat k="CORR" v={`${fmt(stats.corruption * 100, 0)}%`} />
              <Stat k="ENERGY" v={(tower.powerShare ?? 1) < 1 ? `${engine.getTowerEnergyUse(tower)} MW · BROWNOUT ${Math.round((tower.powerShare ?? 1) * 100)}%` : `${engine.getTowerEnergyUse(tower)} MW`} color={(tower.powerShare ?? 1) < 1 ? '#fca5a5' : undefined} /><Stat k="HASH" v={`${fmt(engine.getTowerHashRate(tower), 1)} H/w`} color="var(--amber)" /><Stat k="SKILL HASH" v={`${fmt(engine.getTowerSkillHashDraw(tower), 1)} H/w`} color="var(--amber)" />
              <Stat k="BOUNTY" v={`x${fmt(stats.bountyMultiplier, 2)}`} color="var(--emerald)" />
              <Stat k="KILLS" v={tower.kills} color="var(--cyan)" />
            </div>

            {poolAura && (
              <div className="mt-2 mono text-[10px] text-[var(--emerald)]" data-testid="text-pool-aura">
                Aura: {POOL_AURA_TEXT[poolAura]}
              </div>
            )}

            {/* SLOTS */}
            <div className="mt-3">
              <div className="label !text-[9px] mb-1">Banner Slots ({tower.slots.length}/{maxSlots})</div>
              <div className="grid gap-1.5">
                {Array.from({ length: Math.max(maxSlots, tower.slots.length) }, (_, i) => i).map((idx) => {
                  const slot = tower.slots[idx];
                  if (!slot) {
                    return (
                      <div key={idx} className="px-2 py-1.5 border border-dashed border-white/15 mono text-[10px] text-[hsl(var(--muted-foreground))]">
                        Slot {idx + 1} · Empty
                      </div>
                    );
                  }
                  const accent = getEntryAccent(slot.entryId, slot.kind);
                  const skillDef = slot.kind === 'skill' ? TOWER_SKILLS[slot.entryId as SkillEffectKey] : null;
                  const skillEval = skillDef ? evaluateTowerSkill(skillDef.id, slot.boostTotal, state.difficultyConfig, getSkillContext(tower.slots, slot.entryId)) : null;
                  return (
                    <div
                      key={idx}
                      className="px-2 py-1.5 border bg-white/[.03] flex items-center justify-between gap-2"
                      style={{ borderColor: accent, boxShadow: `inset 3px 0 0 ${accent}` }}
                      data-testid={`tower-slot-${idx}`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold truncate">
                          {getEntryName(slot.entryId, slot.kind)}
                        </div>
                        <div className="mono text-[9px] text-[hsl(var(--muted-foreground))]">
                          {slot.kind === 'skill' ? (slot.mode === 'always_off' ? 'SKILL (OFF: set by you)' : slot.inactive ? 'SKILL (OFF: waiting for hash)' : 'SKILL (ON)') : 'STAT'} · Boost {slot.boostTotal}
                          {isCompoundEntry(slot.entryId) ? ` · ${getCompoundValue([slot], slot.entryId).toFixed(2)}` : ''}
                          {skillDef?.curve && skillEval
                            ? ` · ${CURVE_NAMES[skillDef.curve.kind]} · ${skillDef.unitLabel.includes('%') ? `${Math.round(skillEval.effectiveValue * 100)}%` : skillEval.effectiveValue.toFixed(2)}${skillEval.atCap ? ' (max)' : ''}`
                            : ''}
                          {skillDef?.fractional && skillEval
                            ? ` · +${skillEval.wholeSteps} (${skillEval.effectiveValue.toFixed(2)})`
                            : ''}
                        </div>
                        {slot.kind === 'skill' && (
                          <div className="mono text-[10px] text-[var(--amber)] mt-0.5" data-testid={`skill-cost-${idx}`}>{engine.getSkillCostText(tower, idx)}</div>
                        )}
                        {slot.kind === 'skill' && (
                          <div className="flex gap-1 mt-1" data-testid={`skill-mode-${idx}`}>
                            {([['auto', 'Auto'], ['always_on', 'Always on'], ['always_off', 'Always off']] as const).map(([m, label]) => {
                              const sel = (slot.mode ?? 'auto') === m;
                              return (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => engine.setSkillMode(tower.id, idx, m)}
                                  className={`mono text-[9px] px-1.5 py-0.5 border ${sel ? 'border-[var(--amber)] text-[var(--amber)] bg-white/[.06]' : 'border-white/15 text-[hsl(var(--muted-foreground))]'}`}
                                  data-testid={`button-skill-mode-${m}-${idx}`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      <span className="mono text-[10px] font-bold" style={{ color: accent }}>
                        {getEntryShortLabel(slot.entryId, slot.kind)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ASSIGNED BANNERS (visibility of rarity before spending + manual override) */}
            <div className="mt-3">
              <div className="label !text-[9px] mb-1">Assigned Banners ({tower.assignedBanners.length})</div>
              {tower.assignedBanners.length === 0 ? (
                <div className="text-[11px] text-[hsl(var(--muted-foreground))]">
                  No banners waiting. Next level-up banner at Lv.{nextBannerLvl}.
                </div>
              ) : (
                <div className="grid gap-1.5">
                  {tower.assignedBanners.map((tok) => {
                    const rd = BANNER_RARITIES[tok.rarity];
                    return (
                      <div key={tok.id} className="flex items-center gap-1.5">
                        <button
                          className="btn btn-sm flex-1 !justify-between"
                          style={{ borderColor: rd.borderHex, color: rd.colorHex }}
                          onClick={() => engine.openBannerToken(tok.id, tower.id)}
                          data-testid={`button-open-assigned-${tok.id}`}
                        >
                          <span className="flex items-center gap-1.5">
                            <Gift size={12} />
                            {rd.shortLabel} ({rd.multiplier}×)
                          </span>
                          <span className="mono text-[9px] opacity-80">OPEN</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* PRIORITY LIST & AUTO-PICK */}
            <div className="mt-3 p-2 border border-[var(--line)] bg-white/[.02]">
              <div className="flex items-center justify-between mb-1">
                <span className="label !text-[9px]">Priority List ({tower.priorityList.length}/3)</span>
                {group && (
                  <button
                    className="btn btn-sm !h-5 !px-1.5 !text-[9px]"
                    onClick={() => engine.copyPriorityListToGroup(tower.id, group.id)}
                    title={`Copy priority list to ${group.name}`}
                    data-testid="button-copy-priority-group"
                  >
                    <Copy size={10} />Copy to Group
                  </button>
                )}
              </div>

              {tower.priorityList.length > 0 && (
                <div className="grid gap-1 mb-1.5">
                  {tower.priorityList.map((entryId, i) => {
                    const kind = GENERIC_STAT_IDS.includes(entryId as never) ? 'stat' : 'skill';
                    return (
                      <div key={entryId} className="flex items-center justify-between gap-1 px-1.5 py-1 bg-white/[.04] text-[11px]">
                        <span className="truncate">
                          <span className="mono text-[9px] text-[var(--cyan)] mr-1">#{i + 1}</span>
                          {getEntryName(entryId, kind)}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <button
                            className="p-0.5 hover:text-white text-[hsl(var(--muted-foreground))]"
                            disabled={i === 0}
                            onClick={() => {
                              const next = [...tower.priorityList];
                              [next[i - 1], next[i]] = [next[i], next[i - 1]];
                              engine.setTowerPriorityList(tower.id, next);
                            }}
                          >
                            <ArrowUp size={11} />
                          </button>
                          <button
                            className="p-0.5 hover:text-white text-[hsl(var(--muted-foreground))]"
                            disabled={i === tower.priorityList.length - 1}
                            onClick={() => {
                              const next = [...tower.priorityList];
                              [next[i + 1], next[i]] = [next[i], next[i + 1]];
                              engine.setTowerPriorityList(tower.id, next);
                            }}
                          >
                            <ArrowDown size={11} />
                          </button>
                          <button
                            className="p-0.5 hover:text-[var(--danger)] text-[hsl(var(--muted-foreground))]"
                            onClick={() =>
                              engine.setTowerPriorityList(
                                tower.id,
                                tower.priorityList.filter((id) => id !== entryId),
                              )
                            }
                          >
                            <X size={11} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {tower.priorityList.length < 3 && (
                <div className="flex gap-1 mb-2">
                  <select
                    className="sel flex-1 !h-7 text-[11px]"
                    value={priorityPick}
                    onChange={(e) => setPriorityPick(e.target.value)}
                    data-testid="select-add-priority"
                  >
                    <option value="">Add priority entry...</option>
                    {availablePriorityEntries.map((e) => (
                      <option key={e.id} value={e.id}>{e.label}</option>
                    ))}
                  </select>
                  <button
                    className="btn btn-sm !h-7"
                    disabled={!priorityPick}
                    onClick={() => {
                      if (!priorityPick) return;
                      engine.setTowerPriorityList(tower.id, [...tower.priorityList, priorityPick]);
                      setPriorityPick('');
                    }}
                    data-testid="button-add-priority"
                  >
                    <Plus size={11} />
                  </button>
                </div>
              )}

              <div className="label !text-[9px] mb-1">Auto-Pick Fallback</div>
              <select
                className="sel !h-7 text-[11px]"
                value={tower.autoPickFallback}
                onChange={(e) => engine.setTowerAutoPickFallback(tower.id, e.target.value as AutoPickFallback)}
                data-testid="select-autopick-fallback"
              >
                <option value="ask">Ask Player</option>
                <option value="random">Pick Randomly</option>
                <option value="highest_total">Boost Highest-Total Slot</option>
              </select>
            </div>

            {/* RIG TIER */}
            <div className="mt-3" data-testid="section-tier">
              <div className="label !text-[9px] mb-1">
                Rig tier {tower.tier ?? 1} of {TOWER_TIER_CONFIG.maxTier} · {getTierName(tower.tier)} · {maxSlots} slot{maxSlots === 1 ? '' : 's'}
              </div>
              {(() => {
                const cost = engine.getTierUpgradeCost(tower);
                if (cost === null) return <div className="mono text-[10px] text-[var(--text-dim)]">Top tier.</div>;
                const next = (tower.tier ?? 1) + 1;
                const addSlot = TOWER_TIER_CONFIG.slots[next] > maxSlots;
                return (
                  <button className="btn btn-sm w-full !h-auto !py-1 !justify-between text-left" disabled={state.economy.fiat < cost} onClick={() => engine.upgradeTowerTier(tower.id)} data-testid="button-upgrade-tier">
                    <span className="flex flex-col">
                      <span>Upgrade to {getTierName(next)}</span>
                      <span className="mono text-[9px] opacity-80">+{(next - 1) * TOWER_TIER_CONFIG.statPointsPerTier}% stats · {TOWER_TIER_CONFIG.energy[next]} MW · {TOWER_TIER_CONFIG.bannerRarity[next]} banner{addSlot ? ' · +1 slot' : ''}</span>
                    </span>
                    <span className="mono text-[var(--fiat)]">${cost}</span>
                  </button>
                );
              })()}
            </div>

            {/* SELL TOWER */}
            <button
              className="btn btn-sm w-full mt-2 !border-[rgba(239,68,68,.4)] !text-[#fca5a5] hover:!bg-[rgba(239,68,68,.15)]"
              onClick={() => engine.sellTower(tower.id)}
              data-testid="button-sell-tower"
            >
              <Trash2 size={12} />Sell Tower (+${Math.round((tower.totalFiatInvested ?? 0) * COMBAT_CONFIG.towerSellRefundRatio)} · keeps bank)
            </button>
          </Section>
        </>
      ) : (
        <Section title="Squad Command" icon={<Radar size={12} />}>
          <div className="text-[12px] text-[hsl(var(--muted-foreground))]">
            {state.towers.length === 0 ? (
              <>No turrets deployed. Click a buildable hex to place one for <span className="mono text-[var(--fiat)]">${engine.getNextTowerCost()}</span>.</>
            ) : (
              <>Select a turret on the map, or tune a squad below. {state.towers.length} turret(s) online.</>
            )}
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
          </div>
        )}
      </Section>
    </div>
  );
}
