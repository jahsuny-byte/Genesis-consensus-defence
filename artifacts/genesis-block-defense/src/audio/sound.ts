/**
 * Music and sound effects. Files live in public/sfx (made with code, no samples).
 * Uses Web Audio. Nothing plays until the first click or key press (browser rule).
 */
import type { GameEngine } from '@/core/state';

/** Number of variants of each sound in public/sfx (name_01.ogg ...). */
const VARIANTS: Record<string, number> = {
  arc_zap: 4, rail_shot: 4, thermal_boom: 4, burn_hiss: 4, shred_rasp: 4, relay_shot: 4,
  sign: 4, leak: 4, wave_start: 2, wave_complete: 2, game_over: 1, place_tower: 4,
  place_plant: 4, upgrade: 4, sell: 4, banner_open: 4, banner_pick: 4, brownout: 2,
  ui_click: 4, error: 4, sign_heavy: 4, boss_death: 2,
};

/** Tower type -> its firing sound. */
const FIRE_SOUND: Record<string, string> = {
  chain: 'arc_zap',
  penetration: 'rail_shot',
  splash: 'thermal_boom',
  dot: 'burn_hiss',
  armor_reduction: 'shred_rasp',
  long_range: 'relay_shot',
};

/** Shortest gap between two plays of the same sound, in seconds, so busy waves don't pile up. */
const MIN_GAP: Record<string, number> = {
  arc_zap: 0.07, rail_shot: 0.15, thermal_boom: 0.12, burn_hiss: 0.1, shred_rasp: 0.08,
  relay_shot: 0.2, sign: 0.05, sign_heavy: 0.1, boss_death: 1, leak: 0.12, ui_click: 0.03,
};
const MAX_VOICES = 24;

export interface AudioSettings {
  muted: boolean;
  sfxVolume: number; // 0..1
  musicVolume: number; // 0..1
}
const STORAGE_KEY = 'gbd-audio';
const DEFAULTS: AudioSettings = { muted: false, sfxVolume: 0.8, musicVolume: 0.5 };

function loadSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULTS };
}

class SoundSystem {
  settings: AudioSettings = loadSettings();
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private lastPlayed = new Map<string, number>();
  private lastVariant = new Map<string, number>();
  private voices = 0;
  private musicStarted = false;
  private listeners = new Set<() => void>();

  /** Called on the first user gesture. */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.musicBus.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.applyVolumes();
      for (const id of Object.keys(VARIANTS)) for (let v = 1; v <= VARIANTS[id]; v++) void this.load(`${id}_${String(v).padStart(2, '0')}`);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.startMusic();
  }

  private url(name: string): string {
    return `${import.meta.env.BASE_URL}sfx/${name}.ogg`;
  }

  private load(name: string): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    const hit = this.buffers.get(name);
    if (hit) return Promise.resolve(hit);
    let p = this.loading.get(name);
    if (!p) {
      p = fetch(this.url(name))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
        .then((data) => ctx.decodeAudioData(data))
        .then((buf) => { this.buffers.set(name, buf); return buf; })
        .catch(() => null);
      this.loading.set(name, p);
    }
    return p;
  }

  play(id: string): void {
    const ctx = this.ctx;
    if (!ctx || this.settings.muted || this.settings.sfxVolume <= 0) return;
    const count = VARIANTS[id];
    if (!count) return;
    const now = ctx.currentTime;
    const gap = MIN_GAP[id] ?? 0;
    if (now - (this.lastPlayed.get(id) ?? -1) < gap) return;
    if (this.voices >= MAX_VOICES) return;
    // Random variant, never the same one twice in a row.
    let v = 1 + Math.floor(Math.random() * count);
    if (count > 1 && v === this.lastVariant.get(id)) v = (v % count) + 1;
    const buf = this.buffers.get(`${id}_${String(v).padStart(2, '0')}`);
    if (!buf) return; // still loading: skip rather than play late
    this.lastPlayed.set(id, now);
    this.lastVariant.set(id, v);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.sfxBus);
    this.voices++;
    src.onended = () => { this.voices--; };
    src.start();
  }

  private startMusic(): void {
    if (this.musicStarted || !this.ctx) return;
    this.musicStarted = true;
    void this.load('music_ledger_01').then((buf) => {
      if (!buf || !this.ctx) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(this.musicBus);
      src.start();
    });
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.settings.muted ? 0 : 1, t, 0.03);
    this.sfxBus.gain.setTargetAtTime(this.settings.sfxVolume, t, 0.03);
    // Music sits under the effects.
    this.musicBus.gain.setTargetAtTime(this.settings.musicVolume * 0.6, t, 0.03);
  }

  update(patch: Partial<AudioSettings>): void {
    this.settings = { ...this.settings, ...patch };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings)); } catch { /* ignore */ }
    this.applyVolumes();
    for (const fn of this.listeners) fn();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** Wires game events to sounds. Returns an unsubscribe function. */
  attach(engine: GameEngine): () => void {
    const offs = [
      engine.events.on('sfx', ({ cue, towerType }) => {
        if (cue === 'fire') {
          const id = towerType ? FIRE_SOUND[towerType] : undefined;
          if (id) this.play(id);
        } else {
          this.play(cue);
        }
      }),
      engine.events.on('waveStarted', () => this.play('wave_start')),
      engine.events.on('waveCompleted', () => this.play('wave_complete')),
      engine.events.on('bannerOpened', () => this.play('banner_open')),
      engine.events.on('gameOver', () => this.play('game_over')),
    ];
    const gesture = () => this.unlock();
    const click = (e: Event) => {
      this.unlock();
      if ((e.target as HTMLElement | null)?.closest?.('button')) this.play('ui_click');
    };
    window.addEventListener('pointerdown', click, true);
    window.addEventListener('keydown', gesture, true);
    return () => {
      for (const off of offs) off();
      window.removeEventListener('pointerdown', click, true);
      window.removeEventListener('keydown', gesture, true);
    };
  }
}

export const sound = new SoundSystem();
