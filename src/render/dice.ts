import { mulberry32 } from '../game/rng';
import { ACCENT, INK, SHEET_WHITE } from './palette';
import { type Pt, ellipsePts, polyLength, traceSmooth } from './pencil';
import { TAU, font } from './util';

const PIPS: Record<number, Pt[]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** A hand-drawn die centered on (0,0); `s` is its edge length in current units. */
export function drawDie(ctx: CanvasRenderingContext2D, s: number, face: number, tint: string): void {
  const h = s / 2;
  const r = s * 0.2;
  ctx.save();
  // Soft paper-white body with a slight tint of the player color in the shading.
  roundRect(ctx, -h, -h, s, s, r);
  const g = ctx.createLinearGradient(-h, -h, h, h);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.6, SHEET_WHITE);
  g.addColorStop(1, tint);
  ctx.fillStyle = g;
  ctx.fill();
  // Hatch shading along the bottom-right edges.
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = INK;
  ctx.globalAlpha = 0.14;
  ctx.lineWidth = s * 0.025;
  for (let k = 0; k < 6; k++) {
    const o = h - s * 0.05 - k * s * 0.045;
    ctx.beginPath();
    ctx.moveTo(o, h + 0.02 * s);
    ctx.lineTo(h + 0.02 * s, o);
    ctx.stroke();
  }
  ctx.restore();
  // Pencil outline: two passes.
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = s * 0.055;
  roundRect(ctx, -h, -h, s, s, r);
  ctx.stroke();
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = s * 0.035;
  roundRect(ctx, -h + s * 0.015, -h - s * 0.01, s, s * 1.01, r);
  ctx.stroke();
  // Not rolled yet: a pencilled question mark instead of pips.
  if (face < 1 || face > 6) {
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(Math.round(s * 0.66));
    ctx.fillText('?', 0, s * 0.03);
    ctx.restore();
    return;
  }
  // Pips.
  ctx.globalAlpha = 1;
  const pipR = s * 0.085;
  const step = s * 0.26;
  for (const [px, py] of PIPS[face] ?? PIPS[1]) {
    ctx.fillStyle = face === 1 ? ACCENT : INK;
    ctx.beginPath();
    ctx.ellipse(px * step, py * step, pipR * (face === 1 ? 1.35 : 1), pipR * (face === 1 ? 1.35 : 1), 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.arc(px * step - pipR * 0.3, py * step - pipR * 0.3, pipR * 0.32, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export interface CirclePath {
  pts: Pt[];
  len: number;
}

/** The red-pencil ring that circles a dice result. */
export function makeResultCircle(seed: number, rx: number, ry: number): CirclePath {
  const rng = mulberry32(seed);
  const pts = ellipsePts(0, 0, rx, ry, rng, TAU + 0.55, 32, -2.2 + rng() * 0.6);
  return { pts, len: polyLength(pts) };
}

export function drawResultCircle(ctx: CanvasRenderingContext2D, c: CirclePath, progress: number, width: number, color = ACCENT): void {
  if (progress <= 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [w, a, dx] of [
    [width, 0.85, 0],
    [width * 0.6, 0.45, width * 0.4],
  ] as const) {
    ctx.globalAlpha = a;
    ctx.lineWidth = w;
    ctx.setLineDash([c.len, c.len + 1]);
    ctx.lineDashOffset = c.len * (1 - progress);
    ctx.beginPath();
    ctx.save();
    ctx.translate(dx, -dx * 0.5);
    traceSmooth(ctx, c.pts);
    ctx.restore();
    ctx.stroke();
  }
  ctx.restore();
}

/** Short curved scribbles trailing a tumbling die. */
export function drawMotionLines(ctx: CanvasRenderingContext2D, trail: Pt[], s: number, alpha: number): void {
  if (trail.length < 3 || alpha <= 0) return;
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  ctx.lineWidth = s * 0.05;
  const last = trail[trail.length - 1];
  const prev = trail[Math.max(0, trail.length - 4)];
  const dx = last[0] - prev[0];
  const dy = last[1] - prev[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  for (let k = -1; k <= 1; k++) {
    ctx.globalAlpha = alpha * (k === 0 ? 0.55 : 0.35);
    ctx.beginPath();
    let first = true;
    for (let i = Math.max(0, trail.length - 7); i < trail.length - 1; i++) {
      const [x, y] = trail[i];
      const off = k * s * 0.32 + Math.sin(i * 1.7 + k) * s * 0.04;
      const px = x + nx * off - (dx / len) * s * 0.55;
      const py = y + ny * off - (dy / len) * s * 0.55;
      if (first) {
        ctx.moveTo(px, py);
        first = false;
      } else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** A hand-drawn loop around a whole yard (rounded square), used to show whose turn it is. */
export function makeLoopSquare(seed: number, half: number): CirclePath {
  const rng = mulberry32(seed);
  const pts: Pt[] = [];
  const start = -2.4 + rng() * 0.5;
  const sweep = TAU + 0.45;
  const n = 76;
  let dr = 0;
  for (let i = 0; i <= n; i++) {
    const a = start + (sweep * i) / n;
    const c = Math.abs(Math.cos(a));
    const s = Math.abs(Math.sin(a));
    const r = half / Math.pow(Math.pow(c, 6) + Math.pow(s, 6), 1 / 6);
    dr = dr * 0.72 + (rng() - 0.5) * 0.03;
    const k = 1 + dr + (i / n) * 0.025;
    pts.push([Math.cos(a) * r * k, Math.sin(a) * r * k]);
  }
  return { pts, len: polyLength(pts) };
}
