import { mulberry32 } from '../game/rng';
import type { Rng } from '../game/types';
import { grainOut } from './grain';
import { INK } from './palette';
import { TAU, ctx2d, font, makeCanvas } from './util';

export type Pt = [number, number];

/** A single pencil pass, stored as data so it can be drawn progressively (intro sketch-in). */
export interface PencilStroke {
  pts: Pt[];
  width: number;
  alpha: number;
  color: string;
  len: number;
  /** 0..1 start offset used by the sketch-in intro. */
  delay: number;
}

export interface PencilOpts {
  color?: string;
  width: number;
  /** Wobble amplitude, in the same units as the points. */
  amp: number;
  /** Subdivision length, in the same units as the points. */
  step: number;
  alpha?: number;
  passes?: number;
  closed?: boolean;
  overshoot?: number;
  delay?: number;
}

export function polyLength(pts: Pt[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return len;
}

/** Subdivide a polyline and push points sideways with smooth noise — a hand-held pencil. */
export function wobble(points: Pt[], rng: Rng, amp: number, step: number): Pt[] {
  const out: Pt[] = [];
  let off = (rng() - 0.5) * amp;
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1e-6;
    const nx = -dy / len;
    const ny = dx / len;
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push([x1 + dx * t + nx * off, y1 + dy * t + ny * off]);
      off = off * 0.6 + (rng() - 0.5) * amp;
    }
  }
  const [lx, ly] = points[points.length - 1];
  out.push([lx, ly]);
  return out;
}

function extendEnds(pts: Pt[], a: number, b: number): Pt[] {
  if (pts.length < 2) return pts;
  const out = pts.map((p) => [p[0], p[1]] as Pt);
  const [x0, y0] = out[0];
  const [x1, y1] = out[1];
  const l0 = Math.hypot(x0 - x1, y0 - y1) || 1;
  out[0] = [x0 + ((x0 - x1) / l0) * a, y0 + ((y0 - y1) / l0) * a];
  const n = out.length;
  const [xa, ya] = out[n - 2];
  const [xb, yb] = out[n - 1];
  const l1 = Math.hypot(xb - xa, yb - ya) || 1;
  out[n - 1] = [xb + ((xb - xa) / l1) * b, yb + ((yb - ya) / l1) * b];
  return out;
}

/** Build 1–3 overlapping pencil passes for a polyline. */
export function pencilStrokes(points: Pt[], rng: Rng, o: PencilOpts): PencilStroke[] {
  const passes = o.passes ?? 2;
  const out: PencilStroke[] = [];
  for (let p = 0; p < passes; p++) {
    let pts: Pt[] = points.map(([x, y]) => [x + (rng() - 0.5) * o.amp * 0.8, y + (rng() - 0.5) * o.amp * 0.8]);
    if (o.closed) pts.push([pts[0][0] + (rng() - 0.5) * o.amp, pts[0][1] + (rng() - 0.5) * o.amp]);
    else if (o.overshoot) pts = extendEnds(pts, o.overshoot * (0.2 + rng()), o.overshoot * (0.2 + rng()));
    const w = wobble(pts, rng, o.amp, o.step);
    out.push({
      pts: w,
      width: o.width * (p === 0 ? 1 : 0.72),
      alpha: (o.alpha ?? 0.9) * (p === 0 ? 0.78 : 0.42),
      color: o.color ?? INK,
      len: polyLength(w),
      delay: o.delay ?? 0,
    });
  }
  return out;
}

/** Smooth path through points using midpoint quadratics. */
export function traceSmooth(ctx: CanvasRenderingContext2D | Path2D, pts: Pt[]): void {
  if (pts.length === 0) return;
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2) {
    ctx.lineTo(pts[1][0], pts[1][1]);
    return;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
}

export function drawStroke(ctx: CanvasRenderingContext2D, s: PencilStroke, progress = 1): void {
  if (progress <= 0 || s.pts.length < 2) return;
  ctx.save();
  ctx.globalAlpha *= s.alpha;
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (progress < 1) {
    ctx.setLineDash([s.len, s.len + 1]);
    ctx.lineDashOffset = s.len * (1 - progress);
  }
  ctx.beginPath();
  traceSmooth(ctx, s.pts);
  ctx.stroke();
  ctx.restore();
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: PencilStroke[], progress = 1): void {
  for (const s of strokes) drawStroke(ctx, s, progress);
}

