import { goalTile, leakCells } from '@/systems/board';
import { powerBuildCost, powerBuildingName, type PowerBuilding } from '@/systems/power';
import { POWER_SOURCES } from '@/data/economy';
import { getRollingShare } from '@/systems/consensus';
import Phaser from 'phaser';
import {
  HEX_SIZE,
  hexCorners,
  hexDistance,
  hexEquals,
  hexKey,
  hexNeighbors,
  hexToPixel,
  pixelToHex,
  type HexCoord,
} from '@/core/hex';
import type { VisualEffect } from '@/core/events';
import type { GameEngine } from '@/core/state';
import { ENEMY_DEFINITIONS } from '@/data/enemies';
import { ATTACK_MODIFIERS } from '@/data/modifiers';
import { BASE_TOWER_CONFIG } from '@/data/towers';
import { computeTowerStats, getPrimaryModifierKey } from '@/systems/targeting';
import { getEffectiveSlow } from '@/systems/combat';
import type { Match } from '@/systems/match';
import { rotateToWedge } from '@/core/wedge';
import { TRI_SIDE } from '@/core/tri';
import { getTileCellsOf, type TileData } from '@/systems/tileGen';
import { CONSENSUS_CONFIG } from '@/data/consensus';

const hexColor = (c: string): number => parseInt(c.replace('#', ''), 16);

export class MapScene extends Phaser.Scene {
  private engine!: GameEngine;
  private match: Match | null = null;
  /** One static layer per bot board, redrawn only when that board's tiles change. */
  private botStaticContainer!: Phaser.GameObjects.Container;
  private botStaticLayers: Phaser.GameObjects.Graphics[] = [];
  private botStaticKeys: string[] = [];
  private botDynamicGraphics!: Phaser.GameObjects.Graphics;
  private poolLabels!: Phaser.GameObjects.Container;
  private lastBotVersion = -1;
  private tileGraphics!: Phaser.GameObjects.Graphics;
  private dynamicGraphics!: Phaser.GameObjects.Graphics;
  private vfxGraphics!: Phaser.GameObjects.Graphics;
  private labelContainer!: Phaser.GameObjects.Container;
  private hoverCostLabel!: Phaser.GameObjects.Text;
  private vfxList: VisualEffect[] = [];

  private hoveredHex: HexCoord | null = null;
  private isDragging = false;
  private dragMoved = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private camStartX = 0;
  private camStartY = 0;
  private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd?: {
    W: Phaser.Input.Keyboard.Key;
    A: Phaser.Input.Keyboard.Key;
    S: Phaser.Input.Keyboard.Key;
    D: Phaser.Input.Keyboard.Key;
  };

  private unsubscribers: (() => void)[] = [];
  private staticDirty = true;

  constructor() {
    super({ key: 'MapScene' });
  }

  create(): void {
    this.engine = this.registry.get('engine') as GameEngine;
    this.cameras.main.setBackgroundColor('#070b14');

    this.match = (this.registry.get('match') as Match | undefined) ?? null;
    // Bot boards draw underneath the player's board.
    this.botStaticContainer = this.add.container(0, 0);
    this.botDynamicGraphics = this.add.graphics();
    this.poolLabels = this.add.container(0, 0).setDepth(15);
    this.tileGraphics = this.add.graphics();
    this.dynamicGraphics = this.add.graphics();
    this.vfxGraphics = this.add.graphics();
    this.labelContainer = this.add.container(0, 0);
    this.hoverCostLabel = this.add
      .text(0, 0, '', {
        fontFamily: 'monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#4ade80',
        backgroundColor: '#090e18e6',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setDepth(20)
      .setVisible(false);

    // Center camera nicely between base (0,0) and the first two tiles
    const initialFocus = hexToPixel({ q: TRI_SIDE + 1, r: TRI_SIDE }, HEX_SIZE);
    this.cameras.main.centerOn(initialFocus.x, initialFocus.y);
    this.cameras.main.setZoom(0.8);

    this.setupInput();
    this.bindEngineEvents();
    this.rebuildStaticLayer();
  }

  private setupInput(): void {
    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      this.wasd = {
        W: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W),
        A: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
        S: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S),
        D: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      };
    }

