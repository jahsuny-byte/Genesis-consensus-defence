/**
 * Ancient Ledger look: parchment, sepia and ink, drawn in code (no image files).
 * Rendering only. Nothing here touches the simulation.
 */
import type Phaser from 'phaser';
import { hexCorners } from '@/core/hex';

export const INK = {
  parchment: 0xf2e8cf,
  parchmentMid: 0xe8d9b5,
  parchmentDark: 0xd8c59a,
  table: 0xc9b183,
  sepia: 0x8b6b3e,
  sepiaDark: 0x5a4228,
  ink: 0x1e1a16,
  // Heraldic pigments (muted washes)
  madder: 0x9b2d30,
  indigo: 0x2f4a7a,
  verdigris: 0x3f7f6b,
  ochre: 0xc2933a,
  aubergine: 0x5e3a6b,
  sienna: 0xb5603a,
  // Effect colors (bright against the muted board)
  gold: 0xffc93c,
  vermilion: 0xff4b2b,
  cyan: 0x2ee6d6,
};

export const INK_CSS = {
  ink: '#1e1a16',
  sepia: '#8b6b3e',
  sepiaDark: '#5a4228',
  parchment: '#f2e8cf',
  gold: '#ffc93c',
  vermilion: '#ff4b2b',
  cyan: '#2ee6d6',
};

export const SERIF = "'Cormorant Garamond', 'EB Garamond', Georgia, serif";

/** Muted wash per tower type. */
export const TOWER_PIGMENT: Record<string, number> = {
  chain: INK.ochre,
  penetration: INK.indigo,
  splash: INK.madder,
  dot: INK.sienna,
  armor_reduction: INK.aubergine,
  long_range: INK.verdigris,
};

/** Bright effect color per tower type. */
export const TOWER_EFFECT: Record<string, number> = {
  chain: INK.gold,
  penetration: INK.cyan,
  splash: INK.vermilion,
  dot: INK.vermilion,
  armor_reduction: 0xd98cff,
  long_range: INK.cyan,
};

/** Small deterministic noise in [-0.5, 0.5] for a point, so ink wobble doesn't flicker. */
export function noise(x: number, y: number, k = 0): number {
  const s = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s) - 0.5;
}

/** Mixes two colors (t = 0 gives a, 1 gives b). */
export function mix(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const r = Math.round(ar + (br - ar) * t), g = Math.round(ag + (bg - ag) * t), bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** Hex corners with a slight hand-drawn wobble, plus a jittered midpoint on each edge. */
function wobblyRing(cx: number, cy: number, size: number, amp: number): { x: number; y: number }[] {
  const c = hexCorners(cx, cy, size);
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const a = c[i];
    const b = c[(i + 1) % 6];
    pts.push({ x: a.x + noise(a.x, a.y, 1) * amp, y: a.y + noise(a.x, a.y, 2) * amp });
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const nx = -(b.y - a.y), ny = b.x - a.x;
    const len = Math.hypot(nx, ny) || 1;
    const j = noise(mx, my, 3) * amp * 1.4;
    pts.push({ x: mx + (nx / len) * j, y: my + (ny / len) * j });
  }
  return pts;
}

/** A hex cell filled with a flat wash and outlined in wobbly ink. */
export function inkHex(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  size: number,
  fill: number,
  fillAlpha: number,
  ink: number,
  inkAlpha: number,
  width = 1,
  wobble = 1.1,
): void {
  const flat = hexCorners(cx, cy, size);
  g.fillStyle(fill, fillAlpha);
  g.beginPath();
  g.moveTo(flat[0].x, flat[0].y);
  for (let i = 1; i < 6; i++) g.lineTo(flat[i].x, flat[i].y);
  g.closePath();
  g.fillPath();
  if (inkAlpha <= 0) return;
  const pts = wobblyRing(cx, cy, size, wobble);
  g.lineStyle(width, ink, inkAlpha);
  g.beginPath();
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.closePath();
  g.strokePath();
}

