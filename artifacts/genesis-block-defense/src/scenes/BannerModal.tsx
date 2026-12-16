import { Crown, Dices, Gift } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { BANNER_RARITIES } from '@/data/banners';
import { ModalShell } from './ui';

export function BannerModal({ engine, state }: { engine: GameEngine; state: GameState }) {
  const b = state.activeBanner;
  if (!b) return null;
  const r = BANNER_RARITIES[b.rarity];
  return (
    <ModalShell testid="modal-banner" width={b.options.length > 2 ? 760 : 580} accent={r.borderHex}>
      <div className="flex items-center gap-3">
        <Gift size={22} style={{ color: r.colorHex }} />
        <div>
          <div className="text-[20px] font-bold tracking-[.08em] uppercase" style={{ color: r.colorHex }} data-testid="text-banner-rarity">{r.label}</div>
          <div className="mono text-[11px] text-[hsl(var(--muted-foreground))]">target {b.targetTowerId} · +{r.levelsGranted} lvl · {Math.round(r.costDiscount * 100)}% discount · balance {state.economy.hash} H</div>
        </div>
      </div>
      <div className={`grid gap-3 mt-4 ${b.options.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        {b.options.map((o) => {
          const afford = state.economy.hash >= o.costHash;
          return (
            <button key={o.id} onClick={() => engine.selectBannerOption(o.id)} data-testid={`button-banner-option-${o.id}`}
              className="text-left p-3 border bg-white/[.02] hover:bg-white/[.05] transition-colors flex flex-col gap-2 disabled:opacity-40"
              style={{ borderColor: o.accentHex, boxShadow: `inset 3px 0 0 ${o.accentHex}` }} disabled={!afford}>
              <div className="flex items-center justify-between gap-2">
                <span className="mono text-[10px] uppercase" style={{ color: o.accentHex }}>{o.kind}</span>
                {o.isUltimateUnlock && <span className="mono text-[10px] px-1.5 py-[1px] flex items-center gap-1" style={{ background: r.colorHex, color: '#05080f' }}><Crown size={10} />ULTIMATE</span>}
              </div>
              <div className="text-[14px] font-bold leading-tight">{o.name}</div>
              <div className="text-[12px] text-[hsl(var(--muted-foreground))] flex-1">{o.description}</div>
              <div className="flex justify-between items-end">
                <span className="mono text-[11px] text-[var(--cyan)]">+{o.levelsGranted} LV</span>
                <span className="mono text-[16px] font-bold" style={{ color: afford ? 'var(--amber)' : 'var(--danger)' }}>{o.costHash} H</span>
              </div>
            </button>
          );
        })}
        {b.options.length === 0 && <div className="text-[13px] text-[hsl(var(--muted-foreground))]">This turret has maxed every available modifier.</div>}
      </div>
      <div className="flex justify-between mt-4">
        <button className="btn" disabled={state.rerollsRemaining <= 0} onClick={() => engine.rerollActiveBanner()} data-testid="button-reroll"><Dices size={14} />Reroll <span className="mono">({state.rerollsRemaining})</span></button>
        <button className="btn" onClick={() => engine.dismissBanner()} data-testid="button-dismiss-banner">Dismiss</button>
      </div>
    </ModalShell>
  );
}