    this.input.on('gameout', () => {
      this.hoveredHex = null;
    });

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.isDragging = true;
      this.dragMoved = false;
      this.dragStartX = pointer.x;
      this.dragStartY = pointer.y;
      this.camStartX = this.cameras.main.scrollX;
      this.camStartY = this.cameras.main.scrollY;
    });

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.hoveredHex = pixelToHex({ x: worldPt.x, y: worldPt.y }, HEX_SIZE);

      if (this.isDragging && pointer.isDown) {
        const dx = pointer.x - this.dragStartX;
        const dy = pointer.y - this.dragStartY;
        if (Math.hypot(dx, dy) > 6) {
          this.dragMoved = true;
          this.cameras.main.scrollX = this.camStartX - dx / this.cameras.main.zoom;
          this.cameras.main.scrollY = this.camStartY - dy / this.cameras.main.zoom;
        }
      }
    });

    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      const wasDrag = this.dragMoved;
      this.isDragging = false;
      this.dragMoved = false;
      if (wasDrag || pointer.rightButtonReleased()) return;

      const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const clickedHex = pixelToHex({ x: worldPt.x, y: worldPt.y }, HEX_SIZE);
      this.handleHexClick(clickedHex);
    });

    this.input.on(
      'wheel',
      (
        _pointer: Phaser.Input.Pointer,
        _gameObjects: Phaser.GameObjects.GameObject[],
        _deltaX: number,
        deltaY: number,
      ) => {
        const zoomStep = deltaY > 0 ? -0.1 : 0.1;
        const nextZoom = Phaser.Math.Clamp(this.cameras.main.zoom + zoomStep, 0.12, 2.1);
        this.cameras.main.setZoom(nextZoom);
      },
    );
  }

  private bindEngineEvents(): void {
    this.unsubscribers.push(
      this.engine.events.on('stateChanged', () => {
        this.staticDirty = true;
      }),
      this.engine.events.on('vfx', (fx) => {
        this.vfxList.push({ ...fx });
      }),
      this.engine.events.on('focusTile', ({ q, r }) => {
        const pt = hexToPixel({ q, r }, HEX_SIZE);
        this.cameras.main.pan(pt.x, pt.y, 450, 'Sine.easeInOut');
      }),
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const unsub of this.unsubscribers) unsub();
      this.unsubscribers = [];
    });
  }

  public zoomBy(delta: number): void {
    const next = Phaser.Math.Clamp(this.cameras.main.zoom + delta, 0.12, 2.1);
    this.cameras.main.setZoom(next);
  }

  public resetCamera(): void {
    const focus = hexToPixel({ q: TRI_SIDE + 1, r: TRI_SIDE }, HEX_SIZE);
    this.cameras.main.pan(focus.x, focus.y, 350, 'Sine.easeInOut');
    this.cameras.main.setZoom(0.8);
  }

  /** Centers on the mempool and zooms out to show all six boards. */
  public showWholeMap(): void {
    let maxR = 400;
    const boards = [this.engine, ...(this.match?.bots.map((b) => b.engine) ?? [])];
    for (const e of boards) {
      for (const t of e.state.tiles) {
        const p = hexToPixel(t.center, HEX_SIZE);
        maxR = Math.max(maxR, Math.hypot(p.x, p.y) + TRI_SIDE * HEX_SIZE * 1.5);
      }
    }
    const cam = this.cameras.main;
    const zoom = Phaser.Math.Clamp(Math.min(cam.width, cam.height) / (maxR * 2.1), 0.12, 2.1);
    cam.pan(0, 0, 350, 'Sine.easeInOut');
    cam.zoomTo(zoom, 350);
  }

  private drawPowerBuilding(
    g: Phaser.GameObjects.Graphics,
    b: PowerBuilding,
    xf: (p: { x: number; y: number }) => { x: number; y: number },
    label: boolean,
  ): void {
    const pt = xf(hexToPixel({ q: b.q, r: b.r }, HEX_SIZE));
    const plant = b.kind === 'plant';
    this.drawHexPoly(g, pt.x, pt.y, HEX_SIZE - 1.5, plant ? 0x78350f : 0x064e3b, 0.95, plant ? 0xf59e0b : 0x34d399, 0.95, 2);
    if (!label) return;
    const text = plant ? (POWER_SOURCES[b.plant ?? 'solar'].name[0] ?? 'P') : `B${b.batteryLevel ?? 1}`;
    this.labelContainer.add(
      this.add
        .text(pt.x, pt.y, text, { fontFamily: 'monospace', fontSize: '11px', fontStyle: 'bold', color: plant ? '#fde68a' : '#a7f3d0' })
        .setOrigin(0.5),
    );
  }

  private handleHexClick(hex: HexCoord): void {
    const { state } = this.engine;

    // 1. Did user click an existing tower?
    const existingTower = state.towers.find((t) => t.q === hex.q && t.r === hex.r);
    if (existingTower) {
      this.engine.selectTower(existingTower.id);
      return;
    }

    // 2. Did user click one of the 3 frontier "?" tiles?
    if (state.phase === 'between_waves') {
      for (const candidate of state.frontier) {
        if (getTileCellsOf(candidate.previewTile).some((c) => hexEquals(c, hex))) {
          this.engine.revealFrontierTile(candidate.id);
          return;
        }
      }
    }

    // 3. A plant or battery is waiting: place it, or cancel on an invalid cell.
    if (state.powerPlacement) {
      if (this.engine.canPlacePowerAt(hex)) this.engine.placePowerBuilding(hex);
      else this.engine.setPowerPlacement(null);
      return;
    }

    // 4. Otherwise, try placing a tower on a buildable cell
    if (this.engine.canPlaceTowerAt(hex)) {
      this.engine.placeTower(hex);
      return;
    }

    // Deselect tower if clicking empty space
    if (state.selectedTowerId) {
      this.engine.selectTower(null);
    }
  }

  private drawTileRegions(g: Phaser.GameObjects.Graphics, tiles: TileData[]): void {
    const owner = new Map<string, string>();
    for (const t of tiles) if (!t.isBase) for (const c of getTileCellsOf(t)) owner.set(hexKey(c), t.id);
    g.lineStyle(2, 0xfbbf24, 0.6);
    for (const t of tiles) {
      if (t.isBase) continue;
      for (const c of getTileCellsOf(t)) {
        const pt = hexToPixel(c, HEX_SIZE);
        const corners = hexCorners(pt.x, pt.y, HEX_SIZE);
        for (const n of hexNeighbors(c)) {
          if (owner.get(hexKey(n)) === t.id) continue;
          // The shared edge: the two corners nearest the neighbour's centre.
          const np = hexToPixel(n, HEX_SIZE);
          const [a, b] = [...corners].sort((p, q) => Math.hypot(p.x - np.x, p.y - np.y) - Math.hypot(q.x - np.x, q.y - np.y));
          g.lineBetween(a.x, a.y, b.x, b.y);
        }
      }
    }
  }

  private rebuildStaticLayer(): void {
    this.staticDirty = false;
    this.tileGraphics.clear();
    this.labelContainer.removeAll(true);

    const { state } = this.engine;

    // 1. Draw revealed tiles
    const leakSet = new Set(leakCells(state.tiles, goalTile(state.tiles, state.activeWaveTileId), this.engine.foreignKeys).map(hexKey));
    // A tile is powered once it has a plant or battery of its own (power reaches its own tile only).
    const poweredTiles = new Set((state.economy.powerBuildings ?? []).map((b) => b.tileId));
    for (const tile of state.tiles) {
      const cells = getTileCellsOf(tile);
      const rockSet = new Set(tile.obstacleKeys ?? []);

      for (const cell of cells) {
        const pt = hexToPixel(cell, HEX_SIZE);
        const key = hexKey(cell);
        // Routes aren't shown; only the newest tile's leak edge is marked.
        const isEntrance = leakSet.has(hexKey(cell));

        let fillColor = 0x111a2e;
        let fillAlpha = 0.94;
        let strokeColor = 0x1e2e4a;
        let strokeAlpha = 0.85;

        if (tile.isBase) {
          const dist = hexDistance(cell, tile.center);
          fillColor = dist === 0 ? 0x0e7490 : dist <= 2 ? 0x0f2942 : 0x0c1b33;
          strokeColor = dist <= 1 ? 0x22d3ee : 0x1e3a5f;
        } else if (isEntrance) {
          fillColor = 0x7f1d1d;
          strokeColor = 0xf87171;
        } else if (rockSet.has(key)) {
          fillColor = 0x2a2f3a;
          strokeColor = 0x52525b;
          strokeAlpha = 0.9;
        } else if (!poweredTiles.has(tile.id)) {
          // Unpowered: no plant or battery on this tile.
          fillColor = 0x2a1a10;
          strokeColor = 0x5c3a1e;
        }

        this.drawHexPoly(this.tileGraphics, pt.x, pt.y, HEX_SIZE - 0.8, fillColor, fillAlpha, strokeColor, strokeAlpha, 1);
      }

      // Base centerpiece label
      if (tile.isBase) {
        const centerPt = hexToPixel(tile.center, HEX_SIZE);
        const title = this.add
          .text(centerPt.x, centerPt.y - 12, 'MEMPOOL', {
            fontFamily: 'monospace',
            fontSize: '12px',
            fontStyle: 'bold',
            color: '#67e8f9',
            align: 'center',
          })
          .setOrigin(0.5);
        const hpLabel = this.add
          .text(centerPt.x, centerPt.y + 18, `SHARE ${(getRollingShare(state.consensus, 0) * 100).toFixed(1)}%`, {
            fontFamily: 'monospace',
            fontSize: '11px',
            color: '#a5f3fc',
            align: 'center',
          })
          .setOrigin(0.5);
        this.labelContainer.add([title, hpLabel]);
      }
    }

    // 1b. Plants and batteries
    for (const b of state.economy.powerBuildings ?? []) this.drawPowerBuilding(this.tileGraphics, b, (p) => p, true);

    // 1c. Power regions: a plant's or battery's energy reaches its own tile only, so each
    // tile is outlined along the cell edges where it meets another tile, the mempool or
    // open space.
    this.drawTileRegions(this.tileGraphics, state.tiles);

    // 2. Draw 3 frontier candidates outward of the furthest tile
    const intelUnlocked = state.economy.frontierIntelUnlocked;
    const isSelectable = state.phase === 'between_waves';

    for (const candidate of state.frontier) {
      const cells = getTileCellsOf(candidate.previewTile);
      for (const cell of cells) {
        const pt = hexToPixel(cell, HEX_SIZE);
        const fillColor = intelUnlocked ? 0x172554 : 0x161b26;
        const strokeColor = isSelectable
          ? intelUnlocked
            ? 0x38bdf8
            : 0xf59e0b
          : 0x334155;
        this.drawHexPoly(
          this.tileGraphics,
          pt.x,
          pt.y,
          HEX_SIZE - 0.8,
          fillColor,
          isSelectable ? 0.78 : 0.35,
          strokeColor,
          isSelectable ? 0.45 : 0.2,
          1,
        );
      }
      // Rocks are visible before the tile is revealed, so players can plan the maze.
      for (const k of candidate.previewTile.obstacleKeys ?? []) {
        const [q, r] = k.split(',').map(Number);
        const pt = hexToPixel({ q, r }, HEX_SIZE);
        this.drawHexPoly(this.tileGraphics, pt.x, pt.y, HEX_SIZE - 0.8, 0x2a2f3a, isSelectable ? 0.9 : 0.5, 0x52525b, 0.7, 1);
      }

      const centerPt = hexToPixel(candidate.center, HEX_SIZE);
      if (intelUnlocked) {
        const preview = candidate.previewTile;
        const lines = [
          `REVEAL SECTOR`,
          `Entrances: ${preview.entrances.length}`,
          `Reward: ${preview.rewardMultiplier}x`,
          preview.modifier ? preview.modifier.label : '',
        ].filter(Boolean);

        const intelText = this.add
          .text(centerPt.x, centerPt.y, lines.join('\n'), {
            fontFamily: 'monospace',
            fontSize: '11px',
            fontStyle: 'bold',
            color: '#7dd3fc',
            align: 'center',
            backgroundColor: '#0b1120cc',
            padding: { x: 6, y: 4 },
          })
          .setOrigin(0.5);
        this.labelContainer.add(intelText);
      } else {
        const qMark = this.add
          .text(centerPt.x, centerPt.y - 6, '?', {
            fontFamily: 'monospace',
            fontSize: '34px',
            fontStyle: 'bold',
            color: isSelectable ? '#fbbf24' : '#475569',
          })
          .setOrigin(0.5);
        const sub = this.add
          .text(centerPt.x, centerPt.y + 22, isSelectable ? 'CLICK TO REVEAL' : 'LOCKED', {
            fontFamily: 'monospace',
            fontSize: '10px',
            color: isSelectable ? '#fde68a' : '#64748b',
          })
          .setOrigin(0.5);
        this.labelContainer.add([qMark, sub]);
      }
    }
  }

  update(_time: number, delta: number): void {
    const dt = delta / 1000;

    // Keyboard panning
    const panSpeed = 420 / this.cameras.main.zoom;
    if (this.cursors?.left.isDown || this.wasd?.A.isDown) {
      this.cameras.main.scrollX -= panSpeed * dt;
    }
    if (this.cursors?.right.isDown || this.wasd?.D.isDown) {
      this.cameras.main.scrollX += panSpeed * dt;
    }
    if (this.cursors?.up.isDown || this.wasd?.W.isDown) {
      this.cameras.main.scrollY -= panSpeed * dt;
    }
    if (this.cursors?.down.isDown || this.wasd?.S.isDown) {
      this.cameras.main.scrollY += panSpeed * dt;
    }

    // Advance core game engine
    this.engine.step(dt);

    if (this.staticDirty) {
      this.rebuildStaticLayer();
    }

    if (this.match) this.rebuildBotStaticLayer();
    this.drawBotDynamicLayer();
    this.drawDynamicLayer();
    this.drawVfxLayer(dt);
  }

  /** Bot boards: tiles and paths, rotated into each pool's wedge. Only changed boards redraw. */
  private rebuildBotStaticLayer(): void {
    if (!this.match) return;
    const matchChanged = this.match.boardVersion !== this.lastBotVersion;
    this.lastBotVersion = this.match.boardVersion;
    const consensus = this.engine.state.consensus;

    this.match.bots.forEach((bot, i) => {
      const tiles = bot.engine.state.tiles;
      let cells = 0;
      for (const t of tiles) cells += t.pathCellKeys.length;
      const key = `${bot.engine.state.seed}:${tiles.length}:${cells}:${bot.engine.state.routeVersion ?? 0}`; // routeVersion bumps on every build
      if (!matchChanged && this.botStaticKeys[i] === key) return;
      this.botStaticKeys[i] = key;
      let g = this.botStaticLayers[i];
      if (!g) {
        g = this.add.graphics();
        this.botStaticLayers[i] = g;
        this.botStaticContainer.add(g);
      }
      g.clear();
      const pool = consensus.pools[bot.poolId];
      const color = hexColor(pool?.color ?? '#888888');
      for (const tile of tiles) {
        if (tile.isBase) continue;
        const rockSet = new Set(tile.obstacleKeys ?? []);
        for (const cell of getTileCellsOf(tile)) {
          const pt = rotateToWedge(hexToPixel(cell, HEX_SIZE), bot.poolId);
          const k = hexKey(cell);
          if (rockSet.has(k)) {
            this.drawHexPoly(g, pt.x, pt.y, HEX_SIZE - 0.8, 0x2a2f3a, 0.9, 0x52525b, 0.6, 1);
            continue;
          }
          this.drawHexPoly(g, pt.x, pt.y, HEX_SIZE - 0.8, 0x0d1320, 0.9, color, 0.18, 1);
        }
      }
      for (const b of bot.engine.state.economy.powerBuildings ?? []) {
        this.drawPowerBuilding(g, b, (p) => rotateToWedge(p, bot.poolId), false);
      }
    });
    for (let i = this.match.bots.length; i < this.botStaticLayers.length; i++) this.botStaticLayers[i].clear();

    if (!matchChanged) return;
    this.poolLabels.removeAll(true);
    // Pool name labels just outside the mempool, one per wedge.
    const labelAnchor = hexToPixel({ q: TRI_SIDE + 1, r: TRI_SIDE }, HEX_SIZE);
    for (let id = 0; id < CONSENSUS_CONFIG.poolCount; id++) {
      const pool = consensus.pools[id];
      if (!pool) continue;
      const pt = rotateToWedge({ x: labelAnchor.x * 0.62, y: labelAnchor.y * 0.62 }, id);
      const text = this.add
        .text(pt.x, pt.y, pool.name.toUpperCase(), {
          fontFamily: 'monospace',
          fontSize: '13px',
          fontStyle: 'bold',
          color: pool.color,
          backgroundColor: '#070b14cc',
          padding: { x: 4, y: 2 },
        })
        .setOrigin(0.5);
      this.poolLabels.add(text);
    }
  }

  /** Bot towers and creeps, drawn every frame in each pool's wedge. */
  private drawBotDynamicLayer(): void {
    const g = this.botDynamicGraphics;
    g.clear();
    if (!this.match) return;
    const consensus = this.engine.state.consensus;
    for (const bot of this.match.bots) {
      const poolColor = hexColor(consensus.pools[bot.poolId]?.color ?? '#888888');
      for (const tower of bot.engine.state.towers) {
        const pt = rotateToWedge({ x: tower.x, y: tower.y }, bot.poolId);
        const key = getPrimaryModifierKey(tower);
        const color = key === 'base' ? 0x38bdf8 : ATTACK_MODIFIERS[key].color;
        this.drawHexPoly(g, pt.x, pt.y, 10, 0x0f172a, 1, poolColor, 1, 2);
        g.fillStyle(color, 0.95);
        g.fillCircle(pt.x, pt.y, 4.5);
        if (tower.poolTypes && tower.poolTypes.length >= 2) {
          g.lineStyle(1.5, ATTACK_MODIFIERS[tower.poolTypes[1]].color, 1);
          g.strokeCircle(pt.x, pt.y, 13);
        }
      }
      for (const enemy of bot.engine.state.enemies) {
        if (!enemy.alive) continue;
        const def = ENEMY_DEFINITIONS[enemy.type];
        const pt = rotateToWedge({ x: enemy.x, y: enemy.y }, bot.poolId);
        const r = def.radius;
        if (enemy.fromPool !== undefined) {
          g.lineStyle(2.5, hexColor(consensus.pools[enemy.fromPool]?.color ?? '#ffffff'), 1);
          g.strokeCircle(pt.x, pt.y, r + 4);
        }
        g.fillStyle(def.color, 1);
        g.fillCircle(pt.x, pt.y, r);
        const pct = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));
        const barW = Math.max(12, r * 2.2);
        g.fillStyle(0x0f172a, 0.9);
        g.fillRect(pt.x - barW / 2, pt.y - r - 6, barW, 3);
        g.fillStyle(pct > 0.5 ? 0x4ade80 : pct > 0.25 ? 0xfbbf24 : 0xf87171, 1);
        g.fillRect(pt.x - barW / 2, pt.y - r - 6, barW * pct, 3);
      }
    }
  }

  private drawDynamicLayer(): void {
    this.dynamicGraphics.clear();
    const { state } = this.engine;

    // 1. Hover indicator on buildable cells with live build cost & range preview
    let showHoverCost = false;
    if (this.hoveredHex && state.phase !== 'game_over') {
      const canBuild = this.engine.canPlaceTowerAt(this.hoveredHex);
      const power = state.powerPlacement;
      if (canBuild && power) {
        const pt = hexToPixel(this.hoveredHex, HEX_SIZE);
        const cost = powerBuildCost(power);
        const ok = state.economy.fiat >= cost;
        const tint = ok ? (power.kind === 'plant' ? 0xf59e0b : 0x34d399) : 0xef4444;
        this.drawHexPoly(this.dynamicGraphics, pt.x, pt.y, HEX_SIZE - 1, tint, 0.32, tint, 0.95, 2);
        this.hoverCostLabel
          .setText(`${powerBuildingName(power)} · $${cost}`)
          .setColor(ok ? '#fbbf24' : '#f87171')
          .setPosition(pt.x, pt.y - HEX_SIZE - 6)
          .setVisible(true);
        showHoverCost = true;
      } else if (canBuild) {
        const pt = hexToPixel(this.hoveredHex, HEX_SIZE);
        const buildType = state.selectedBuildType;
        const modDef = ATTACK_MODIFIERS[buildType];
        const cost = this.engine.getNextTowerCost(buildType);
        const canAfford = state.economy.fiat >= cost;
        const previewRangePx = BASE_TOWER_CONFIG.baseRangeHex * HEX_SIZE * Math.sqrt(3);
        const tint = canAfford ? modDef.color : 0xef4444;

        this.dynamicGraphics.fillStyle(tint, 0.06);
        this.dynamicGraphics.fillCircle(pt.x, pt.y, previewRangePx);
        this.dynamicGraphics.lineStyle(1, tint, 0.4);
        this.dynamicGraphics.strokeCircle(pt.x, pt.y, previewRangePx);

        this.drawHexPoly(
          this.dynamicGraphics,
          pt.x,
          pt.y,
          HEX_SIZE - 1,
          tint,
          0.32,
          tint,
          0.95,
          2,
        );

        this.hoverCostLabel
          .setText(canAfford ? `${modDef.shortLabel} · ${cost} H` : `${modDef.shortLabel} · Need ${cost} H`)
          .setColor(canAfford ? modDef.accentHex : '#f87171')
          .setPosition(pt.x, pt.y - HEX_SIZE - 6)
          .setVisible(true);
        showHoverCost = true;
      }
    }
    if (!showHoverCost) {
      this.hoverCostLabel.setVisible(false);
    }

    // 2. Draw towers
    for (const tower of state.towers) {
      const isSelected = tower.id === state.selectedTowerId;
      const primaryKey = getPrimaryModifierKey(tower);
      const color =
        primaryKey === 'base' ? 0x38bdf8 : ATTACK_MODIFIERS[primaryKey].color;
      const stats = computeTowerStats(tower, false);

      // Selected range ring
      if (isSelected) {
        this.dynamicGraphics.fillStyle(color, 0.08);
        this.dynamicGraphics.fillCircle(tower.x, tower.y, stats.rangePx);
        this.dynamicGraphics.lineStyle(1.5, color, 0.65);
        this.dynamicGraphics.strokeCircle(tower.x, tower.y, stats.rangePx);
      }

      // Base turret octagon/hex body
      this.drawHexPoly(
        this.dynamicGraphics,
        tower.x,
        tower.y,
        11,
        0x0f172a,
        1,
        color,
        1,
        isSelected ? 3 : 2,
      );

      // Inner core dot
      this.dynamicGraphics.fillStyle(color, 0.95);
      this.dynamicGraphics.fillCircle(tower.x, tower.y, 5);

      // Pools: second rig colour as an outer double ring
      if (tower.poolTypes && tower.poolTypes.length >= 2) {
        const c2 = ATTACK_MODIFIERS[tower.poolTypes[1]].color;
        this.dynamicGraphics.lineStyle(2, c2, 1);
        this.dynamicGraphics.strokeCircle(tower.x, tower.y, 15);
        this.dynamicGraphics.lineStyle(1.5, color, 0.9);
        this.dynamicGraphics.strokeCircle(tower.x, tower.y, 18);
      }

      // Modifier indicator ring if upgraded
      const totalModLevels = Object.values(tower.attackModifiers).reduce(
        (acc, v) => acc + (v ?? 0),
        0,
      );
      if (totalModLevels > 0) {
        this.dynamicGraphics.lineStyle(1.5, 0xffffff, 0.7);
        this.dynamicGraphics.strokeCircle(tower.x, tower.y, 8);
      }

      // Golden level-up pip if tower gained enough EXP to level up
      if (tower.pendingLevelUps > 0) {
        this.dynamicGraphics.lineStyle(2, 0xfbbf24, 0.95);
        this.dynamicGraphics.strokeCircle(tower.x, tower.y, 14);
        this.dynamicGraphics.fillStyle(0xfbbf24, 1);
        this.dynamicGraphics.fillCircle(tower.x + 9, tower.y - 9, 3.5);
      }
    }

    // 3. Draw enemies
    for (const enemy of state.enemies) {
      if (!enemy.alive) continue;
      const def = ENEMY_DEFINITIONS[enemy.type];
      const r = def.radius;

      // Regulator debuff aura ring
      if (def.flags.slowsTowers) {
        const auraPx = (def.auraRadiusHex ?? 2) * HEX_SIZE * Math.sqrt(3);
        this.dynamicGraphics.lineStyle(1, 0x94a3b8, 0.25);
        this.dynamicGraphics.strokeCircle(enemy.x, enemy.y, auraPx);
      }

      // Market Maker heal aura ring
      if (def.flags.heals) {
        const healPx = (def.healRadiusHex ?? 2.2) * HEX_SIZE * Math.sqrt(3);
        this.dynamicGraphics.lineStyle(1, 0x10b981, 0.25);
        this.dynamicGraphics.strokeCircle(enemy.x, enemy.y, healPx);
      }

      // Slow status ring
      if (getEffectiveSlow(enemy.slows) > 0.05) {
        this.dynamicGraphics.lineStyle(2, 0x38bdf8, 0.8);
        this.dynamicGraphics.strokeCircle(enemy.x, enemy.y, r + 3);
      }

      // DoT burn glow
      if (enemy.dot) {
        this.dynamicGraphics.lineStyle(2, 0x10b981, 0.9);
        this.dynamicGraphics.strokeCircle(enemy.x, enemy.y, r + 5);
      }

      // Leaked from another pool: ring in that pool's color
      if (enemy.fromPool !== undefined) {
        const c = hexColor(state.consensus.pools[enemy.fromPool]?.color ?? '#ffffff');
        this.dynamicGraphics.lineStyle(2.5, c, 1);
        this.dynamicGraphics.strokeCircle(enemy.x, enemy.y, r + 4);
      }

      // Enemy body shape
      this.dynamicGraphics.fillStyle(def.color, 1);
      this.dynamicGraphics.lineStyle(1.5, 0x090d16, 1);
      if (def.shape === 'circle') {
        this.dynamicGraphics.fillCircle(enemy.x, enemy.y, r);
        this.dynamicGraphics.strokeCircle(enemy.x, enemy.y, r);
      } else if (def.shape === 'square') {
        this.dynamicGraphics.fillRect(enemy.x - r, enemy.y - r, r * 2, r * 2);
        this.dynamicGraphics.strokeRect(enemy.x - r, enemy.y - r, r * 2, r * 2);
      } else if (def.shape === 'diamond') {
        this.dynamicGraphics.beginPath();
        this.dynamicGraphics.moveTo(enemy.x, enemy.y - r * 1.2);
        this.dynamicGraphics.lineTo(enemy.x + r * 1.1, enemy.y);
        this.dynamicGraphics.lineTo(enemy.x, enemy.y + r * 1.2);
        this.dynamicGraphics.lineTo(enemy.x - r * 1.1, enemy.y);
        this.dynamicGraphics.closePath();
        this.dynamicGraphics.fillPath();
        this.dynamicGraphics.strokePath();
      } else if (def.shape === 'triangle') {
        this.dynamicGraphics.beginPath();
        this.dynamicGraphics.moveTo(enemy.x, enemy.y - r * 1.2);
        this.dynamicGraphics.lineTo(enemy.x + r * 1.1, enemy.y + r);
        this.dynamicGraphics.lineTo(enemy.x - r * 1.1, enemy.y + r);
        this.dynamicGraphics.closePath();
        this.dynamicGraphics.fillPath();
        this.dynamicGraphics.strokePath();
      } else {
        this.drawHexPoly(this.dynamicGraphics, enemy.x, enemy.y, r * 1.1, def.color, 1, 0x090d16, 1, 1.5);
      }

      // HP bar
      const barW = Math.max(14, r * 2.4);
      const barH = 3;
      const pct = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));
      this.dynamicGraphics.fillStyle(0x0f172a, 0.9);
      this.dynamicGraphics.fillRect(enemy.x - barW / 2, enemy.y - r - 7, barW, barH);
      this.dynamicGraphics.fillStyle(pct > 0.5 ? 0x4ade80 : pct > 0.25 ? 0xfbbf24 : 0xf87171, 1);
      this.dynamicGraphics.fillRect(enemy.x - barW / 2, enemy.y - r - 7, barW * pct, barH);

      // Armor shred pip
      if (enemy.armorShred && enemy.armorShred.stacks > 0) {
        this.dynamicGraphics.fillStyle(0xfacc15, 1);
        this.dynamicGraphics.fillCircle(enemy.x + barW / 2 + 2, enemy.y - r - 5, 2.5);
      }
    }
  }

  private drawVfxLayer(dt: number): void {
    this.vfxGraphics.clear();

    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const fx = this.vfxList[i];
      fx.ttl -= dt;
      if (fx.ttl <= 0) {
        this.vfxList.splice(i, 1);
        continue;
      }

      const alpha = Math.max(0, fx.ttl / fx.maxTtl);
      const progress = 1 - alpha;

      if (fx.kind === 'shot') {
        this.vfxGraphics.lineStyle(2, fx.color, alpha);
        this.vfxGraphics.lineBetween(fx.from.x, fx.from.y, fx.to.x, fx.to.y);
      } else if (fx.kind === 'chain') {
        // Jagged lightning segments for Chain Lightning
        this.vfxGraphics.lineStyle(fx.forked ? 3 : 2.5, fx.color, alpha);
        for (let p = 0; p < fx.points.length - 1; p++) {
          const a = fx.points[p];
          const b = fx.points[p + 1];
          const mx = (a.x + b.x) / 2 + (Math.sin(p * 17 + fx.ttl * 60) * 6);
          const my = (a.y + b.y) / 2 + (Math.cos(p * 13 + fx.ttl * 60) * 6);
          this.vfxGraphics.lineBetween(a.x, a.y, mx, my);
          this.vfxGraphics.lineBetween(mx, my, b.x, b.y);
        }
        // Bright white core bolt
        this.vfxGraphics.lineStyle(1, 0xffffff, alpha * 0.9);
        for (let p = 0; p < fx.points.length - 1; p++) {
          this.vfxGraphics.lineBetween(
            fx.points[p].x,
            fx.points[p].y,
            fx.points[p + 1].x,
            fx.points[p + 1].y,
          );
        }
      } else if (fx.kind === 'penetration') {
        // High-energy railgun piercing beam
        this.vfxGraphics.lineStyle(5, fx.color, alpha * 0.45);
        this.vfxGraphics.lineBetween(fx.from.x, fx.from.y, fx.to.x, fx.to.y);
        this.vfxGraphics.lineStyle(2, 0xffffff, alpha);
        this.vfxGraphics.lineBetween(fx.from.x, fx.from.y, fx.to.x, fx.to.y);
      } else if (fx.kind === 'splash') {
        // Expanding thermal blast circle
        const curRadius = fx.radiusPx * (0.35 + 0.65 * progress);
        this.vfxGraphics.fillStyle(fx.color, alpha * 0.28);
        this.vfxGraphics.fillCircle(fx.center.x, fx.center.y, curRadius);
        this.vfxGraphics.lineStyle(2.5, fx.color, alpha * 0.95);
        this.vfxGraphics.strokeCircle(fx.center.x, fx.center.y, curRadius);
      } else if (fx.kind === 'aura') {
        // Expanding consensus aura pulse ring
        const curRadius = fx.radiusPx * (0.2 + 0.8 * progress);
        this.vfxGraphics.fillStyle(fx.color, alpha * (fx.freeze ? 0.22 : 0.1));
        this.vfxGraphics.fillCircle(fx.center.x, fx.center.y, curRadius);
        this.vfxGraphics.lineStyle(fx.freeze ? 3.5 : 2, fx.color, alpha * 0.9);
        this.vfxGraphics.strokeCircle(fx.center.x, fx.center.y, curRadius);
      } else if (fx.kind === 'blink') {
        this.vfxGraphics.lineStyle(2, fx.color, alpha * 0.8);
        this.vfxGraphics.lineBetween(fx.from.x, fx.from.y, fx.to.x, fx.to.y);
        this.vfxGraphics.strokeCircle(fx.to.x, fx.to.y, 12 * alpha);
      }
    }
  }

  private drawHexPoly(
    gfx: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    size: number,
    fillColor: number,
    fillAlpha: number,
    strokeColor: number,
    strokeAlpha: number,
    lineWidth: number,
  ): void {
    const pts = hexCorners(cx, cy, size);
    gfx.fillStyle(fillColor, fillAlpha);
    gfx.lineStyle(lineWidth, strokeColor, strokeAlpha);
    gfx.beginPath();
    gfx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      gfx.lineTo(pts[i].x, pts[i].y);
    }
    gfx.closePath();
    gfx.fillPath();
    gfx.strokePath();
  }
}
