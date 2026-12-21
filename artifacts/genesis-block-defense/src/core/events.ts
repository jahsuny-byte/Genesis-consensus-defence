import type { Point2D } from './hex';

export type VisualEffect =
  | {
      kind: 'shot';
      from: Point2D;
      to: Point2D;
      color: number;
      ttl: number;
      maxTtl: number;
    }
  | {
      kind: 'chain';
      points: Point2D[];
      color: number;
      ttl: number;
      maxTtl: number;
      forked?: boolean;
    }
  | {
      kind: 'penetration';
      from: Point2D;
      to: Point2D;
      color: number;
      ttl: number;
      maxTtl: number;
      slowed?: boolean;
    }
  | {
      kind: 'splash';
      center: Point2D;
      radiusPx: number;
      color: number;
      ttl: number;
      maxTtl: number;
    }
  | {
      kind: 'aura';
      center: Point2D;
      radiusPx: number;
      color: number;
      ttl: number;
      maxTtl: number;
      freeze?: boolean;
    }
  | {
      kind: 'floatingText';
      pos: Point2D;
      text: string;
      color: string;
      ttl: number;
      maxTtl: number;
    }
  | {
      kind: 'blink';
      from: Point2D;
      to: Point2D;
      color: number;
      ttl: number;
      maxTtl: number;
    };

export type SfxCue =
  | 'fire'
  | 'sign'
  | 'sign_heavy'
  | 'boss_death'
  | 'leak'
  | 'place_tower'
  | 'place_plant'
  | 'upgrade'
  | 'sell'
  | 'banner_pick'
  | 'brownout'
  | 'error';

export interface GameEventMap {
  stateChanged: void;
  vfx: VisualEffect;
  waveStarted: { wave: number; tileId: string };
  waveCompleted: { wave: number; blocksFound: number; blocksPool: number };
  bannerOpened: { rarity: string };
  gameOver: { wave: number };
  toast: { message: string; tone?: 'info' | 'success' | 'warn' | 'danger' };
  focusTile: { q: number; r: number };
  /** Glide the camera to a tower, leaving room below it for the banner popup. */
  focusTower: { q: number; r: number };
  /** Sound cue for the audio layer. `towerType` is set for 'fire'. */
  sfx: { cue: SfxCue; towerType?: string };
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof GameEventMap, Set<Listener<unknown>>>();

  on<K extends keyof GameEventMap>(event: K, fn: Listener<GameEventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as Listener<unknown>);
    return () => {
      set?.delete(fn as Listener<unknown>);
    };
  }

  emit<K extends keyof GameEventMap>(
    event: K,
    ...args: GameEventMap[K] extends void ? [] : [GameEventMap[K]]
  ): void {
    const set = this.listeners.get(event);
    if (!set) return;
    const payload = args[0];
    for (const fn of set) {
      fn(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
