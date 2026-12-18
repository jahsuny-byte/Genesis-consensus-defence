import { useState } from 'react';
import { Battery, Bug, Coins, Cpu, Crosshair, DollarSign, Gift, Hexagon, Home, Pause, Play, RefreshCw, RotateCcw, Save, Shield, Sliders, Wallet, Zap, ZoomIn, ZoomOut, SlidersHorizontal } from 'lucide-react';
import { getRollingShare } from '@/systems/consensus';
import type { GameEngine, GameState } from '@/core/state';
import { ATTACK_MODIFIERS, IMPLEMENTED_ATTACK_MODIFIER_IDS } from '@/data/modifiers';
import type { MountedGameHandle } from './gameInstance';
import { fmt } from './ui';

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

export function TopBar({ engine, state, handle, baseOpen, towerOpen, bannersOpen, onToggleBase, onToggleTower, onToggleBanners }: Props) {
  const e = state.economy;
  const myShare = getRollingShare(state.consensus, 0);
  const hpPct = Math.min(100, (myShare / 0.51) * 100);
  const hpColor = myShare >= 0.4 ? 'var(--danger)' : myShare >= 0.2 ? 'var(--emerald)' : 'var(--amber)';
  const bannerBadge = state.unassignedBanners.length + state.bankedBanners.length;
  return (
    <div className="absolute top-0 inset-x-0 p-2 flex flex-wrap gap-2 items-stretch pointer-events-none z-20">
      <div className="panel pointer-events-auto flex items-center gap-2.5 px-2.5 py-2">
        <Hexagon size={20} className="text-[var(--cyan)] shrink-0" />
        <div className="leading-none">
          <div className="text-[12px] font-bold tracking-[.1em]">GENESIS<span className="text-[var(--cyan)]">/</span>DEFENSE</div>
          <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1">SEED #{state.seed}</div>
        </div>
        <div className="border-l border-[var(--line)] pl-2.5 leading-none">
          <div className="label !text-[9px]">Wave</div>
          <div className="mono text-[18px] font-bold text-[var(--cyan)]" data-testid="text-wave">{String(state.wave).padStart(2, '0')}</div>
        </div>
        <div className="border-l border-[var(--line)] pl-2.5 w-[92px]">
          <div className="flex justify-between items-center"><span className="label !text-[9px] flex gap-1 items-center"><Shield size={10} />Share</span><span className="mono text-[11px] font-bold" style={{ color: hpColor }} data-testid="text-share">{(myShare * 100).toFixed(1)}%</span></div>
          <div className="bar mt-1"><i style={{ width: `${hpPct}%`, background: hpColor }} /></div>
        </div>
      </div>

      <div className="panel pointer-events-auto flex items-center justify-between py-2 flex-1 min-w-0 overflow-x-auto">
        <Res id="energy" icon={<Zap size={15} />} label="Energy" value={fmt(e.energy)} color="var(--cyan)" />
        <Res id="hash" icon={<Cpu size={15} />} label="Hash" value={fmt(e.hash)} color="var(--amber)" sub={`build ${engine.getNextTowerCost()}`} />
        <Res id="coin" icon={<Coins size={15} />} label="Coin" value={fmt(e.coin, 2)} color="var(--emerald)" sub={`$${fmt(e.coinPrice, 2)}`} />
        <Res id="fiat" icon={<DollarSign size={15} />} label="Fiat" value={`$${fmt(e.fiat, 2)}`} color="var(--fiat)" />
      </div>

      <div className="panel pointer-events-auto flex items-center gap-1 px-1.5 py-2">
        {([1, 2, 3] as const).map((s) => (
          <button key={s} className={`btn btn-sm mono !px-1.5 ${state.gameSpeed === s ? 'btn-on' : ''}`} onClick={() => engine.setGameSpeed(s)} data-testid={`button-speed-${s}`}>{s}x</button>
        ))}
        <button className={`btn btn-sm !px-1.5 ${state.paused ? 'btn-amber' : ''}`} onClick={() => engine.togglePause()} data-testid="button-pause" title={state.paused ? 'Resume' : 'Pause'}>
          {state.paused ? <Play size={13} /> : <Pause size={13} />}{state.paused ? 'RESUME' : ''}
        </button>
        <span className="w-px h-5 bg-[var(--line)] mx-0.5" />
        <button className="btn btn-sm !px-1.5" onClick={() => handle?.zoomIn()} data-testid="button-zoom-in" title="Zoom in"><ZoomIn size={13} /></button>
        <button className="btn btn-sm !px-1.5" onClick={() => handle?.zoomOut()} data-testid="button-zoom-out" title="Zoom out"><ZoomOut size={13} /></button>
        <button className="btn btn-sm !px-1.5" onClick={() => handle?.resetCamera()} data-testid="button-reset-camera" title="Reset camera"><RotateCcw size={13} /></button>
        <button className="btn btn-sm !px-1.5" onClick={() => handle?.showWholeMap()} data-testid="button-whole-map" title="Show all six boards"><Hexagon size={13} /></button>
        <span className="w-px h-5 bg-[var(--line)] mx-0.5" />
        <button className={`btn btn-sm !px-2 ${bannersOpen ? 'btn-on' : ''}`} onClick={onToggleBanners} data-testid="button-toggle-banners">
          <Gift size={13} />BANNERS{bannerBadge > 0 ? ` (${bannerBadge})` : ''}
        </button>
        <button className={`btn btn-sm !px-2 ${towerOpen ? 'btn-on' : ''}`} onClick={onToggleTower} data-testid="button-toggle-towers"><Crosshair size={13} />SQUADS</button>
        <button className={`btn !px-2.5 ${baseOpen ? 'btn-on' : 'btn-amber'}`} onClick={onToggleBase} data-testid="button-toggle-base"><Home size={14} />BASE</button>
      </div>
    </div>
  );
}

