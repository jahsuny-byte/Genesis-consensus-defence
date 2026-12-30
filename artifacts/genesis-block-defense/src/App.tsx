import { useEffect, useRef, useState } from 'react';
import { getGameEngine, mountPhaserGame, type MountedGameHandle } from '@/scenes/gameInstance';
import { TopBar, NetworkWarning, WavePanel, PoolsPanel, DebugBar, TowerBuildBar } from '@/scenes/HudOverlay';
import { IMPLEMENTED_ATTACK_MODIFIER_IDS } from '@/data/modifiers';
import { TowerPanel } from '@/scenes/TowerPanel';
import { BannerModal } from '@/scenes/BannerModal';
import { BannerHubPanel } from '@/scenes/BannerHubPanel';
import { PowerPanel } from '@/scenes/PowerPanel';
import { BaseOverlay } from '@/scenes/BaseOverlay';
import { GameOverModal } from '@/scenes/GameOverModal';
import { DebugSaveModal } from '@/scenes/DebugSaveModal';
import { TuningPage } from '@/scenes/TuningPage';
import { sound } from '@/audio/sound';

type Tone = 'info' | 'success' | 'warn' | 'danger';
interface Toast { id: number; message: string; tone: Tone }
const TONE: Record<Tone, string> = { info: 'var(--cyan)', success: 'var(--emerald)', warn: 'var(--amber)', danger: 'var(--danger)' };

function App() {
  const engine = getGameEngine();
  const hostRef = useRef<HTMLDivElement>(null);
  const [handle, setHandle] = useState<MountedGameHandle | null>(null);
  const [, setTick] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [baseOpen, setBaseOpen] = useState(true);
  const [towerOpen, setTowerOpen] = useState(false);
  const [bannersOpen, setBannersOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [tuningOpen, setTuningOpen] = useState(false);
  const toastSeq = useRef(0);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    if (!hostRef.current) return;
    const h = mountPhaserGame(hostRef.current, engine);
    setHandle(h);
    const offSound = sound.attach(engine);
    engine.autoOpenBanners = true;
    let raf = 0;
    const offState = engine.events.on('stateChanged', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; setTick((t) => t + 1); });
    });
    const offToast = engine.events.on('toast', (p) => {
      const id = ++toastSeq.current;
      setToasts((ts) => [...ts.slice(-3), { id, message: p.message, tone: p.tone ?? 'info' }]);
      setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), 3200);
    });
    // light polling keeps live numbers (enemy counts) fresh during waves
    const iv = setInterval(() => setTick((t) => t + 1), 250);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < IMPLEMENTED_ATTACK_MODIFIER_IDS.length) {
        engine.setSelectedBuildType(IMPLEMENTED_ATTACK_MODIFIER_IDS[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      offState();
      offToast();
      offSound();
      clearInterval(iv);
      window.removeEventListener('keydown', onKeyDown);
      cancelAnimationFrame(raf);
      h.destroy();
      setHandle(null);
    };
  }, [engine]);

  const state = engine.state;
  const showTower = towerOpen || !!state.selectedTowerId;

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#1e1a16] text-[hsl(var(--foreground))]">
      <div ref={hostRef} className="fixed inset-0" data-testid="canvas-phaser" />
      <div className="scan" />
      <div className="fixed inset-0 pointer-events-none z-10">
        <TopBar engine={engine} state={state} handle={handle} baseOpen={baseOpen} towerOpen={showTower} bannersOpen={bannersOpen}
          onToggleBase={() => { setBaseOpen((v) => !v); if (!baseOpen) setBannersOpen(false); }}
          onToggleTower={() => { if (showTower) { setTowerOpen(false); engine.selectTower(null); } else setTowerOpen(true); }}
          onToggleBanners={() => { setBannersOpen((v) => !v); if (!bannersOpen) setBaseOpen(false); }}
          onOpenSave={() => setSaveOpen(true)} />
        <div className="absolute left-2 top-[76px] bottom-[112px] flex flex-col gap-2 max-sm:top-[150px] [&>*]:shrink-0">
          <NetworkWarning state={state} />
          <WavePanel engine={engine} state={state} />
          <PoolsPanel state={state} />
          {state.selectedPowerId && <PowerPanel engine={engine} state={state} onClose={() => engine.selectPowerBuilding(null)} />}
          {showTower && <TowerPanel engine={engine} state={state} onClose={() => { setTowerOpen(false); engine.selectTower(null); }} />}
        </div>
        {baseOpen && <BaseOverlay engine={engine} state={state} onClose={() => setBaseOpen(false)} />}
        {bannersOpen && <BannerHubPanel engine={engine} state={state} onClose={() => setBannersOpen(false)} />}
        <div className="absolute left-2 bottom-2 flex flex-col items-start gap-1.5">
          <TowerBuildBar engine={engine} state={state} />
          <DebugBar engine={engine} state={state} onOpenSave={() => setSaveOpen(true)} onOpenTuning={() => setTuningOpen(true)} />
        </div>
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 w-[min(420px,90vw)] max-sm:bottom-14">
          {toasts.map((t) => (
            <div key={t.id} className="panel rise w-full px-3 py-2 text-[12px] flex gap-2 items-center" style={{ borderLeft: `3px solid ${TONE[t.tone]}` }} data-testid="toast">
              <span className="mono text-[10px] uppercase" style={{ color: TONE[t.tone] }}>{t.tone}</span>{t.message}
            </div>
          ))}
        </div>
        <BannerModal engine={engine} state={state} />
        <GameOverModal engine={engine} state={state} />
        {saveOpen && <DebugSaveModal engine={engine} onClose={() => setSaveOpen(false)} />}
        {tuningOpen && <TuningPage engine={engine} onClose={() => setTuningOpen(false)} />}
      </div>
    </div>
  );
}

export default App;
