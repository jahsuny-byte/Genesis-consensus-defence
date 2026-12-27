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
import { isJammed, getCreepSlow } from '@/systems/combat';
import type { Match } from '@/systems/match';
import { rotateToWedge } from '@/core/wedge';
import { TRI_SIDE } from '@/core/tri';
import { getTileCellsOf, type TileData } from '@/systems/tileGen';
import { CONSENSUS_CONFIG } from '@/data/consensus';
import { INK, INK_CSS, SERIF, TOWER_EFFECT, TOWER_PIGMENT, hatchHex, inkHex, makeParchmentTexture, mix, towerGlyph } from './ledgerStyle';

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
  /** Paper grain behind the board (made in code). */
  private paper!: Phaser.GameObjects.TileSprite;
  /** Render-only juice: hit flashes, damage numbers and burn embers. */
  private lastHp = new Map<string, number>();
  private flashUntil = new Map<string, number>();
  private pendingDamage = new Map<string, { amount: number; x: number; y: number; t: number }>();
  private embers: { x: number; y: number; vx: number; vy: number; ttl: number; max: number }[] = [];
  private floatTexts: Phaser.GameObjects.Text[] = [];
  private floatLife = new Map<Phaser.GameObjects.Text, { ttl: number; max: number; vy: number }>();
  private clock = 0;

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
    this.cameras.main.setBackgroundColor('#c9b183');
    makeParchmentTexture(this, 'ledger-paper');
    this.paper = this.add
      .tileSprite(this.scale.width / 2, this.scale.height / 2, this.scale.width, this.scale.height, 'ledger-paper')
      .setOrigin(0.5, 0.5)
      .setScrollFactor(0)
      .setDepth(-100); // resized each frame in update() to cover the zoomed view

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
        fontFamily: SERIF,
        fontSize: '14px',
        fontStyle: 'bold',
        color: INK_CSS.ink,
        backgroundColor: '#f2e8cfee',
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
        if (fx.kind === 'floatingText') {
          // Crit numbers come from the hit tracker below; other messages (MISS, level-ups) show here.
          if (!/^\d+!$/.test(fx.text)) this.spawnFloatText(fx.pos.x, fx.pos.y, fx.text, fx.text === 'MISS' ? INK_CSS.sepia : INK_CSS.gold, fx.text === 'MISS' ? 12 : 15, fx.maxTtl);
          return;
        }
        this.vfxList.push({ ...fx });
      }),
      this.engine.events.on('focusTile', ({ q, r }) => {
        const pt = hexToPixel({ q, r }, HEX_SIZE);
        this.cameras.main.pan(pt.x, pt.y, 450, 'Sine.easeInOut');
      }),
      this.engine.events.on('focusTower', ({ q, r }) => {
        // Put the tower in the upper third of the screen; the banner popup sits at the bottom.
        const cam = this.cameras.main;
        const zoom = Math.max(cam.zoom, 0.9);
        const pt = hexToPixel({ q, r }, HEX_SIZE);
        cam.pan(pt.x, pt.y + (cam.height * 0.2) / zoom, 500, 'Sine.easeInOut');
        if (cam.zoom < 0.9) cam.zoomTo(0.9, 500);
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
    inkHex(g, pt.x, pt.y, HEX_SIZE - 1.5, plant ? INK.ochre : INK.verdigris, b.off ? 0.12 : 0.55, INK.ink, 0.9, 1.6);
    if (plant && b.off) {
      // Struck-through circle: switched off
      g.lineStyle(1.4, INK.ink, 0.5);
      g.strokeCircle(pt.x, pt.y, 8);
      g.lineBetween(pt.x - 6, pt.y + 6, pt.x + 6, pt.y - 6);
    } else if (plant) {
      // Sun-wheel mark for a plant
      g.lineStyle(1.4, INK.ink, 0.85);
      g.strokeCircle(pt.x, pt.y, 5.5);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        g.lineBetween(pt.x + Math.cos(a) * 7.5, pt.y + Math.sin(a) * 7.5, pt.x + Math.cos(a) * 11, pt.y + Math.sin(a) * 11);
      }
    } else {
      // Cell mark for a battery
      g.lineStyle(1.4, INK.ink, 0.85);
      g.strokeRect(pt.x - 6, pt.y - 8, 12, 16);
      g.fillStyle(INK.ink, 0.85);
      g.fillRect(pt.x - 2.5, pt.y - 10.5, 5, 2.5);
      const lv = Math.max(1, Math.min(4, b.batteryLevel ?? 1));
      for (let i = 0; i < lv; i++) g.fillRect(pt.x - 4, pt.y + 5 - i * 3.6, 8, 2.2);
    }
    if (!label) return;
    const text = plant ? (POWER_SOURCES[b.plant ?? 'solar'].name[0] ?? 'P') : '';
    if (!text) return;
    this.labelContainer.add(
      this.add
        .text(pt.x, pt.y + 1, text, { fontFamily: SERIF, fontSize: '10px', fontStyle: 'bold', color: INK_CSS.ink })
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

    // 1b. A placed plant or battery opens its panel.
    const power = (state.economy.powerBuildings ?? []).find((b) => b.q === hex.q && b.r === hex.r);
    if (power) {
      this.engine.selectPowerBuilding(power.id);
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

    // Deselect if clicking empty space
    if (state.selectedPowerId) this.engine.selectPowerBuilding(null);
    if (state.selectedTowerId) {
      this.engine.selectTower(null);
    }
  }

  private drawTileRegions(g: Phaser.GameObjects.Graphics, tiles: TileData[]): void {
    const owner = new Map<string, string>();
    for (const t of tiles) if (!t.isBase) for (const c of getTileCellsOf(t)) owner.set(hexKey(c), t.id);
    g.lineStyle(2.2, INK.sepiaDark, 0.85);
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

        // Parchment cells in sepia ink. Slight per-cell tone variation reads as paper.
        let fillColor = mix(INK.parchment, INK.parchmentMid, 0.35 + ((cell.q * 7 + cell.r * 13) & 3) * 0.12);
        let fillAlpha = 0.92;
        let strokeColor = INK.sepia;
        let strokeAlpha = 0.55;
        let hatch: 'none' | 'unpowered' | 'rock' = 'none';

        if (tile.isBase) {
          const dist = hexDistance(cell, tile.center);
          fillColor = dist === 0 ? INK.ochre : dist <= 2 ? mix(INK.parchment, INK.ochre, 0.28) : mix(INK.parchment, INK.ochre, 0.12);
          fillAlpha = dist === 0 ? 0.75 : 0.9;
          strokeColor = dist <= 1 ? INK.sepiaDark : INK.sepia;
          strokeAlpha = dist <= 1 ? 0.9 : 0.55;
        } else if (isEntrance) {
          fillColor = mix(INK.parchment, INK.madder, 0.45);
          strokeColor = INK.madder;
          strokeAlpha = 0.9;
        } else if (rockSet.has(key)) {
          fillColor = mix(INK.parchmentDark, INK.sepia, 0.45);
          strokeColor = INK.ink;
          strokeAlpha = 0.8;
          hatch = 'rock';
        } else if (!poweredTiles.has(tile.id)) {
          // Unpowered: no plant or battery on this tile. Cross-hatched in sepia.
          fillColor = mix(INK.parchmentMid, INK.sepia, 0.18);
          hatch = 'unpowered';
        }

        inkHex(this.tileGraphics, pt.x, pt.y, HEX_SIZE - 0.8, fillColor, fillAlpha, strokeColor, strokeAlpha, 1);
        if (hatch === 'unpowered') {
          hatchHex(this.tileGraphics, pt.x, pt.y, HEX_SIZE - 2, 45, 5, INK.sepiaDark, 0.32, 0.8);
          hatchHex(this.tileGraphics, pt.x, pt.y, HEX_SIZE - 2, -45, 5, INK.sepiaDark, 0.22, 0.8);
        } else if (hatch === 'rock') {
          hatchHex(this.tileGraphics, pt.x, pt.y, HEX_SIZE - 2.5, 60, 3.2, INK.ink, 0.45, 0.9);
        }
      }

      // Base centerpiece label
      if (tile.isBase) {
        const centerPt = hexToPixel(tile.center, HEX_SIZE);
        const title = this.add
          .text(centerPt.x, centerPt.y - 12, 'MEMPOOL', {
            fontFamily: SERIF,
            fontSize: '16px',
            fontStyle: 'bold',
            color: INK_CSS.ink,
            align: 'center',
          })
          .setOrigin(0.5);
        const hpLabel = this.add
          .text(centerPt.x, centerPt.y + 18, `SHARE ${(getRollingShare(state.consensus, 0) * 100).toFixed(1)}%`, {
            fontFamily: SERIF,
            fontSize: '13px',
            fontStyle: 'bold',
            color: INK_CSS.sepiaDark,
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
        // Unmapped land: faint parchment with dotted-looking sepia edges.
        const fillColor = intelUnlocked ? mix(INK.parchment, INK.indigo, 0.12) : INK.parchmentMid;
        inkHex(this.tileGraphics, pt.x, pt.y, HEX_SIZE - 0.8, fillColor, isSelectable ? 0.5 : 0.25, INK.sepia, isSelectable ? 0.4 : 0.18, 0.8, 1.6);
      }
      // Rocks are visible before the tile is revealed, so players can plan the maze.
      for (const k of candidate.previewTile.obstacleKeys ?? []) {
        const [q, r] = k.split(',').map(Number);
        const pt = hexToPixel({ q, r }, HEX_SIZE);
        inkHex(this.tileGraphics, pt.x, pt.y, HEX_SIZE - 0.8, mix(INK.parchmentDark, INK.sepia, 0.45), isSelectable ? 0.85 : 0.45, INK.ink, 0.6, 1);
        hatchHex(this.tileGraphics, pt.x, pt.y, HEX_SIZE - 2.5, 60, 3.2, INK.ink, isSelectable ? 0.4 : 0.2, 0.9);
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
            fontFamily: SERIF,
            fontSize: '13px',
            fontStyle: 'bold',
            color: INK_CSS.ink,
            align: 'center',
            backgroundColor: '#f2e8cfdd',
            padding: { x: 6, y: 4 },
          })
          .setOrigin(0.5);
        this.labelContainer.add(intelText);
      } else {
        const qMark = this.add
          .text(centerPt.x, centerPt.y - 6, '?', {
            fontFamily: SERIF,
            fontSize: '40px',
            fontStyle: 'bold',
            color: isSelectable ? INK_CSS.sepiaDark : '#a08a63',
          })
          .setOrigin(0.5);
        const sub = this.add
          .text(centerPt.x, centerPt.y + 22, isSelectable ? 'CLICK TO REVEAL' : 'LOCKED', {
            fontFamily: SERIF,
            fontSize: '12px',
            fontStyle: 'bold',
            color: isSelectable ? INK_CSS.sepiaDark : '#a08a63',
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
    this.clock += dt;

    // Paper grain moves with the camera so it reads as the board's surface
    const cam = this.cameras.main;
    // A scrollFactor-0 object is still zoomed about the screen centre, so size it to cover the
    // view at any zoom and keep the grain fixed to world space.
    const vw = cam.width / cam.zoom + 4, vh = cam.height / cam.zoom + 4;
    if (Math.abs(this.paper.width - vw) > 1 || Math.abs(this.paper.height - vh) > 1) this.paper.setSize(vw, vh);
    this.paper.setPosition(cam.width / 2, cam.height / 2);
    this.paper.setTilePosition(cam.scrollX + cam.width / 2 - vw / 2, cam.scrollY + cam.height / 2 - vh / 2);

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
            inkHex(g, pt.x, pt.y, HEX_SIZE - 0.8, mix(INK.parchmentDark, INK.sepia, 0.45), 0.85, INK.ink, 0.55, 1);
            continue;
          }
          inkHex(g, pt.x, pt.y, HEX_SIZE - 0.8, mix(INK.parchmentMid, color, 0.14), 0.88, INK.sepia, 0.4, 1);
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
          fontFamily: SERIF,
          fontSize: '16px',
          fontStyle: 'bold',
          color: INK_CSS.ink,
          backgroundColor: pool.color + 'cc',
          padding: { x: 6, y: 2 },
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
        g.fillStyle(INK.parchment, 1);
        g.fillCircle(pt.x, pt.y, 10);
        g.fillStyle(mix(INK.parchment, poolColor, 0.55), 0.9);
        g.fillCircle(pt.x, pt.y, 10);
        g.lineStyle(1.5, INK.ink, 0.9);
        g.strokeCircle(pt.x, pt.y, 10);
        towerGlyph(g, key, pt.x, pt.y, 11, INK.ink, 0.9);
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
        g.fillStyle(mix(def.color, INK.sepiaDark, 0.3), 1);
        g.fillCircle(pt.x, pt.y, r);
        g.lineStyle(1.3, INK.ink, 0.9);
        g.strokeCircle(pt.x, pt.y, r);
        const pct = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));
        const barW = Math.max(12, r * 2.2);
        g.fillStyle(INK.ink, 0.75);
        g.fillRect(pt.x - barW / 2, pt.y - r - 6, barW, 3);
        g.fillStyle(pct > 0.5 ? INK.verdigris : pct > 0.25 ? INK.ochre : INK.madder, 1);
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
        const tint = ok ? (power.kind === 'plant' ? INK.ochre : INK.verdigris) : INK.madder;
        this.drawHexPoly(this.dynamicGraphics, pt.x, pt.y, HEX_SIZE - 1, tint, 0.32, tint, 0.95, 2);
        this.hoverCostLabel
          .setText(`${powerBuildingName(power)} · $${cost}`)
          .setColor(ok ? INK_CSS.ink : '#9b2d30')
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
        const tint = canAfford ? (TOWER_PIGMENT[buildType] ?? INK.sepia) : INK.madder;

        this.dynamicGraphics.fillStyle(tint, 0.1);
        this.dynamicGraphics.fillCircle(pt.x, pt.y, previewRangePx);
        this.dynamicGraphics.lineStyle(1.2, INK.sepiaDark, 0.6);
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
          .setColor(canAfford ? INK_CSS.ink : '#9b2d30')
          .setPosition(pt.x, pt.y - HEX_SIZE - 6)
          .setVisible(true);
        showHoverCost = true;
      }
    }
    if (!showHoverCost) {
      this.hoverCostLabel.setVisible(false);
    }

    // 2. Draw towers: an ink seal with the type's wash, its symbol, and tier notches.
    const g = this.dynamicGraphics;
    for (const tower of state.towers) {
      const isSelected = tower.id === state.selectedTowerId;
      const primaryKey = getPrimaryModifierKey(tower);
      const pigment = TOWER_PIGMENT[primaryKey] ?? INK.sepia;
      const effect = TOWER_EFFECT[primaryKey] ?? INK.gold;
      const stats = computeTowerStats(tower, false);
      const browned = (tower.powerShare ?? 1) < 1;
      const tier = Math.max(1, Math.min(4, tower.tier ?? 1));

      // Selected range: a sepia wash with a dashed ink ring
      if (isSelected) {
        g.fillStyle(pigment, 0.08);
        g.fillCircle(tower.x, tower.y, stats.rangePx);
        g.lineStyle(1.5, INK.sepiaDark, 0.7);
        const steps = Math.max(24, Math.round(stats.rangePx / 4));
        for (let a = 0; a < steps; a += 2) {
          const a0 = (a / steps) * Math.PI * 2, a1 = ((a + 1) / steps) * Math.PI * 2;
          g.lineBetween(tower.x + Math.cos(a0) * stats.rangePx, tower.y + Math.sin(a0) * stats.rangePx, tower.x + Math.cos(a1) * stats.rangePx, tower.y + Math.sin(a1) * stats.rangePx);
        }
      }

      // Seal body
      const R = 12;
      g.fillStyle(INK.ink, 0.18);
      g.fillCircle(tower.x + 1.5, tower.y + 2, R); // soft ink shadow
      g.fillStyle(INK.parchment, 1);
      g.fillCircle(tower.x, tower.y, R);
      g.fillStyle(browned ? mix(pigment, INK.sepia, 0.6) : pigment, browned ? 0.35 : 0.55);
      g.fillCircle(tower.x, tower.y, R);
      g.lineStyle(isSelected ? 2.6 : 1.8, INK.ink, 0.95);
      g.strokeCircle(tower.x, tower.y, R);
      towerGlyph(g, primaryKey, tower.x, tower.y, 13, INK.ink, browned ? 0.5 : 0.95);

      // Tier notches: one ink tick per tier around the rim
      g.lineStyle(2, INK.ink, 0.9);
      for (let n = 0; n < tier; n++) {
        const a = -Math.PI / 2 + (n - (tier - 1) / 2) * 0.42;
        g.lineBetween(tower.x + Math.cos(a) * (R + 1.5), tower.y + Math.sin(a) * (R + 1.5), tower.x + Math.cos(a) * (R + 5), tower.y + Math.sin(a) * (R + 5));
      }

      // Brownout: cross-hatch over the seal and a vermilion mark
      if (browned) {
        hatchHex(g, tower.x, tower.y, R - 1, 45, 3.5, INK.ink, 0.35, 0.8);
        g.fillStyle(INK.vermilion, 1);
        g.fillCircle(tower.x + R - 1, tower.y + R - 2, 3.2);
      }

      // Firing glint in the effect color while it has a target
      if (tower.cooldown > 0 && tower.cooldown < 0.08) {
        g.lineStyle(1.5, effect, 0.8);
        g.strokeCircle(tower.x, tower.y, R + 3);
      }

      // Banner waiting: gold-leaf ring and pip
      if (tower.pendingLevelUps > 0) {
        g.lineStyle(2, INK.gold, 0.95);
        g.strokeCircle(tower.x, tower.y, R + 7);
        g.fillStyle(INK.gold, 1);
        g.fillCircle(tower.x + 10, tower.y - 10, 3.5);
        g.lineStyle(1, INK.ink, 0.9);
        g.strokeCircle(tower.x + 10, tower.y - 10, 3.5);
      }
    }

    // 3. Draw enemies (muted pigment, ink outline), with hit flashes and burn embers
    const now = this.clock;
    const seen = new Set<string>();
    for (const enemy of state.enemies) {
      if (!enemy.alive) continue;
      seen.add(enemy.id);
      const def = ENEMY_DEFINITIONS[enemy.type];
      const r = def.radius;

      // Hit tracking (render only): hp drop starts a flash and adds to a damage number
      const prev = this.lastHp.get(enemy.id);
      if (prev !== undefined && enemy.hp < prev - 0.01) {
        this.flashUntil.set(enemy.id, now + 0.09);
        const pd = this.pendingDamage.get(enemy.id) ?? { amount: 0, x: enemy.x, y: enemy.y, t: now };
        pd.amount += prev - enemy.hp;
        pd.x = enemy.x;
        pd.y = enemy.y;
        this.pendingDamage.set(enemy.id, pd);
      }
      this.lastHp.set(enemy.id, enemy.hp);

      if (def.flags.slowsTowers && !isJammed(enemy)) {
        const auraPx = (def.auraRadiusHex ?? 2) * HEX_SIZE * Math.sqrt(3);
        g.lineStyle(1, INK.sepiaDark, 0.3);
        g.strokeCircle(enemy.x, enemy.y, auraPx);
      }
      if (def.flags.heals && !isJammed(enemy)) {
        const healPx = (def.healRadiusHex ?? 2.2) * HEX_SIZE * Math.sqrt(3);
        g.lineStyle(1, INK.verdigris, 0.35);
        g.strokeCircle(enemy.x, enemy.y, healPx);
      }
      if (getCreepSlow(enemy) > 0.05) {
        g.lineStyle(2, INK.cyan, 0.85);
        g.strokeCircle(enemy.x, enemy.y, r + 3);
      }
      if (enemy.dots.length > 0) {
        g.lineStyle(1.5, INK.vermilion, 0.7);
        g.strokeCircle(enemy.x, enemy.y, r + 4.5);
        if (Math.random() < 0.35) {
          this.embers.push({ x: enemy.x + (Math.random() - 0.5) * r * 1.6, y: enemy.y - r * 0.3, vx: (Math.random() - 0.5) * 14, vy: -18 - Math.random() * 22, ttl: 0.55, max: 0.55 });
        }
      }
      if (enemy.fromPool !== undefined) {
        const c = hexColor(state.consensus.pools[enemy.fromPool]?.color ?? '#ffffff');
        g.lineStyle(2.5, c, 1);
        g.strokeCircle(enemy.x, enemy.y, r + 4);
      }

      const flashing = (this.flashUntil.get(enemy.id) ?? 0) > now;
      const body = flashing ? 0xfff6dc : mix(def.color, INK.sepiaDark, 0.3);
      g.fillStyle(INK.ink, 0.16);
      g.fillCircle(enemy.x + 1.2, enemy.y + 1.6, r); // ink shadow
      g.fillStyle(body, 1);
      g.lineStyle(1.5, INK.ink, 0.95);
      if (def.shape === 'circle') {
        g.fillCircle(enemy.x, enemy.y, r);
        g.strokeCircle(enemy.x, enemy.y, r);
      } else if (def.shape === 'square') {
        g.fillRect(enemy.x - r, enemy.y - r, r * 2, r * 2);
        g.strokeRect(enemy.x - r, enemy.y - r, r * 2, r * 2);
      } else if (def.shape === 'diamond') {
        g.beginPath();
        g.moveTo(enemy.x, enemy.y - r * 1.2);
        g.lineTo(enemy.x + r * 1.1, enemy.y);
        g.lineTo(enemy.x, enemy.y + r * 1.2);
        g.lineTo(enemy.x - r * 1.1, enemy.y);
        g.closePath();
        g.fillPath();
        g.strokePath();
      } else if (def.shape === 'triangle') {
        g.beginPath();
        g.moveTo(enemy.x, enemy.y - r * 1.2);
        g.lineTo(enemy.x + r * 1.1, enemy.y + r);
        g.lineTo(enemy.x - r * 1.1, enemy.y + r);
        g.closePath();
        g.fillPath();
        g.strokePath();
      } else {
        inkHex(g, enemy.x, enemy.y, r * 1.1, body, 1, INK.ink, 0.95, 1.5, 0.4);
      }
      if (flashing) {
        g.lineStyle(2, INK.vermilion, 0.9);
        g.strokeCircle(enemy.x, enemy.y, r + 2);
      }

      // Relay mark: four ticks around the creep, red while its power is jammed
      if (enemy.mark) {
        g.lineStyle(1.8, isJammed(enemy) ? INK.vermilion : INK.verdigris, 0.95);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          g.lineBetween(enemy.x + dx * (r + 3), enemy.y + dy * (r + 3), enemy.x + dx * (r + 8), enemy.y + dy * (r + 8));
        }
      }

      // HP bar: ink trough, pigment fill
      const barW = Math.max(14, r * 2.4);
      const pct = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));
      g.fillStyle(INK.ink, 0.8);
      g.fillRect(enemy.x - barW / 2 - 1, enemy.y - r - 8, barW + 2, 5);
      g.fillStyle(pct > 0.5 ? INK.verdigris : pct > 0.25 ? INK.ochre : INK.madder, 1);
      g.fillRect(enemy.x - barW / 2, enemy.y - r - 7, barW * pct, 3);

      if (enemy.armorShred && enemy.armorShred.stacks > 0) {
        g.fillStyle(0xd98cff, 1);
        g.fillCircle(enemy.x + barW / 2 + 3, enemy.y - r - 5.5, 2.5);
        g.lineStyle(1, INK.ink, 0.9);
        g.strokeCircle(enemy.x + barW / 2 + 3, enemy.y - r - 5.5, 2.5);
      }
    }

    // Flush damage numbers every 0.25 s per creep (so fast towers don't flood the screen)
    for (const [id, pd] of this.pendingDamage) {
      const gone = !seen.has(id);
      if (gone || now - pd.t >= 0.25) {
        if (pd.amount >= 1) this.spawnFloatText(pd.x, pd.y - 14, `${Math.round(pd.amount)}`, INK_CSS.ink, 13, 0.6);
        this.pendingDamage.delete(id);
      }
    }
    for (const id of [...this.lastHp.keys()]) if (!seen.has(id)) { this.lastHp.delete(id); this.flashUntil.delete(id); }
  }

  /** Floating text (damage numbers, MISS, level-ups) from a small reusable pool. */
  private spawnFloatText(x: number, y: number, text: string, color: string, size: number, ttl: number): void {
    let t = this.floatTexts.find((f) => !f.visible);
    if (!t) {
      if (this.floatTexts.length >= 48) return;
      t = this.add.text(0, 0, '', { fontFamily: SERIF, fontStyle: 'bold', stroke: INK_CSS.parchment, strokeThickness: 3 }).setOrigin(0.5).setDepth(30);
      this.floatTexts.push(t);
    }
    t.setText(text).setColor(color).setFontSize(size).setPosition(x + (Math.random() - 0.5) * 6, y).setAlpha(1).setVisible(true);
    this.floatLife.set(t, { ttl, max: ttl, vy: -26 });
  }

  private drawVfxLayer(dt: number): void {
    this.vfxGraphics.clear();
    const g = this.vfxGraphics;

    // Floating texts drift up and fade
    for (const t of this.floatTexts) {
      if (!t.visible) continue;
      const life = this.floatLife.get(t);
      if (!life) { t.setVisible(false); continue; }
      life.ttl -= dt;
      if (life.ttl <= 0) { t.setVisible(false); continue; }
      t.y += life.vy * dt;
      t.setAlpha(Math.min(1, life.ttl / (life.max * 0.5)));
    }

    // Burn embers
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i];
      e.ttl -= dt;
      if (e.ttl <= 0) { this.embers.splice(i, 1); continue; }
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      const a = e.ttl / e.max;
      g.fillStyle(a > 0.5 ? INK.gold : INK.vermilion, a);
      g.fillCircle(e.x, e.y, 1.2 + a * 1.3);
    }
    if (this.embers.length > 300) this.embers.splice(0, this.embers.length - 300);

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
        // Ink stroke for a basic shot; misses are faint sepia
        const miss = fx.color === 0x94a3b8;
        g.lineStyle(miss ? 1 : 2, miss ? INK.sepia : INK.ink, alpha * (miss ? 0.6 : 0.85));
        g.lineBetween(fx.from.x, fx.from.y, fx.to.x, fx.to.y);
        if (!miss) {
          g.fillStyle(INK.gold, alpha);
          g.fillCircle(fx.to.x, fx.to.y, 2.5 * alpha + 1);
        }
      } else if (fx.kind === 'chain') {
        // Arc bounces: jagged gold-leaf lightning with an ink edge and a bright core
        const jag = (a: { x: number; y: number }, b: { x: number; y: number }, p: number) => {
          const pts = [a];
          const n = 4;
          for (let s = 1; s < n; s++) {
            const t = s / n;
            const nx = -(b.y - a.y), ny = b.x - a.x;
            const len = Math.hypot(nx, ny) || 1;
            const off = Math.sin(p * 17 + s * 5.3 + fx.ttl * 70) * 7;
            pts.push({ x: a.x + (b.x - a.x) * t + (nx / len) * off, y: a.y + (b.y - a.y) * t + (ny / len) * off });
          }
          pts.push(b);
          return pts;
        };
        for (let p = 0; p < fx.points.length - 1; p++) {
          const pts = jag(fx.points[p], fx.points[p + 1], p);
          for (const [w, c, al] of [[fx.forked ? 5 : 4.5, INK.ink, 0.55], [fx.forked ? 3 : 2.5, INK.gold, 1], [1, 0xffffff, 0.9]] as const) {
            g.lineStyle(w, c, alpha * al);
            g.beginPath();
            g.moveTo(pts[0].x, pts[0].y);
            for (let q = 1; q < pts.length; q++) g.lineTo(pts[q].x, pts[q].y);
            g.strokePath();
          }
          g.fillStyle(INK.gold, alpha);
          g.fillCircle(fx.points[p + 1].x, fx.points[p + 1].y, 3.5 * alpha + 1);
        }
      } else if (fx.kind === 'penetration') {
        // Drill: straight luminous cyan beam with an ink edge
        g.lineStyle(7, INK.ink, alpha * 0.35);
        g.lineBetween(fx.from.x, fx.from.y, fx.to.x, fx.to.y);
        g.lineStyle(4, INK.cyan, alpha * 0.9);
        g.lineBetween(fx.from.x, fx.from.y, fx.to.x, fx.to.y);
        g.lineStyle(1.5, 0xffffff, alpha);
        g.lineBetween(fx.from.x, fx.from.y, fx.to.x, fx.to.y);
      } else if (fx.kind === 'splash') {
        // Thermal blast: vermilion wash with an ink ring and rays
        const cur = fx.radiusPx * (0.35 + 0.65 * progress);
        g.fillStyle(INK.vermilion, alpha * 0.25);
        g.fillCircle(fx.center.x, fx.center.y, cur);
        g.lineStyle(2.5, INK.vermilion, alpha * 0.95);
        g.strokeCircle(fx.center.x, fx.center.y, cur);
        g.lineStyle(1, INK.ink, alpha * 0.6);
        g.strokeCircle(fx.center.x, fx.center.y, cur + 2);
        for (let r = 0; r < 10; r++) {
          const a = (r / 10) * Math.PI * 2 + fx.center.x;
          g.lineBetween(fx.center.x + Math.cos(a) * cur * 0.6, fx.center.y + Math.sin(a) * cur * 0.6, fx.center.x + Math.cos(a) * cur * 1.05, fx.center.y + Math.sin(a) * cur * 1.05);
        }
      } else if (fx.kind === 'aura') {
        const cur = fx.radiusPx * (0.2 + 0.8 * progress);
        const c = fx.freeze ? INK.cyan : INK.gold;
        g.fillStyle(c, alpha * (fx.freeze ? 0.18 : 0.08));
        g.fillCircle(fx.center.x, fx.center.y, cur);
        g.lineStyle(fx.freeze ? 3 : 1.8, c, alpha * 0.9);
        g.strokeCircle(fx.center.x, fx.center.y, cur);
      } else if (fx.kind === 'blink') {
        g.lineStyle(1.5, INK.aubergine, alpha * 0.8);
        g.lineBetween(fx.from.x, fx.from.y, fx.to.x, fx.to.y);
        g.strokeCircle(fx.to.x, fx.to.y, 12 * alpha);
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
