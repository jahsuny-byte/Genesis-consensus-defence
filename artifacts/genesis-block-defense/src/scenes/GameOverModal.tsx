import { RotateCcw, ShieldOff } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { ModalShell, fmt } from './ui';

export function GameOverModal({ engine, state }: { engine: GameEngine; state: GameState }) {
  if (state.phase !== 'game_over') return null;
  const s = state.summary;
  const rows: [string, string, string?][] = [
    ['Waves cleared', String(s.wavesCleared), 'var(--cyan)'],
    ['Enemies killed', String(s.enemiesKilled)],
    ['Blocks found', String(s.blocksFoundTotal), 'var(--emerald)'],
    ['Coin earned', fmt(s.totalCoinEarned, 3), 'var(--emerald)'],
    ['Fiat earned', `$${fmt(s.totalFiatEarned, 2)}`],
    ['Towers built', String(s.towersBuilt), 'var(--amber)'],
    ['Seed', `#${s.seed}`],
  ];
  return (
    <ModalShell testid="modal-gameover" width={440} accent="var(--danger)">
      <ShieldOff size={28} className="text-[var(--danger)]" />
      <div className="text-[26px] font-bold tracking-[.1em] mt-2">GENESIS BLOCK LOST</div>
      <div className="text-[13px] text-[hsl(var(--muted-foreground))]">The chain halted at wave {state.wave}.</div>
      <div className="mt-4 border-t border-[var(--line)]">
        {rows.map(([k, v, c]) => (
          <div key={k} className="flex justify-between py-1.5 border-b border-[var(--line)] text-[13px]"><span className="text-[hsl(var(--muted-foreground))]">{k}</span><span className="mono font-bold" style={{ color: c }}>{v}</span></div>
        ))}
      </div>
      <button className="btn btn-primary w-full mt-4 !h-10" onClick={() => engine.resetRun()} data-testid="button-new-run"><RotateCcw size={15} />New Run</button>
    </ModalShell>
  );
}