/** Points of a sketchy ellipse that overshoots its start a little, like a quick hand-drawn loop. */
export function ellipsePts(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rng: Rng,
  sweep = TAU + 0.45,
  n = 30,
  start = rng() * TAU,
): Pt[] {
  const pts: Pt[] = [];
  let dr = 0;
  for (let i = 0; i <= n; i++) {
    const a = start + (sweep * i) / n;
    dr = dr * 0.7 + (rng() - 0.5) * 0.05;
    const k = 1 + dr + (i / n) * 0.05;
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return pts;
}

/** Zig-zag crayon strokes that cover a box at a given angle (clip to your shape before drawing). */
export function zigzag(x: number, y: number, w: number, h: number, angle: number, spacing: number, rng: Rng): Pt[][] {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const nx = -uy;
  const ny = ux;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const half = Math.hypot(w, h) / 2;
  const strokes: Pt[][] = [];
  let cur: Pt[] = [];
  let side = 1;
  for (let k = -half - spacing; k <= half + spacing; k += spacing / 2) {
    const reach = half * (0.86 + rng() * 0.3);
    const along = side * reach;
    const off = k + (rng() - 0.5) * spacing * 0.35;
    cur.push([cx + ux * along + nx * off, cy + uy * along + ny * off]);
    side = -side;
    if (cur.length >= 16) {
      strokes.push(cur);
      cur = [cur[cur.length - 1]];
    }
  }
  if (cur.length > 1) strokes.push(cur);
  return strokes;
}

export function drawScribble(
  ctx: CanvasRenderingContext2D,
  strokes: Pt[][],
  color: string,
  width: number,
  alpha: number,
  count = strokes.length,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha *= alpha;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < Math.min(count, strokes.length); i++) {
    const s = strokes[i];
    ctx.beginPath();
    ctx.moveTo(s[0][0], s[0][1]);
    for (let j = 1; j < s.length; j++) ctx.lineTo(s[j][0], s[j][1]);
    ctx.stroke();
  }
  ctx.restore();
}

export interface CrayonOpts {
  base?: number;
  density?: number;
  angle?: number;
  alpha?: number;
}

/**
 * Crayon-fill an arbitrary shape: soft base wash + two scribble passes, clipped to `shape`.
 * `bbox` is the box to cover; `unit` is a size reference that sets stroke spacing.
 */
export function crayonFill(
  ctx: CanvasRenderingContext2D,
  shape: (c: CanvasRenderingContext2D) => void,
  bbox: { x: number; y: number; w: number; h: number },
  color: string,
  rng: Rng,
  unit: number,
  o: CrayonOpts = {},
): void {
  ctx.save();
  ctx.beginPath();
  shape(ctx);
  ctx.clip();
  const a = o.alpha ?? 1;
  ctx.globalAlpha = (o.base ?? 0.32) * a;
  ctx.fillStyle = color;
  ctx.fillRect(bbox.x - 1, bbox.y - 1, bbox.w + 2, bbox.h + 2);
  ctx.globalAlpha = 1;
  const sp = unit * (o.density ?? 0.12);
  const ang = o.angle ?? -0.75 + (rng() - 0.5) * 0.4;
  drawScribble(ctx, zigzag(bbox.x, bbox.y, bbox.w, bbox.h, ang, sp, rng), color, sp * 1.15, 0.6 * a);
  drawScribble(ctx, zigzag(bbox.x, bbox.y, bbox.w, bbox.h, ang + 1.45, sp * 1.9, rng), color, sp * 0.5, 0.28 * a);
  ctx.restore();
}

/** Pre-render one crayon-filled square tile (device pixels). Reused for every square of that color. */
export function makeTile(px: number, color: string, seed: number, strength = 1): HTMLCanvasElement {
  const size = Math.max(4, Math.round(px));
  const c = makeCanvas(size, size);
  const ctx = ctx2d(c);
  const rng = mulberry32(seed);
  crayonFill(ctx, (g) => g.rect(0, 0, size, size), { x: 0, y: 0, w: size, h: size }, color, rng, size, {
    base: 0.36 * strength,
    density: 0.13,
    alpha: strength,
  });
  grainOut(ctx, size, size, 0.3);
  return c;
}

/**
 * Immediate-mode sketching helper for doodles and UI art, in CSS pixels.
 * Every mark is seeded, so redrawing (e.g. on resize) reproduces the same drawing.
 */
