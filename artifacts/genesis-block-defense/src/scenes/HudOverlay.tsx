import { useLayoutEffect, useRef, useState } from 'react';
import { Battery, Bug, ChevronDown, ChevronRight, Coins, Cpu, Crosshair, DollarSign, Gift, Hexagon, Home, Pause, Play, RefreshCw, RotateCcw, Save, Shield, Sliders, Wallet, Zap, ZoomIn, ZoomOut, SlidersHorizontal } from 'lucide-react';
import { getRollingShare } from '@/systems/consensus';
import type { GameEngine, GameState } from '@/core/state';
import { ATTACK_MODIFIERS, IMPLEMENTED_ATTACK_MODIFIER_IDS } from '@/data/modifiers';
import type { MountedGameHandle } from './gameInstance';
import { fmt } from './ui';
import { AudioControl } from './AudioControl';
import { OscillatorStrip } from './OscillatorStrip';
import { getMatch } from './gameInstance';
import { CONSENSUS_CONFIG } from '@/data/consensus';

interface Props {
  engine: GameEngine;
  state: GameState;
  handle: MountedGameHandle | null;
  baseOpen: boolean;
  towerOpen: boolean;
  bannersOpen: boolean;
  onToggleBase: () => void;
  onToggleTower: () => void;
  onToggleBanners: () => void;
  onOpenSave: () => void;
}

function Res({ icon, label, value, color, sub, id }: { icon: React.ReactNode; label: string; value: string; color: string; sub?: string; id: string }) {
  return (
    <div className="flex items-center gap-1 px-2 border-l border-[var(--line)] first:border-0 shrink-0 whitespace-nowrap" data-testid={`text-${id}`}>
      <span style={{ color }}>{icon}</span>
      <div className="leading-none">
        <div className="label !text-[9px]">{label}</div>
        <div className="mono text-[13px] font-bold mt-1" style={{ color }}>{value}</div>
      </div>
      {sub && <div className="mono text-[9px] text-[hsl(var(--muted-foreground))] self-end pb-[1px]">{sub}</div>}
    </div>
  );
}

/** Width of the left panel column plus its gap. */
const SIDE_COLUMN = 308;

/**
 * Top bar panels that wrap to a new row start to the right of the side panels, so they never cover them.
 * Checked on every update, because the numbers in the bar grow during a match.
 */
function useWrapMargins() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const bar = ref.current;
      if (!bar) return;
      const items = ([...bar.children] as HTMLElement[]).filter((c) => getComputedStyle(c).position !== 'fixed');
      for (const c of items) c.style.marginLeft = '';
      items.forEach((c, i) => {
        const wrapped = i > 0 && c.offsetTop > items[i - 1].offsetTop;
        // On very narrow screens there is no room beside the side panels.
        if (wrapped && bar.clientWidth - 16 >= SIDE_COLUMN + c.offsetWidth) c.style.marginLeft = `${SIDE_COLUMN}px`;
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  });
  return ref;
}

