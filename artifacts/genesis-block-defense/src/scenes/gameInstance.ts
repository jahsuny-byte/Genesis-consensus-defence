import Phaser from 'phaser';
import { GameEngine } from '@/core/state';
import { BootScene } from './BootScene';
import { MapScene } from './MapScene';

let singletonEngine: GameEngine | null = null;

export function getGameEngine(): GameEngine {
  if (!singletonEngine) {
    singletonEngine = new GameEngine(1337);
  }
  return singletonEngine;
}

export interface MountedGameHandle {
  game: Phaser.Game;
  zoomIn: () => void;
  zoomOut: () => void;
  resetCamera: () => void;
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
    backgroundColor: '#070b14',
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [BootScene, MapScene],
  });

  game.registry.set('engine', engine);

  const getMapScene = (): MapScene | null => {
    const s = game.scene.getScene('MapScene');
    return s && s.scene.isActive() ? (s as MapScene) : null;
  };

  return {
    game,
    zoomIn: () => getMapScene()?.zoomBy(0.2),
    zoomOut: () => getMapScene()?.zoomBy(-0.2),
    resetCamera: () => getMapScene()?.resetCamera(),
    destroy: () => {
      game.destroy(true);
    },
  };
}
