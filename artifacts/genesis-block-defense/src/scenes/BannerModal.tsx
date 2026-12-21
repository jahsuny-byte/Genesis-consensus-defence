import { useRef, useState } from 'react';
import { AlertTriangle, Archive, Dices, Gift, GripHorizontal, Sparkles, X } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { BANNER_RARITIES } from '@/data/banners';
import { getCardHashText } from '@/systems/bannerSystem';

export function BannerModal({ engine, state }: { engine: GameEngine; state: GameState }) {
  const b = state.activeBanner;
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  if (!b) return null;
  const r = BANNER_RARITIES[b.token.rarity];
  const tower = state.towers.find((t) => t.id === b.targetTowerId);
  const towerLabel = tower ? engine.getTowerDisplayName(tower) : b.targetTowerId;
  const width = 760;

  const currentX = pos ? pos.x : Math.max(16, Math.round((window.innerWidth - width) / 2));
  const currentY = pos ? pos.y : Math.max(84, Math.round((window.innerHeight - 400) / 2));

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
            <div className="flex items-center gap-2">
              <span
                className="serif text-[17px] font-bold tracking-[.08em] uppercase truncate"
                style={{ color: r.colorHex }}
                data-testid="text-banner-rarity"
              >
                {r.label} ({r.multiplier}×)
              </span>
              {b.isFullSlots && (
                <span className="mono text-[9px] px-1.5 py-[1px] bg-white/10 text-[var(--cyan)] uppercase">
                  3/3 Slots · Boost Only
                </span>
              )}
            </div>
            <div className="mono text-[10px] text-[hsl(var(--muted-foreground))]">
              {towerLabel} · {b.token.label ?? b.token.source} · drag header to inspect map
            </div>
          </div>
        </div>
        <button
          className="text-[hsl(var(--muted-foreground))] hover:text-white p-1"
          onClick={() => engine.dismissBanner()}
          title="Dismiss (keeps this offer)"
          data-testid="button-dismiss-banner-x"
        >
          <X size={16} />
        </button>
      </div>

      <div className="p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {b.cards.map((c) => {
            const cardRarity = BANNER_RARITIES[c.rarity];
            return (
              <button
                key={c.id}
                onClick={() => engine.selectBannerCard(c.id)}
                data-testid={`button-banner-option-${c.id}`}
                className="text-left p-3 border bg-white/[.02] hover:bg-white/[.06] transition-colors flex flex-col gap-2"
                style={{
                  borderColor: c.wastesBeyondCap ? 'var(--danger)' : cardRarity.borderHex,
                  boxShadow: `inset 3px 0 0 ${c.accentHex}`,
                }}
              >
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <span className="mono text-[9px] uppercase px-1.5 py-[1px] bg-white/5" style={{ color: c.accentHex }}>
                    {c.entryKind === 'skill' ? 'Skill' : 'Stat'} · {c.action === 'new_slot' ? `Slot ${c.slotIndex + 1}` : `Boost S${c.slotIndex + 1}`}
                  </span>
                  <span
                    className="mono text-[9px] font-bold uppercase px-1.5 py-[1px]"
                    style={{ color: '#05080f', background: cardRarity.colorHex }}
                  >
                    {cardRarity.shortLabel} +{c.boostDelta}
                  </span>
                </div>

                <div className="text-[14px] font-bold leading-tight">{c.name}</div>
                <div className="text-[11px] text-[hsl(var(--muted-foreground))] flex-1 leading-snug">
                  {c.description}
                </div>

                {c.tags && c.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {c.tags.map((tag) => (
                      <span key={tag} className="mono text-[9px] px-1 bg-white/[.05] text-[hsl(var(--muted-foreground))]">
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}

                <div className="pt-1.5 border-t border-white/10 flex flex-col gap-0.5">
                  <div className="flex justify-between items-center mono text-[11px]">
                    <span className="text-[var(--emerald)] font-semibold">{c.effectDeltaText}</span>
                    <span className="text-[hsl(var(--muted-foreground))]">
                      {c.currentTotal} → <b className="text-white">{c.resultingTotal}</b>
                    </span>
                  </div>
                  <div className="mono text-[11px] text-[var(--cyan)] font-semibold">
                    Total: {c.resultingEffectText}
                  </div>
                  {(() => {
                    const h = getCardHashText(c, tower?.slots, engine.getSpareHash());
                    return (
                      <div className={`mono text-[11px] ${h.short ? 'text-[#fca5a5]' : 'text-[var(--amber)]'}`} data-testid="text-card-hash">
                        {h.text}
                      </div>
                    );
                  })()}
                </div>

                {c.wastesBeyondCap && c.capWarningText && (
                  <div className="flex items-center gap-1.5 px-2 py-1 bg-[rgba(239,68,68,.15)] border border-[var(--danger)] text-[10px] text-[#fca5a5]">
                    <AlertTriangle size={12} className="shrink-0" />
                    <span>{c.capWarningText}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap justify-between items-center gap-2 mt-4 pt-3 border-t border-[var(--line)]">
          <div className="flex items-center gap-2">
            <button
              className="btn"
              onClick={() => engine.rerollActiveBanner()}
              disabled={state.rerollsRemaining <= 0}
              data-testid="button-reroll-banner"
              title={
                b.isFullSlots
                  ? 'Rerolls card rarities based on luck'
                  : 'Redraws 3 cards at this banner rarity'
              }
            >
              <Dices size={13} />
              {b.isFullSlots ? 'Luck Reroll' : 'Reroll'} ({state.rerollsRemaining})
            </button>
            <button
              className="btn"
              onClick={() => engine.bankBanner(b.token.id)}
              disabled={state.bankedBanners.length >= state.difficultyConfig.bankingCap}
              data-testid="button-bank-banner"
              title="Store this banner in your bank for later exchange"
            >
              <Archive size={13} />
              Bank ({state.bankedBanners.length}/{state.difficultyConfig.bankingCap})
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span className="mono text-[10px] text-[hsl(var(--muted-foreground))] hidden sm:inline">
              <Sparkles size={10} className="inline mr-1" />
              Dismiss keeps this exact offer
            </span>
            <button className="btn" onClick={() => engine.dismissBanner()} data-testid="button-dismiss-banner">
              Dismiss
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
