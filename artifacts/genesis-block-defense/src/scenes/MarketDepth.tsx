import { useState } from 'react';
import type { GameEngine, GameState } from '@/core/state';
import { ENEMY_DEFINITIONS } from '@/data/enemies';
import { getCyclePhase, getMarketDepth, quoteSale } from '@/systems/market';
import { getCirculatingCoin, getHeightAtWave, getMaxCirculatingCoin, getNextHalvingWave, getPlayerIssuance, getWaveIssuance } from '@/systems/chain';
import { planSend } from '@/systems/sends';
import { fmt } from './ui';

const fmtBig = (n: number) => (n >= 1e6 ? `${fmt(n / 1e6, 1)}M` : n >= 1e3 ? `${fmt(n / 1e3, 1)}k` : fmt(n, 0));

function describeSend(types: string[]): string {
  if (types.length === 0) return 'nothing';
  const counts = new Map<string, number>();
  for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .map(([t, n]) => `${n} ${ENEMY_DEFINITIONS[t as keyof typeof ENEMY_DEFINITIONS]?.name ?? t}`)
    .join(', ');
}

/** Green (weakest sends) to red (toughest). */
function severityColor(s: number): string {
  const h = 140 - 140 * Math.max(0, Math.min(1, s));
  return `hsl(${h} 80% 50%)`;
}

const PHASE_COLOR: Record<string, string> = {
  Accumulation: 'var(--cyan)',
  Bull: 'var(--emerald)',
  Peak: 'var(--amber)',
  Bear: 'var(--danger)',
};