export class Sketch {
  constructor(
    public ctx: CanvasRenderingContext2D,
    public rng: Rng,
    /** Base line width in px. */
    public lw: number,
  ) {}

  line(pts: Pt[], o: Partial<PencilOpts> = {}): void {
    drawStrokes(
      this.ctx,
      pencilStrokes(pts, this.rng, {
        width: this.lw,
        amp: this.lw * 0.9,
        step: Math.max(4, this.lw * 5),
        overshoot: this.lw * 1.2,
        ...o,
      }),
    );
  }

  poly(pts: Pt[], o: Partial<PencilOpts> = {}): void {
    this.line(pts, { closed: true, overshoot: 0, ...o });
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, o: Partial<PencilOpts> = {}): void {
    const passes = o.passes ?? 2;
    for (let p = 0; p < passes; p++) {
      const pts = ellipsePts(cx, cy, rx, ry, this.rng, TAU + 0.3 + this.rng() * 0.3, Math.max(14, Math.round((rx + ry) / 3)));
      drawStroke(this.ctx, {
        pts,
        width: (o.width ?? this.lw) * (p === 0 ? 1 : 0.7),
        alpha: (o.alpha ?? 0.9) * (p === 0 ? 0.78 : 0.4),
        color: o.color ?? INK,
        len: polyLength(pts),
        delay: 0,
      });
    }
  }

  /** Crayon fill a polygon, or a path callback with an explicit box to cover. */
  fill(
    shape: Pt[] | ((c: CanvasRenderingContext2D) => void),
    color: string,
    o: CrayonOpts & { unit?: number; box?: { x: number; y: number; w: number; h: number } } = {},
  ): void {
    let pathFn: (c: CanvasRenderingContext2D) => void;
    let box: { x: number; y: number; w: number; h: number };
    if (typeof shape === 'function') {
      if (!o.box) throw new Error('Sketch.fill: a path callback needs a box.');
      pathFn = shape;
      box = o.box;
    } else {
      pathFn = (c) => {
        c.moveTo(shape[0][0], shape[0][1]);
        for (let i = 1; i < shape.length; i++) c.lineTo(shape[i][0], shape[i][1]);
        c.closePath();
      };
      box = boundsOf(shape);
    }
    crayonFill(this.ctx, pathFn, box, color, this.rng, o.unit ?? Math.max(box.w, box.h, 8), o);
  }

  /** Flat translucent fill (for paper-white areas that should hide what's behind). */
  wash(shape: Pt[] | ((c: CanvasRenderingContext2D) => void), color: string, alpha = 1): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    if (typeof shape === 'function') shape(ctx);
    else {
      ctx.moveTo(shape[0][0], shape[0][1]);
      for (let i = 1; i < shape.length; i++) ctx.lineTo(shape[i][0], shape[i][1]);
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  }

  hatch(shape: Pt[], angle: number, spacing: number, color = INK, alpha = 0.25): void {
    const ctx = this.ctx;
    const b = boundsOf(shape);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(shape[0][0], shape[0][1]);
    for (let i = 1; i < shape.length; i++) ctx.lineTo(shape[i][0], shape[i][1]);
    ctx.closePath();
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.globalAlpha *= alpha;
    ctx.lineWidth = this.lw * 0.7;
    ctx.lineCap = 'round';
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const half = Math.hypot(b.w, b.h) / 2 + spacing;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    for (let k = -half; k <= half; k += spacing) {
      const j = (this.rng() - 0.5) * spacing * 0.3;
      ctx.beginPath();
      ctx.moveTo(cx - uy * (k + j) - ux * half, cy + ux * (k + j) - uy * half);
      ctx.lineTo(cx - uy * (k + j) + ux * half, cy + ux * (k + j) + uy * half);
      ctx.stroke();
    }
    ctx.restore();
  }

  dot(x: number, y: number, r: number, color = INK, alpha = 1): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, r * (0.85 + this.rng() * 0.3), r * (0.85 + this.rng() * 0.3), this.rng() * TAU, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  text(str: string, x: number, y: number, px: number, color = INK, rot = 0): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.font = font(px);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha *= 0.9;
    ctx.fillText(str, 0, 0);
    ctx.restore();
  }
}

export function boundsOf(pts: Pt[]): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Five-point star polygon. */
export function starPts(cx: number, cy: number, r: number, inner = 0.45, rot = -Math.PI / 2): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * inner;
    const a = rot + (i * Math.PI) / 5;
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return pts;
}
