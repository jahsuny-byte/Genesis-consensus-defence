import { useEffect, useRef, useState } from 'react';
import { Music, Volume2, VolumeX } from 'lucide-react';
import { sound } from '@/audio/sound';

/** Mute button with a small panel for effect and music volume. */
export function AudioControl() {
  const [, setTick] = useState(0);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => sound.subscribe(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const s = sound.settings;
  return (
    <div className="relative flex items-center" ref={ref}>
      <button
        className={`btn btn-sm !px-1.5 ${s.muted ? 'btn-amber' : ''}`}
        onClick={() => setOpen((o) => !o)}
        title="Sound"
        data-testid="button-sound"
      >
        {s.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
      </button>
      {open && (
        <div className="panel absolute right-0 top-full mt-1 p-2.5 w-[210px] z-30 flex flex-col gap-2" data-testid="panel-sound">
          <label className="flex items-center gap-2 text-[12px]">
            <Volume2 size={13} className="shrink-0" />
            <span className="w-[52px] shrink-0">Effects</span>
            <input type="range" min={0} max={1} step={0.05} value={s.sfxVolume} className="flex-1 min-w-0 accent-[var(--amber)]"
              onChange={(e) => sound.update({ sfxVolume: Number(e.target.value) })} data-testid="slider-sfx" />
          </label>
          <label className="flex items-center gap-2 text-[12px]">
            <Music size={13} className="shrink-0" />
            <span className="w-[52px] shrink-0">Music</span>
            <input type="range" min={0} max={1} step={0.05} value={s.musicVolume} className="flex-1 min-w-0 accent-[var(--amber)]"
              onChange={(e) => sound.update({ musicVolume: Number(e.target.value) })} data-testid="slider-music" />
          </label>
          <button className={`btn btn-sm ${s.muted ? 'btn-amber' : ''}`} onClick={() => sound.update({ muted: !s.muted })} data-testid="button-mute">
            {s.muted ? <><VolumeX size={13} />UNMUTE</> : <><VolumeX size={13} />MUTE ALL</>}
          </button>
        </div>
      )}
    </div>
  );
}
