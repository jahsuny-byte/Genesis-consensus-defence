import { CloudFog, Shield, TrendingDown, TrendingUp } from 'lucide-react';
import type { GameState } from '@/core/state';
import { getRollingShare } from '@/systems/consensus';
import { getAqiReading } from '@/systems/market';
import { fmt } from './ui';

/** Tiny line chart of recent values. */
function Spark({ values, color, mark }: { values: number[]; color: string; mark?: number }) {
  const w = 84;
  const h = 26;
  if (values.length < 2) return <svg width={w} height={h} aria-hidden />;
  const lo = Math.min(...values, mark ?? Infinity);
  const hi = Math.max(...values, mark ?? -Infinity);
  const span = hi - lo || 1;
  const y = (v: number) => h - 2 - ((v - lo) / span) * (h - 4);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg width={w} height={h} aria-hidden className="shrink-0">
      {mark !== undefined && <line x1={0} x2={w} y1={y(mark)} y2={y(mark)} stroke="var(--line)" strokeDasharray="3 3" />}
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.6} />
    </svg>
  );
}

function Gauge({ id, icon, label, value, color, note, children }: { id: string; icon: React.ReactNode; label: string; value: string; color: string; note: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 px-3 border-l border-[var(--line)] first:border-0 min-w-0" data-testid={`gauge-${id}`}>
      <div className="leading-none min-w-[96px]">
        <div className="label !text-[9px] flex items-center gap-1"><span style={{ color }}>{icon}</span>{label}</div>
        <div className="mono text-[19px] font-bold mt-1" style={{ color }} data-testid={`text-gauge-${id}`}>{value}</div>
        <div className="mono text-[9px] text-[hsl(var(--muted-foreground))] mt-1 whitespace-nowrap">{note}</div>
      </div>
      {children}
    </div>
  );
}

/**
 * The three shared levers every player fights over: coin price, the table's AQI, and share.
 * All three are public. Fiat, energy and hash are private and live elsewhere.
 */
export function OscillatorStrip({ state }: { state: GameState }) {
  const m = state.economy.market;
  const prices = m.history.slice(-12);
  const price = state.economy.coinPrice;
  const prev = prices.length >= 2 ? prices[prices.length - 2] : price;
  const change = prev > 0 ? (price - prev) / prev : 0;

  const aqi = getAqiReading(m, state.wave);
  const ph = m.pollutionHistory ?? [];
  const aqiSeries: number[] = [];
  for (let i = 1; i <= Math.min(10, ph.length - 1); i++) {
    const end = ph.length - 1 - (Math.min(10, ph.length - 1) - i);
    const win = ph.slice(Math.max(0, end - 3), end);
    aqiSeries.push(win.reduce((a, b) => a + b, 0) / win.length);
  }

  const c = state.consensus;
  const shares = c.pools.map((p) => ({ p, share: getRollingShare(c, p.id) }));
  const me = shares.find((s) => s.p.isPlayer);
  const rival = shares.filter((s) => !s.p.isPlayer).sort((a, b) => b.share - a.share)[0];
  const myShare = me?.share ?? 0;
  const shareColor = myShare >= 0.4 ? 'var(--danger)' : myShare >= 0.2 ? 'var(--emerald)' : 'var(--amber)';

  return (
    <div className="panel pointer-events-auto flex items-center justify-around py-2 flex-[1_0_520px] min-w-0" data-testid="panel-oscillators">
      <Gauge
        id="price"
        icon={change >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
        label="Coin price"
        value={`$${fmt(price, 2)}`}
        color="var(--emerald)"
        note={<span style={{ color: change >= 0 ? 'var(--emerald)' : 'var(--danger)' }}>{change >= 0 ? '+' : ''}{(change * 100).toFixed(1)}% last round</span>}
      >
        <Spark values={prices} color="var(--emerald)" />
      </Gauge>
      <Gauge
        id="aqi"
        icon={<CloudFog size={11} />}
        label="AQI (table)"
        value={aqi.asOfRound > 0 ? fmt(aqi.value, 0) : '--'}
        color="#8b5e34"
        note={aqi.asOfRound > 0 ? `W${aqi.asOfRound} reading · 3-round avg` : 'first reading after W2'}
      >
        <Spark values={aqiSeries} color="#8b5e34" />
      </Gauge>
      <Gauge
        id="share"
        icon={<Shield size={11} />}
        label="Your share"
        value={`${(myShare * 100).toFixed(1)}%`}
        color={shareColor}
        note={rival ? `top rival: ${rival.p.name} ${(rival.share * 100).toFixed(1)}%` : ''}
      >
        <div className="w-[84px] shrink-0">
          <div className="bar relative">
            <i style={{ width: `${Math.min(100, (myShare / 0.51) * 100)}%`, background: shareColor }} />
          </div>
          <div className="bar relative mt-1 opacity-70">
            <i style={{ width: `${Math.min(100, ((rival?.share ?? 0) / 0.51) * 100)}%`, background: 'var(--danger)' }} />
          </div>
          <div className="mono text-[8px] text-[hsl(var(--muted-foreground))] mt-0.5 text-right">full = 51%</div>
        </div>
      </Gauge>
    </div>
  );
}