export function TopBar({ engine, state, handle, baseOpen, towerOpen, bannersOpen, onToggleBase, onToggleTower, onToggleBanners }: Props) {
  const e = state.economy;
  const bannerBadge = state.unassignedBanners.length;
  const ref = useWrapMargins();
  return (
    <div ref={ref} className="absolute top-0 inset-x-0 p-2 flex flex-wrap gap-2 items-stretch pointer-events-none z-20">
      <div className="panel pointer-events-auto flex items-center gap-2.5 px-2.5 py-2">
        <Hexagon size={20} className="text-[var(--cyan)] shrink-0" />
        <div className="leading-none">
          <div className="serif text-[15px] font-bold tracking-[.1em]">GENESIS<span className="text-[var(--cyan)]">/</span>DEFENSE</div>
          <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1">SEED #{state.seed}</div>
        </div>
        <div className="border-l border-[var(--line)] pl-2.5 leading-none">
          <div className="label !text-[9px]">Wave</div>
          <div className="mono text-[18px] font-bold text-[var(--cyan)]" data-testid="text-wave">{String(state.wave).padStart(2, '0')}</div>
        </div>
      </div>

      <OscillatorStrip state={state} />

      <div className="panel pointer-events-auto flex items-center py-2" data-testid="panel-private">
        <Res id="energy" icon={<Zap size={13} />} label="Energy" value={`${fmt(e.energy)} MWh`} color="var(--cyan)" />
        <Res id="hash" icon={<Cpu size={13} />} label="Mining" value={`${fmt(Math.max(0, engine.getSpareHash()))} H`} color="var(--amber)" />
        <Res id="coin" icon={<Coins size={13} />} label="Coin" value={fmt(e.coin, 2)} color="var(--emerald)" />
        <Res id="fiat" icon={<DollarSign size={13} />} label="Fiat" value={`$${fmt(e.fiat, 2)}`} color="var(--fiat)" sub={`build $${engine.getNextTowerCost()}`} />
      </div>

      <div className="panel pointer-events-auto flex items-center gap-1 px-1.5 py-2" data-testid="panel-controls">
        {([1, 2, 3] as const).map((s) => (
          <button key={s} className={`btn btn-sm mono !px-1.5 ${state.gameSpeed === s ? 'btn-on' : ''}`} onClick={() => engine.setGameSpeed(s)} data-testid={`button-speed-${s}`}>{s}x</button>
        ))}
        <button className={`btn btn-sm !px-1.5 ${state.paused ? 'btn-amber' : ''}`} onClick={() => engine.togglePause()} data-testid="button-pause" title={state.paused ? 'Resume' : 'Pause'}>
          {state.paused ? <Play size={13} /> : <Pause size={13} />}{state.paused ? 'RESUME' : ''}
        </button>
        <AudioControl />
        <span className="w-px h-5 bg-[var(--line)] mx-0.5" />
        <button className={`btn btn-sm !px-2 ${bannersOpen ? 'btn-on' : ''}`} onClick={onToggleBanners} data-testid="button-toggle-banners">
          <Gift size={13} />BANNERS{bannerBadge > 0 ? ` (${bannerBadge})` : ''}
        </button>
        <button className={`btn btn-sm !px-2 ${towerOpen ? 'btn-on' : ''}`} onClick={onToggleTower} data-testid="button-toggle-towers"><Crosshair size={13} />SQUADS</button>
        <button className={`btn !px-2.5 ${baseOpen ? 'btn-on' : 'btn-amber'}`} onClick={onToggleBase} data-testid="button-toggle-base"><Home size={14} />BASE</button>
      </div>
      <div className="!fixed left-[552px] bottom-[56px] panel pointer-events-auto flex items-center gap-1 px-1.5 py-1.5" data-testid="panel-map-controls">
          <button className="btn btn-sm !px-1.5" onClick={() => handle?.zoomIn()} data-testid="button-zoom-in" title="Zoom in"><ZoomIn size={13} /></button>
          <button className="btn btn-sm !px-1.5" onClick={() => handle?.zoomOut()} data-testid="button-zoom-out" title="Zoom out"><ZoomOut size={13} /></button>
          <button className="btn btn-sm !px-1.5" onClick={() => handle?.resetCamera()} data-testid="button-reset-camera" title="Reset camera"><RotateCcw size={13} /></button>
          <button className="btn btn-sm !px-1.5" onClick={() => handle?.showWholeMap()} data-testid="button-whole-map" title="Show all six boards"><Hexagon size={13} /></button>
      </div>
    </div>
  );
}

/** Match-ending warning. Sits above the side panels so nothing can push it off screen or cover it. */
export function NetworkWarning({ state }: { state: GameState }) {
  const failing = state.consensus.failStreak ?? 0;
  if (failing <= 0) return null;
  const waves = CONSENSUS_CONFIG.networkFailWaves;
  return (
    <div className="panel pointer-events-auto w-[300px] px-3 py-2 text-[12px] font-bold" style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }} role="alert" data-testid="text-network-failing">
      Failing {Math.min(failing, waves)}/{waves}. Sign {Math.round(CONSENSUS_CONFIG.networkFailSignedShare * 100)}% or the match ends.
    </div>
  );
}

