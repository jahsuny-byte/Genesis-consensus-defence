import { RotateCcw, ShieldOff } from 'lucide-react';
import type { GameEngine, GameState } from '@/core/state';
import { CONSENSUS_CONFIG } from '@/data/consensus';
import { ModalShell, fmt } from './ui';

export function GameOverModal({ engine, state }: { engine: GameEngine; state: GameState }) {
  if (state.phase !== 'game_over') return null;
  const s = state.summary;
  const standings = [...state.consensus.pools].sort(
    (a, b) => b.totalSignatures - a.totalSignatures || b.totalConfirmations - a.totalConfirmations,
  );
  // A 51% win goes to the pool that held the majority, even if another signed more overall.
  const streak = state.consensus.majorityStreak;
  const majority = streak && streak.rounds >= CONSENSUS_CONFIG.majorityHoldWaves
    ? standings.find((p) => p.id === streak.poolId) : undefined;
  const winner = majority ?? standings[0];
  const youWon = winner?.isPlayer ?? false;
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
      <div className="serif text-[30px] font-bold tracking-[.1em] mt-2">{youWon ? 'YOU WIN' : `${winner?.name ?? 'A RIVAL'} WINS`}</div>
      <div className="text-[13px] text-[hsl(var(--muted-foreground))]">{state.endReason ?? `The chain halted at wave ${state.wave}.`}</div>
      <div className="mt-3 border-t border-[var(--line)]">
        {standings.map((p, i) => (
          <div key={p.id} className="flex justify-between py-1 border-b border-[var(--line)] text-[13px]">
            <span className="flex items-center gap-1.5"><span className="mono text-[11px] w-3">{i + 1}</span><span className="inline-block w-2.5 h-2.5" style={{ background: p.color }} /><span className={p.isPlayer ? 'font-bold' : ''}>{p.name}</span></span>
            <span className="mono font-bold">{p.totalSignatures} signed</span>
          </div>
        ))}
      </div>
      <div className="mt-4 border-t border-[var(--line)]">
        {rows.map(([k, v, c]) => (
          <div key={k} className="flex justify-between py-1.5 border-b border-[var(--line)] text-[13px]"><span className="text-[hsl(var(--muted-foreground))]">{k}</span><span className="mono font-bold" style={{ color: c }}>{v}</span></div>
        ))}
      </div>
      <button className="btn btn-primary w-full mt-4 !h-10" onClick={() => engine.resetRun()} data-testid="button-new-run"><RotateCcw size={15} />New Run</button>
    </ModalShell>
  );
}
