import { useRef, useState } from 'react';
import { Crown, Dices, Gift, GripHorizontal, X } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { BANNER_RARITIES } from '@/data/banners';

export function BannerModal({ engine, state }: { engine: GameEngine; state: GameState }) {
  const b = state.activeBanner;
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  if (!b) return null;
  const r = BANNER_RARITIES[b.rarity];
  const width = b.options.length > 2 ? 720 : 540;

  const currentX = pos ? pos.x : Math.max(16, Math.round((window.innerWidth - width) / 2));
  const currentY = pos ? pos.y : Math.max(84, Math.round((window.innerHeight - 360) / 2));

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: currentX,
      origY: currentY,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const nextX = Math.max(8, Math.min(window.innerWidth - 180, dragRef.current.origX + dx));
    const nextY = Math.max(64, Math.min(window.innerHeight - 120, dragRef.current.origY + dy));
    setPos({ x: nextX, y: nextY });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
      dragRef.current = null;
    }
  };

  return (
    <div
      className="!fixed z-40 panel pointer-events-auto rise shadow-2xl"
      style={{
        left: `${currentX}px`,
        top: `${currentY}px`,
        width: `min(${width}px, calc(100vw - 24px))`,
        borderColor: r.borderHex,
      }}
      data-testid="modal-banner"
    >
      <div
        className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--line)] bg-white/[.03] cursor-grab active:cursor-grabbing select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        data-testid="banner-drag-handle"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <GripHorizontal size={16} className="text-[hsl(var(--muted-foreground))] shrink-0" />
          <Gift size={18} style={{ color: r.colorHex }} className="shrink-0" />
          <div className="min-w-0">
            <div className="text-[16px] font-bold tracking-[.08em] uppercase truncate" style={{ color: r.colorHex }} data-testid="text-banner-rarity">
              {r.label}
            </div>
            <div className="mono text-[10px] text-[hsl(var(--muted-foreground))]">
              {b.targetTowerId} · +{r.levelsGranted} lvl · {Math.round(r.costDiscount * 100)}% off · bal {state.economy.hash} H · drag header to move
            </div>
          </div>
        </div>
        <button
          className="text-[hsl(var(--muted-foreground))] hover:text-white p-1"
          onClick={() => engine.dismissBanner()}
          title="Dismiss"
          data-testid="button-dismiss-banner-x"
        >
          <X size={16} />
        </button>
      </div>

      <div className="p-4">
        <div className={`grid gap-3 ${b.options.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          {b.options.map((o) => {
            const afford = state.economy.hash >= o.costHash;
            return (
              <button
                key={o.id}
                onClick={() => engine.selectBannerOption(o.id)}
                data-testid={`button-banner-option-${o.id}`}
                className="text-left p-3 border bg-white/[.02] hover:bg-white/[.05] transition-colors flex flex-col gap-2 disabled:opacity-40"
                style={{ borderColor: o.accentHex, boxShadow: `inset 3px 0 0 ${o.accentHex}` }}
                disabled={!afford}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="mono text-[10px] uppercase" style={{ color: o.accentHex }}>
                    {o.kind === 'attack' ? 'Tower Specialty' : 'Stat Path'}
                  </span>
                  {o.isUltimateUnlock && (
                    <span
                      className="mono text-[10px] px-1.5 py-[1px] flex items-center gap-1"
                      style={{ background: r.colorHex, color: '#05080f' }}
                    >
                      <Crown size={10} />
                      ULTIMATE
                    </span>
                  )}
                </div>
                <div className="text-[14px] font-bold leading-tight">{o.name}</div>
                <div className="text-[12px] text-[hsl(var(--muted-foreground))] flex-1">{o.description}</div>
                <div className="flex justify-between items-end">
                  <span className="mono text-[11px] text-[var(--cyan)]">+{o.levelsGranted} LV</span>
                  <span className="mono text-[16px] font-bold" style={{ color: afford ? 'var(--amber)' : 'var(--danger)' }}>
                    {o.costHash} H
                  </span>
                </div>
              </button>
            );
          })}
          {b.options.length === 0 && (
            <div className="text-[13px] text-[hsl(var(--muted-foreground))]">
              This turret has maxed every available upgrade path.
            </div>
          )}
        </div>

        <div className="flex justify-between mt-3">
          <button
            className="btn"
            disabled={state.rerollsRemaining <= 0}
            onClick={() => engine.rerollActiveBanner()}
            data-testid="button-reroll"
          >
            <Dices size={14} />
            Reroll <span className="mono">({state.rerollsRemaining})</span>
          </button>
          <button className="btn" onClick={() => engine.dismissBanner()} data-testid="button-dismiss-banner">
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