export function WavePanel({ engine, state }: { engine: GameEngine; state: GameState }) {
  const e = state.economy;
  const found = e.lastWaveBlocksFound;
  const pool = Math.max(1, e.lastWaveBlocksPool);
  const pct = (found / pool) * 100;
  const between = state.phase === 'between_waves';
  const [open, setOpen] = useState(true);
  return (
    <div className="panel pointer-events-auto w-[300px] p-3 rise" data-testid="panel-wave">
      <div className="flex items-center justify-between">
        <CollapseToggle open={open} onClick={() => setOpen((v) => !v)} label="Mining Pool / Last Wave" testId="toggle-wave" />
        <span className={`mono text-[10px] px-1.5 py-[2px] border ${e.frontierIntelUnlocked ? 'text-[var(--emerald)] border-[var(--emerald)]' : 'text-[hsl(var(--muted-foreground))] border-[var(--line)]'}`} data-testid="status-intel">
          {e.frontierIntelUnlocked ? '>50% INTEL ON' : 'INTEL LOCKED'}
        </span>
      </div>
      {open && (<>
      <div className="mono text-[13px] mt-2" data-testid="text-blocks">Found <b className="text-[var(--emerald)]">{found}</b> of {e.lastWaveBlocksPool} blocks</div>
      <div className="relative bar !h-2 mt-1.5">
        <i style={{ width: `${pct}%`, background: 'var(--emerald)' }} />
        <span className="absolute top-0 bottom-0 left-1/2 w-px bg-[var(--amber)]" />
      </div>
      <div className="flex justify-between mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1"><span>{fmt(pct, 1)}% share</span><span className="text-[var(--amber)]">50% threshold</span></div>

      {e.lastWaveKillCoin !== undefined && (
        <div className="flex justify-between mono text-[11px] mt-2" data-testid="text-coin-split"><span>Kills <b className="text-[var(--emerald)]">+{fmt(e.lastWaveKillCoin, 2)}</b></span><span>Mining <b className="text-[var(--amber)]">+{fmt(e.lastWaveHashCoin ?? 0, 2)}</b> coin</span></div>
      )}

      {state.phase === 'wave_active' && (
        <div className="mt-3 flex items-center gap-2 text-[12px]"><span className="w-2 h-2 bg-[var(--danger)] blink" />Wave {state.wave} live — <span className="mono">{state.enemies.length} hostiles, {state.spawnQueue.length} queued{state.respawnQueue?.length ? `, ${state.respawnQueue.length} respawning` : ""}</span></div>
      )}
      {between && (
        <div className="mt-3">
          <div className="text-[12px] text-[hsl(var(--muted-foreground))]">Click a <b className="text-[var(--cyan)]">?</b> frontier hex on the map, or deploy here:</div>
          <div className="mt-2 grid gap-1.5">
            {state.frontier.map((f, i) => {
              const t = f.previewTile;
              return (
                <button key={f.id} className="btn !h-auto py-1.5 !justify-between text-left" onClick={() => engine.revealFrontierTile(f.id)} data-testid={`button-frontier-${f.id}`}>
                  <span className="flex items-center gap-2"><span className="mono text-[var(--cyan)]">S{i + 1}</span>
                    {e.frontierIntelUnlocked ? <span className="text-[11px] font-normal">{t.modifier?.label ?? 'Standard'}</span> : <span className="text-[11px] font-normal text-[hsl(var(--muted-foreground))]">Unknown sector</span>}
                  </span>
                  {e.frontierIntelUnlocked
                    ? <span className="mono text-[10px] text-[var(--amber)]">{t.entrances.length}E · x{fmt(t.rewardMultiplier, 2)}</span>
                    : <span className="mono text-[10px] text-[hsl(var(--muted-foreground))]">? ? ?</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      </>)}
      {!open && between && state.frontier.length > 0 && (
        <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1">Click a <b className="text-[var(--cyan)]">?</b> on the map to start the next wave.</div>
      )}
    </div>
  );
}

/** Header button that collapses a HUD panel. */
function CollapseToggle({ open, onClick, label, testId }: { open: boolean; onClick: () => void; label: string; testId: string }) {
  return (
    <button className="flex items-center gap-1 label hover:text-white" onClick={onClick} aria-expanded={open} data-testid={testId}>
      {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
      {label}
    </button>
  );
}

export function TowerBuildBar({ engine, state }: { engine: GameEngine; state: GameState }) {
  return (
    <div className="panel pointer-events-auto flex items-center gap-1 p-1.5" data-testid="panel-build-bar">
      <span className="label !text-[9px] px-1.5 hidden sm:inline">Build</span>
      {IMPLEMENTED_ATTACK_MODIFIER_IDS.map((id, idx) => {
        const def = ATTACK_MODIFIERS[id];
        const cost = engine.getNextTowerCost(id);
        const active = state.selectedBuildType === id;
        const afford = state.economy.fiat >= cost;
        return (
          <button
            key={id}
            onClick={() => engine.setSelectedBuildType(id)}
            title={`${def.name} ($${cost}) — ${def.description}`}
            data-testid={`button-build-${id}`}
            className={`btn !h-auto py-1 px-2 flex-col !gap-0.5 ${active ? 'btn-on' : ''}`}
            style={{
              borderColor: active ? def.accentHex : undefined,
              boxShadow: active ? `inset 0 2px 0 ${def.accentHex}` : undefined,
            }}
          >
            <span className="flex items-center gap-1 text-[11px] font-bold">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: def.accentHex }} />
              {def.shortLabel}
              <span className="mono text-[9px] opacity-50">{idx + 1}</span>
            </span>
            <span className="mono text-[10px]" style={{ color: afford ? 'var(--fiat)' : 'var(--danger)' }}>
              ${cost}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function DebugBar({ engine, state, onOpenSave, onOpenTuning }: { engine: GameEngine; state: GameState; onOpenSave: () => void; onOpenTuning?: () => void }) {
  const [tileConfigOpen, setTileConfigOpen] = useState(false);
  const ov = state.debugTileOverrides;
  const hasOverride = ov.entranceCount !== null;

  return (
    <div className="pointer-events-auto flex flex-col items-start gap-1.5">
      {tileConfigOpen && (
        <div className="panel p-3 w-[320px] rise" data-testid="panel-debug-tile-config">
          <div className="flex items-center justify-between mb-2">
            <span className="label">Next Tile Test Overrides</span>
            <button className="btn btn-sm !h-6" onClick={() => engine.regenerateFrontier()} title="Regenerate next tile preview">
              <RefreshCw size={11} />Regen
            </button>
          </div>
          <div className="label !text-[9px] mb-1">Entrances per Tile</div>
          <div className="grid grid-cols-3 gap-1 mb-2.5">
            {([null, 1, 2] as const).map((n) => (
              <button
                key={String(n)}
                className={`btn btn-sm mono ${ov.entranceCount === n ? 'btn-on' : ''}`}
                onClick={() => engine.setDebugTileOverrides({ entranceCount: n })}
                data-testid={`button-override-entrances-${n ?? 'auto'}`}
              >
                {n === null ? 'Auto' : n}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="panel flex items-center gap-1 p-1.5">
        <Bug size={13} className="text-[hsl(var(--muted-foreground))] mx-1" />
        <button className={`btn btn-sm ${tileConfigOpen || hasOverride ? 'btn-on' : ''}`} onClick={() => setTileConfigOpen((v) => !v)} data-testid="button-debug-tile-config">
          <Sliders size={12} />Tile Config{hasOverride ? ' *' : ''}
        </button>
        <button className="btn btn-sm" onClick={() => engine.debugSimulateMajorityBlocks()} data-testid="button-debug-majority"><Battery size={12} />&gt;50% Blocks</button>
        <button className="btn btn-sm" onClick={() => engine.debugOpenBanner()} data-testid="button-debug-banner"><Gift size={12} />Banner</button>
        <button className="btn btn-sm" onClick={() => engine.debugGrantResources()} data-testid="button-debug-resources"><Wallet size={12} />+Resources</button>
        <button className="btn btn-sm" onClick={onOpenSave} data-testid="button-debug-save"><Save size={12} />Save / Load</button>
        {onOpenTuning && <button className="btn btn-sm" onClick={onOpenTuning} data-testid="button-debug-tuning"><SlidersHorizontal size={12} />Tuning</button>}
      </div>
    </div>
  );
}

export function PoolsPanel({ state }: { state: GameState }) {
  const c = state.consensus;
  // Coin is public (fiat stays private). Pool 0 is the player; bots are keyed by pool id.
  const bots = getMatch().bots;
  const coinOf = (id: number) => (id === 0 ? state.economy.coin : bots.find((b) => b.poolId === id)?.engine.state.economy.coin ?? 0);
  const hold = CONSENSUS_CONFIG.majorityHoldWaves;
  const streak = c.majorityStreak;
  const failing = c.failStreak ?? 0;
  const rows = c.pools
    .map((p) => ({ p, share: getRollingShare(c, p.id), coin: coinOf(p.id) }))
    .sort((a, b) => b.share - a.share);
  const [open, setOpen] = useState(true);
  const me = rows.find((r) => r.p.isPlayer);
  return (
    <div className="panel pointer-events-auto w-[300px] p-3 rise" data-testid="panel-pools">
      <div className="flex items-center justify-between">
        <CollapseToggle open={open} onClick={() => setOpen((v) => !v)} label="Network Pools" testId="toggle-pools" />
        <span className="mono text-[10px] text-[hsl(var(--muted-foreground))]">{open ? 'share / coin' : me ? `you ${(me.share * 100).toFixed(1)}% · #${rows.indexOf(me) + 1}` : ''}</span>
      </div>
      {open && (<>
      <div className="mt-2 flex flex-col gap-1.5">
        {rows.map(({ p, share, coin }, rank) => (
          <div key={p.id} data-testid={`row-pool-${p.id}`}>
            <div className="flex items-center justify-between text-[12px]">
              <span className="flex items-center gap-1.5">
                <span className="mono text-[10px] text-[hsl(var(--muted-foreground))] w-3">{rank + 1}</span>
                <span className="inline-block w-2.5 h-2.5" style={{ background: p.color }} />
                <span className={p.isPlayer ? 'font-bold' : ''}>{p.name}</span>
                {streak?.poolId === p.id && <span className="mono text-[10px]" style={{ color: 'var(--danger)' }} data-testid="text-majority-streak">51% {Math.min(streak.rounds, hold)}/{hold}</span>}
              </span>
              <span className="mono text-[11px]">
                <b style={{ color: share >= 0.4 ? 'var(--danger)' : undefined }}>{(share * 100).toFixed(1)}%</b>
                <span className="inline-block w-[64px] text-right" style={{ color: 'var(--emerald)' }} data-testid={`text-pool-coin-${p.id}`}>{fmt(coin, 1)} C</span>
              </span>
            </div>
            <div className="bar mt-0.5"><i style={{ width: `${Math.min(100, (share / 0.51) * 100)}%`, background: p.color }} /></div>
          </div>
        ))}
      </div>
      {c.lastSignedShare !== undefined && (
        <div className="mt-2 pt-2 border-t border-[var(--line)] text-[12px]" data-testid="row-network-health">
          <div className="flex items-center justify-between">
            <span>Network signed</span>
            <b className="mono text-[11px]" style={{ color: failing ? 'var(--danger)' : 'var(--emerald)' }}>{(c.lastSignedShare * 100).toFixed(0)}%</b>
          </div>
        </div>
      )}
      <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-2">Bar full = 51%. Hold it {hold} waves in a row to win.</div>
      </>)}
    </div>
  );
}
