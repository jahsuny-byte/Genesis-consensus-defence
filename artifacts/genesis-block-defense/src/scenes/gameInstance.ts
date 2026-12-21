import Phaser from 'phaser';
import { GameEngine } from '@/core/state';
import { BootScene } from './BootScene';
import { MapScene } from './MapScene';
import { Match } from '@/systems/match';

let singletonEngine: GameEngine | null = null;
let singletonMatch: Match | null = null;

export function getGameEngine(): GameEngine {
  if (!singletonEngine) {
    singletonEngine = new GameEngine(1337);
    singletonMatch = new Match(singletonEngine);
    // Dev-only handle for visual checks from the browser console
    if (import.meta.env.DEV) (window as unknown as { __engine?: GameEngine }).__engine = singletonEngine;
  }
  return singletonEngine;
}

/** The six-pool match wrapping the player's engine. */
export function getMatch(): Match {
  getGameEngine();
  return singletonMatch!;
}

export interface MountedGameHandle {
  game: Phaser.Game;
  zoomIn: () => void;
  zoomOut: () => void;
  resetCamera: () => void;
  showWholeMap: () => void;
  destroy: () => void;
}

export function mountPhaserGame(
  parent: HTMLElement,
  engine: GameEngine,
): MountedGameHandle {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: parent.clientWidth || window.innerWidth,
    height: parent.clientHeight || window.innerHeight,
    backgroundColor: '#c9b183',
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [BootScene, MapScene],
  });

  game.registry.set('engine', engine);
  game.registry.set('match', getMatch());

  const getMapScene = (): MapScene | null => {
    const s = game.scene.getScene('MapScene');
    return s && s.scene.isActive() ? (s as MapScene) : null;
  };

  return {
    game,
    zoomIn: () => getMapScene()?.zoomBy(0.2),
    zoomOut: () => getMapScene()?.zoomBy(-0.2),
    resetCamera: () => getMapScene()?.resetCamera(),
    showWholeMap: () => getMapScene()?.showWholeMap(),
    destroy: () => {
      game.destroy(true);
    },
  };
}