export function WavePanel({ engine, state }: { engine: GameEngine; state: GameState }) {
  const e = state.economy;
  const found = e.lastWaveBlocksFound;
  const pool = Math.max(1, e.lastWaveBlocksPool);
  const pct = (found / pool) * 100;
  const between = state.phase === 'between_waves';
  return (
    <div className="panel pointer-events-auto w-[300px] p-3 rise" data-testid="panel-wave">
      <div className="flex items-center justify-between">
        <span className="label">Mining Pool / Last Wave</span>
        <span className={`mono text-[10px] px-1.5 py-[2px] border ${e.frontierIntelUnlocked ? 'text-[var(--emerald)] border-[var(--emerald)]' : 'text-[hsl(var(--muted-foreground))] border-[var(--line)]'}`} data-testid="status-intel">
          {e.frontierIntelUnlocked ? '>50% INTEL ON' : 'INTEL LOCKED'}
        </span>
      </div>
      <div className="mono text-[13px] mt-2" data-testid="text-blocks">Found <b className="text-[var(--emerald)]">{found}</b> of {e.lastWaveBlocksPool} blocks</div>
      <div className="relative bar !h-2 mt-1.5">
        <i style={{ width: `${pct}%`, background: 'var(--emerald)' }} />
        <span className="absolute top-0 bottom-0 left-1/2 w-px bg-[var(--amber)]" />
      </div>
      <div className="flex justify-between mono text-[10px] text-[hsl(var(--muted-foreground))] mt-1"><span>{fmt(pct, 1)}% share</span><span className="text-[var(--amber)]">50% threshold</span></div>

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
                    ? <span className="mono text-[10px] text-[var(--amber)]">{t.entrances.length}E · L{t.pathLength} · x{fmt(t.rewardMultiplier, 2)}</span>
                    : <span className="mono text-[10px] text-[hsl(var(--muted-foreground))]">? ? ?</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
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
        const afford = state.economy.hash >= cost;
        return (
          <button
            key={id}
            onClick={() => engine.setSelectedBuildType(id)}
            title={`${def.name} (${cost} H) — ${def.description}`}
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
            <span className="mono text-[10px]" style={{ color: afford ? 'var(--amber)' : 'var(--danger)' }}>
              {cost} H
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
  const hasOverride = ov.entranceCount !== null || ov.pathLength !== null;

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
          <div className="flex items-center justify-between mb-1">
            <span className="label !text-[9px]">Path Length</span>
            <div className="flex items-center gap-1.5">
              <span className="mono text-[11px] text-[var(--cyan)]">
                {ov.pathLength === null ? 'Auto' : `${ov.pathLength} hex`}
              </span>
              {ov.pathLength !== null && (
                <button
                  className="btn btn-sm !h-5 !px-1.5 text-[10px]"
                  onClick={() => engine.setDebugTileOverrides({ pathLength: null })}
                >
                  Auto
                </button>
              )}
            </div>
          </div>
          <input
            type="range"
            className="range"
            min={2}
            max={8}
            value={ov.pathLength ?? 4}
            onChange={(e) => engine.setDebugTileOverrides({ pathLength: Number(e.target.value) })}
            data-testid="input-override-path-length"
          />
          <div className="flex justify-between mono text-[9px] text-[hsl(var(--muted-foreground))] mt-0.5">
            <span>2 hex</span>
            <span>8 hex</span>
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
  const last = c.history[c.history.length - 1] ?? [];
  const rows = c.pools
    .map((p) => ({ p, share: getRollingShare(c, p.id), last: last[p.id] ?? 0 }))
    .sort((a, b) => b.p.totalSignatures - a.p.totalSignatures);
  return (
    <div className="panel pointer-events-auto w-[300px] p-3 rise" data-testid="panel-pools">
      <div className="flex items-center justify-between">
        <span className="label">Network Pools</span>
        <span className="mono text-[10px] text-[hsl(var(--muted-foreground))]">share / signed</span>
      </div>
      <div className="mt-2 flex flex-col gap-1.5">
        {rows.map(({ p, share, last: l }, rank) => (
          <div key={p.id} data-testid={`row-pool-${p.id}`}>
            <div className="flex items-center justify-between text-[12px]">
              <span className="flex items-center gap-1.5">
                <span className="mono text-[10px] text-[hsl(var(--muted-foreground))] w-3">{rank + 1}</span>
                <span className="inline-block w-2.5 h-2.5" style={{ background: p.color }} />
                <span className={p.isPlayer ? 'font-bold' : ''}>{p.name}</span>
              </span>
              <span className="mono text-[11px]">
                <b style={{ color: share >= 0.4 ? 'var(--danger)' : undefined }}>{(share * 100).toFixed(1)}%</b>
                <span className="text-[hsl(var(--muted-foreground))]"> · {p.totalSignatures}{l ? ` (+${l})` : ''}</span>
              </span>
            </div>
            <div className="bar mt-0.5"><i style={{ width: `${Math.min(100, (share / 0.51) * 100)}%`, background: p.color }} /></div>
          </div>
        ))}
      </div>
      <div className="mono text-[10px] text-[hsl(var(--muted-foreground))] mt-2">Bar full = 51%. Most signatures wins.</div>
    </div>
  );
}