export function MarketDepth({ engine, state }: { engine: GameEngine; state: GameState }) {
  const e = state.economy;
  const m = e.market;
  const [pct, setPct] = useState(25);
  const amount = (e.coin * pct) / 100;
  const pv = engine.previewSale(amount);
  const q = quoteSale(m, e.coinPrice, amount);
  const depth = getMarketDepth(m);
  const phase = getCyclePhase(engine.getSendWave());
  const sw = engine.getSendWave();
  const height = getHeightAtWave(sw);
  const circ = getCirculatingCoin(height);
  const maxCirc = getMaxCirculatingCoin();
  const issuance = getPlayerIssuance(sw);
  const toMarket = Math.max(0, getWaveIssuance(sw) - issuance);
  const halvingIn = getNextHalvingWave(sw) - 1 - sw;

  // Depth curve: price after selling x coin, coloured by how tough the sends get.
  const W = 300;
  const H = 110;
  const maxX = Math.max(1, e.coin, depth * 0.35);
  const steps = 24;
  const pts = Array.from({ length: steps + 1 }, (_, i) => {
    const x = (maxX * i) / steps;
    const qx = quoteSale(m, e.coinPrice, x);
    const sev = planSend(engine.getSendWave(), x, qx.drop, e.sendVolatility ?? 0).severity;
    return { x, after: qx.priceAfter, sev };
  });
  const px = (x: number) => (x / maxX) * W;
  const py = (p: number) => H - (p / Math.max(0.01, e.coinPrice)) * (H - 8);
  const hist = m.history.slice(-16);
  const hMax = Math.max(...hist, e.coinPrice, 1);
  const hMin = Math.min(...hist, e.coinPrice);

  return (
    <div className="mt-2" data-testid="panel-market-depth">
      <div className="flex justify-between mono text-[10px]">
        <span style={{ color: PHASE_COLOR[phase] }} data-testid="text-cycle-phase">{phase}</span>
        <span>adoption {fmt(m.adoption * 100, 0)}%</span>
        <span className={m.fud > 0.5 ? 'text-[var(--danger)]' : ''}>FUD {fmt(m.fud * 100, 0)}%</span>
      </div>
      <div className="flex justify-between mono text-[10px] mt-0.5" data-testid="text-liquidity">
        <span className="whitespace-nowrap">liquidity {fmt(depth, 1)} C / ${fmtBig(m.fiatReserve ?? 0)}</span>
        <span className="whitespace-nowrap">supply {fmt(circ, 0)}/{fmt(maxCirc, 0)} C</span>
      </div>
      <div className="flex justify-between mono text-[10px] text-[hsl(var(--muted-foreground))] mt-0.5" data-testid="text-chain-supply">
        <span className="whitespace-nowrap">block {Math.round(height).toLocaleString()}</span>
        <span className="whitespace-nowrap" title="New coin per wave: to the players' pools / to the market from outside miners">+{fmt(issuance, 1)} pools +{fmt(toMarket, 1)} mkt</span>
        <span className="whitespace-nowrap">{halvingIn <= 0 ? 'halving now' : `halving ${halvingIn}w`}</span>
      </div>

      {hist.length > 1 && (
        <svg viewBox={`0 0 ${W} 28`} className="w-full h-7 mt-1" aria-label="Price history">
          <polyline
            fill="none"
            stroke="var(--emerald)"
            strokeWidth="1.5"
            points={hist
              .map((p, i) => `${(i / (hist.length - 1)) * W},${26 - ((p - hMin) / Math.max(0.01, hMax - hMin)) * 22}`)
              .join(' ')}
          />
        </svg>
      )}

      <div className="label !text-[9px] mt-1">Market depth: price after selling</div>
      <svg viewBox={`0 0 ${W} ${H + 12}`} className="w-full" aria-label="Market depth">
        {pts.slice(1).map((p, i) => {
          const a = pts[i];
          return (
            <polygon
              key={i}
              points={`${px(a.x)},${H} ${px(a.x)},${py(a.after)} ${px(p.x)},${py(p.after)} ${px(p.x)},${H}`}
              fill={severityColor(p.sev)}
              fillOpacity={0.35}
              stroke="none"
            />
          );
        })}
        <polyline fill="none" stroke="var(--text, #e5e7eb)" strokeWidth="1.2" points={pts.map((p) => `${px(p.x)},${py(p.after)}`).join(' ')} />
        {e.coin > 0 && (
          <line x1={px(e.coin)} x2={px(e.coin)} y1={0} y2={H} stroke="var(--amber)" strokeDasharray="3 3" strokeWidth="1" />
        )}
        <line x1={px(amount)} x2={px(amount)} y1={0} y2={H} stroke="#fff" strokeWidth="1.5" />
        <text x={2} y={H + 10} fontSize="8" fill="currentColor" opacity="0.7">0</text>
        <text x={W - 2} y={H + 10} fontSize="8" fill="currentColor" opacity="0.7" textAnchor="end">{fmt(maxX, 1)} coin</text>
        <text x={W - 2} y={9} fontSize="8" fill="currentColor" opacity="0.8" textAnchor="end">now ${fmt(e.coinPrice, 2)}</text>
      </svg>
      <div className="mono text-[9px] text-[hsl(var(--muted-foreground))]">
        colour = sends (green weakest, red toughest) · dashed = your coin
      </div>

      <div className="flex items-center gap-2 mt-1">
        <input type="range" className="range flex-1" min={0} max={100} value={pct} onChange={(ev) => setPct(Number(ev.target.value))} data-testid="input-sell-pct" />
        <span className="mono text-[11px] w-10 text-right">{pct}%</span>
      </div>
      <div className="mono text-[10px] grid gap-0.5">
        <div>sell {fmt(amount, 2)} C → ${fmt(q.fiat, 2)} (avg ${fmt(q.avgPrice, 2)})</div>
        <div>price ${fmt(e.coinPrice, 2)} → ${fmt(q.priceAfter, 2)} (-{fmt(q.drop * 100, 1)}%)</div>
        {engine.match && <div>sends to all rivals: <span style={{ color: severityColor(pv.plan.severity) }}>{describeSend(pv.plan.types)}</span></div>}
        <div className="text-[hsl(var(--muted-foreground))]">your volatility this round {fmt((e.sendVolatility ?? 0) * 100, 1)}%</div>
      </div>
      <button className="btn btn-sm w-full mt-1" disabled={amount <= 0.0001} onClick={() => engine.sellCoinAmount(amount)} data-testid="button-sell-amount">
        Sell {fmt(amount, 2)} coin
      </button>
    </div>
  );
}