/** Parallel ink lines clipped to a hex (cross-hatching when called twice at different angles). */
export function hatchHex(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  size: number,
  angleDeg: number,
  spacing: number,
  color: number,
  alpha: number,
  width = 1,
): void {
  const poly = hexCorners(cx, cy, size);
  const a = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(a), dy = Math.sin(a);
  const nx = -dy, ny = dx;
  g.lineStyle(width, color, alpha);
  for (let d = -size; d <= size; d += spacing) {
    const hits: { x: number; y: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const p = poly[i], q = poly[(i + 1) % 6];
      const fp = (p.x - cx) * nx + (p.y - cy) * ny - d;
      const fq = (q.x - cx) * nx + (q.y - cy) * ny - d;
      if ((fp <= 0 && fq > 0) || (fp > 0 && fq <= 0)) {
        const t = fp / (fp - fq);
        hits.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    }
    if (hits.length >= 2) {
      const j = noise(cx + d, cy, 5) * 0.8;
      g.lineBetween(hits[0].x + j, hits[0].y - j, hits[1].x - j, hits[1].y + j);
    }
  }
  void dx;
}

/** Ink symbol for each tower type, drawn at (x, y) about `s` pixels across. */
export function towerGlyph(g: Phaser.GameObjects.Graphics, type: string, x: number, y: number, s: number, color: number, alpha = 1): void {
  const h = s / 2;
  g.lineStyle(Math.max(1.4, s / 7), color, alpha);
  switch (type) {
    case 'chain': {
      // Lightning fork
      g.beginPath();
      g.moveTo(x + h * 0.35, y - h);
      g.lineTo(x - h * 0.35, y - h * 0.05);
      g.lineTo(x + h * 0.25, y + h * 0.05);
      g.lineTo(x - h * 0.4, y + h);
      g.strokePath();
      break;
    }
    case 'penetration': {
      // Lance with a point
      g.lineBetween(x - h, y + h * 0.6, x + h * 0.7, y - h * 0.45);
      g.fillStyle(color, alpha);
      g.fillTriangle(x + h, y - h * 0.65, x + h * 0.35, y - h * 0.62, x + h * 0.72, y - h * 0.05);
      g.lineBetween(x - h * 0.75, y + h * 0.2, x - h * 0.45, y + h * 0.75);
      break;
    }
    case 'splash': {
      // Burst: ring with rays
      g.strokeCircle(x, y, h * 0.38);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        g.lineBetween(x + Math.cos(a) * h * 0.58, y + Math.sin(a) * h * 0.58, x + Math.cos(a) * h, y + Math.sin(a) * h);
      }
      break;
    }
    case 'dot': {
      // Flame
      g.beginPath();
      g.moveTo(x, y - h);
      g.lineTo(x + h * 0.55, y + h * 0.1);
      g.lineTo(x + h * 0.4, y + h * 0.75);
      g.lineTo(x, y + h * 0.95);
      g.lineTo(x - h * 0.4, y + h * 0.75);
      g.lineTo(x - h * 0.55, y + h * 0.1);
      g.closePath();
      g.strokePath();
      g.lineBetween(x, y + h * 0.1, x, y + h * 0.6);
      break;
    }
    case 'armor_reduction': {
      // Three claw slashes
      for (let i = -1; i <= 1; i++) g.lineBetween(x - h * 0.7 + i * h * 0.45, y + h * 0.8, x + h * 0.1 + i * h * 0.45, y - h * 0.8);
      break;
    }
    case 'long_range': {
      // Relay: mast and signal arcs
      g.lineBetween(x - h * 0.55, y + h * 0.9, x - h * 0.55, y - h * 0.2);
      g.fillStyle(color, alpha);
      g.fillCircle(x - h * 0.55, y - h * 0.3, h * 0.18);
      g.beginPath();
      g.arc(x - h * 0.55, y - h * 0.3, h * 0.6, -Math.PI / 3, Math.PI / 3);
      g.strokePath();
      g.beginPath();
      g.arc(x - h * 0.55, y - h * 0.3, h * 1.05, -Math.PI / 3.2, Math.PI / 3.2);
      g.strokePath();
      break;
    }
    default:
      g.fillStyle(color, alpha);
      g.fillCircle(x, y, h * 0.35);
  }
}

/**
 * Builds a parchment grain texture in code: warm paper, soft blotches, fibers and specks.
 * Used as a repeating background so the board looks like paper.
 */
export function makeParchmentTexture(scene: Phaser.Scene, key: string, size = 512): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, size, size);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.fillStyle = '#d6c296';
  ctx.fillRect(0, 0, size, size);
  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Soft blotches, drawn so they wrap at the edges and the tile repeats seamlessly.
  for (let i = 0; i < 70; i++) {
    const x = rnd() * size, y = rnd() * size, r = 20 + rnd() * 90;
    const dark = rnd() < 0.5;
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      const grad = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      grad.addColorStop(0, dark ? 'rgba(120,88,48,0.07)' : 'rgba(255,248,225,0.09)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  // Fibers
  ctx.lineWidth = 0.6;
  for (let i = 0; i < 260; i++) {
    const x = rnd() * size, y = rnd() * size, a = rnd() * Math.PI, l = 4 + rnd() * 14;
    ctx.strokeStyle = `rgba(110,80,45,${0.05 + rnd() * 0.07})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  // Specks
  for (let i = 0; i < 1400; i++) {
    const x = rnd() * size, y = rnd() * size;
    ctx.fillStyle = rnd() < 0.7 ? `rgba(90,66,40,${0.06 + rnd() * 0.12})` : `rgba(255,250,235,${0.08 + rnd() * 0.12})`;
    ctx.fillRect(x, y, rnd() < 0.85 ? 1 : 2, 1);
  }
  tex.refresh();
}
