import { useState } from 'react';
import { Archive, BookOpen, Gift, Settings2, Sparkles, X } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { ATTACK_MODIFIERS } from '@/data/modifiers';
import {
  DIFFICULTY_PRESETS,
  type DifficultyPresetId,
} from '@/data/bannerRules';
import { BANNER_RARITIES, type EventBannerRouting } from '@/data/banners';
import { Section } from './ui';

export function BannerHubPanel({
  engine,
  state,
  onClose,
}: {
  engine: GameEngine;
  state: GameState;
  onClose: () => void;
}) {
  const [selectedBankIds, setSelectedBankIds] = useState<string[]>([]);
  const [tab, setTab] = useState<'banners' | 'codex' | 'difficulty'>('banners');

  const selectedTower = state.towers.find((t) => t.id === state.selectedTowerId) ?? state.towers[0] ?? null;
  const exchangeCost = state.difficultyConfig.bankExchangeCost;

  const toggleBankSelect = (id: string) => {
    setSelectedBankIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length < exchangeCost
          ? [...prev, id]
          : [...prev.slice(1), id],
    );
  };

  return (
    <div
      className="!fixed right-2 top-[76px] z-30 panel pointer-events-auto w-[360px] max-h-[calc(100dvh-160px)] overflow-y-auto p-4 rise shadow-2xl"
      data-testid="panel-banner-hub"
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Gift size={15} className="text-[var(--amber)]" />
          <span className="serif text-[15px] font-bold tracking-[.08em] uppercase">Banner Hub</span>
        </div>
        <button className="text-[hsl(var(--muted-foreground))] hover:text-white" onClick={onClose} data-testid="button-close-banner-hub">
          <X size={15} />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1 mb-3">
        <button className={`btn btn-sm ${tab === 'banners' ? 'btn-on' : ''}`} onClick={() => setTab('banners')}>
          <Archive size={11} />Banners
        </button>
        <button className={`btn btn-sm ${tab === 'codex' ? 'btn-on' : ''}`} onClick={() => setTab('codex')}>
          <BookOpen size={11} />Codex ({state.codex.length})
        </button>
        <button className={`btn btn-sm ${tab === 'difficulty' ? 'btn-on' : ''}`} onClick={() => setTab('difficulty')}>
          <Settings2 size={11} />Rules
        </button>
      </div>

      {tab === 'banners' && (
        <>
          <Section title={`Event Banners (${state.unassignedBanners.length}) · Next W${state.nextBannerEventWave}`} icon={<Sparkles size={12} />}>
            <div className="mb-2">
              <div className="label !text-[9px] mb-1">Unassigned Event Routing</div>
              <select
                className="sel !h-7 text-[11px]"
                value={state.eventBannerRouting}
                onChange={(e) => engine.setEventBannerRouting(e.target.value as EventBannerRouting)}
                data-testid="select-event-routing"
              >
                <option value="ask">Ask Player</option>
                <option value="highest_priority_match">Highest Priority Match</option>
                <option value="lowest_level">Lowest-Level Tower</option>
              </select>
            </div>

            {state.unassignedBanners.length === 0 ? (
              <div className="text-[11px] text-[hsl(var(--muted-foreground))]">
                No unassigned event banners waiting. Next event triggers at Wave {state.nextBannerEventWave}.
              </div>
            ) : (
              <div className="grid gap-1.5">
                {state.unassignedBanners.map((tok) => {
                  const rd = BANNER_RARITIES[tok.rarity];
                  const typeNote = tok.allowedTowerTypes
                    ? tok.allowedTowerTypes.map((id) => ATTACK_MODIFIERS[id].shortLabel).join('/')
                    : 'ANY';
                  return (
                    <div key={tok.id} className="flex items-center gap-1.5">
                      <button
                        className="btn btn-sm flex-1 !justify-between"
                        style={{ borderColor: rd.borderHex, color: rd.colorHex }}
                        disabled={!selectedTower}
                        onClick={() => selectedTower && engine.openBannerToken(tok.id, selectedTower.id)}
                        data-testid={`button-use-event-${tok.id}`}
                      >
                        <span>
                          {rd.shortLabel} ({rd.multiplier}×) · {typeNote}
                        </span>
                        <span className="mono text-[9px]">
                          {selectedTower ? `→ ${engine.getTowerDisplayName(selectedTower).slice(0, 12)}` : 'Select Tower'}
                        </span>
                      </button>
                      <button
                        className="btn btn-sm !px-2"
                        onClick={() => engine.bankBanner(tok.id)}
                        disabled={state.bankedBanners.length >= state.difficultyConfig.bankingCap}
                        title="Bank"
                      >
                        <Archive size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </Section>

          <Section title={`Banked Banners (${state.bankedBanners.length}/${state.difficultyConfig.bankingCap})`} icon={<Archive size={12} />}>
            <div className="text-[11px] text-[hsl(var(--muted-foreground))] mb-2">
              Select {exchangeCost} banked banners to exchange for 1 targeted banner on{' '}
              <b className="text-white">{selectedTower ? engine.getTowerDisplayName(selectedTower) : 'a selected tower'}</b>.
            </div>

            {state.bankedBanners.length === 0 ? (
              <div className="text-[11px] text-[hsl(var(--muted-foreground))]">No banked banners yet.</div>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {state.bankedBanners.map((tok) => {
                    const rd = BANNER_RARITIES[tok.rarity];
                    const chosen = selectedBankIds.includes(tok.id);
                    return (
                      <button
                        key={tok.id}
                        onClick={() => toggleBankSelect(tok.id)}
                        className={`btn btn-sm mono text-[10px] ${chosen ? 'btn-on' : ''}`}
                        style={{
                          borderColor: rd.borderHex,
                          color: rd.colorHex,
                          boxShadow: chosen ? `0 0 0 1px ${rd.colorHex}` : undefined,
                        }}
                        data-testid={`button-select-banked-${tok.id}`}
                      >
                        {rd.shortLabel} ({rd.multiplier}×)
                      </button>
                    );
                  })}
                </div>
                <button
                  className="btn btn-amber w-full"
                  disabled={!selectedTower || selectedBankIds.length !== exchangeCost}
                  onClick={() => {
                    if (!selectedTower) return;
                    const res = engine.exchangeBankedBanners(selectedBankIds, selectedTower.id);
                    if (res) setSelectedBankIds([]);
                  }}
                  data-testid="button-exchange-banked"
                >
                  Exchange {selectedBankIds.length}/{exchangeCost} → 1 Targeted Banner
                </button>
              </>
            )}
          </Section>
        </>
      )}

      {tab === 'codex' && (
        <Section title={`Discovered Combinations (${state.codex.length})`} icon={<BookOpen size={12} />}>
          {state.codex.length === 0 ? (
            <div className="text-[11px] text-[hsl(var(--muted-foreground))]">
              Fill all 3 slots on any tower to discover and record its combination here.
            </div>
          ) : (
            <div className="grid gap-2">
              {state.codex.map((entry) => (
                <div key={entry.key} className="p-2 border border-[var(--line)] bg-white/[.02]" data-testid={`codex-entry-${entry.key}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-[var(--amber)]">{entry.name}</span>
                    <span className="mono text-[9px] text-[hsl(var(--muted-foreground))]">
                      Wave {entry.discoveredWave}
                    </span>
                  </div>
                  <div className="text-[11px] text-[hsl(var(--muted-foreground))] mt-0.5">{entry.blurb}</div>
                </div>
              ))}
            </div>
          )}
        </Section>
      )}

      {tab === 'difficulty' && (
        <Section title="Difficulty Levers" icon={<Settings2 size={12} />}>
          <div className="grid grid-cols-3 gap-1 mb-3">
            {(['standard', 'hardcore', 'sandbox'] as DifficultyPresetId[]).map((preset) => (
              <button
                key={preset}
                className={`btn btn-sm ${state.difficulty === preset ? 'btn-on' : ''}`}
                onClick={() => engine.setDifficulty(preset)}
                data-testid={`button-difficulty-${preset}`}
              >
                {DIFFICULTY_PRESETS[preset].label}
              </button>
            ))}
          </div>
          <div className="grid gap-1 mono text-[10px] text-[hsl(var(--muted-foreground))]">
            <div>Level-up banners: [{state.difficultyConfig.levelUpThresholds.join(', ')}, +{state.difficultyConfig.levelUpRepeatInterval}]</div>
            <div>Event cadence: every {state.difficultyConfig.bannerEventMinWaves}–{state.difficultyConfig.bannerEventMaxWaves} waves ({state.difficultyConfig.picksPerEvent} pick/event)</div>
            <div>Diminishing returns: {state.difficultyConfig.enableDiminishingReturns ? 'ON' : 'OFF'}</div>
            <div>Skill magnitude scale: {Math.round(state.difficultyConfig.skillMagnitudeScale * 100)}%</div>
            <div>Banking cap: {state.difficultyConfig.bankingCap} · Exchange cost: {state.difficultyConfig.bankExchangeCost}</div>
            <div>Starting rerolls: {state.difficultyConfig.startingRerolls} · Current: {state.rerollsRemaining}</div>
          </div>
        </Section>
      )}
    </div>
  );
}
