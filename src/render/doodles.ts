import { mulberry32 } from '../game/rng';
import { ACCENT, INK, PAPER, PLAYER_COLOR, PLAYER_LIGHT, SHEET_WHITE, mix } from './palette';
import { type Pt, Sketch, starPts } from './pencil';
import { type Rect, TAU, clamp, font } from './util';

export type DoodleKind = 'compass' | 'plane' | 'balloon' | 'kite' | 'sailboat' | 'lighthouse' | 'turtle';

export interface Doodle {
  kind: DoodleKind;
  x: number;
  y: number;
  w: number;
  h: number;
  seed: number;
}

export interface Sprinkle {
  kind: 'star' | 'twinkle' | 'cloud';
  x: number;
  y: number;
  s: number;
  seed: number;
  filled: boolean;
}

export interface DoodlePlan {
  doodles: Doodle[];
  sprinkles: Sprinkle[];
}

interface Spec {
  aspect: number;
  maxH: number;
  minH: number;
  grounded: boolean;
}

const SPECS: Record<DoodleKind, Spec> = {
  compass: { aspect: 1, maxH: 150, minH: 56, grounded: false },
  lighthouse: { aspect: 0.6, maxH: 215, minH: 82, grounded: true },
  balloon: { aspect: 0.72, maxH: 165, minH: 62, grounded: false },
  turtle: { aspect: 1.4, maxH: 96, minH: 40, grounded: true },
  plane: { aspect: 1.8, maxH: 104, minH: 40, grounded: false },
  sailboat: { aspect: 1.15, maxH: 116, minH: 46, grounded: true },
  kite: { aspect: 0.6, maxH: 185, minH: 70, grounded: false },
};

const ORDER: DoodleKind[] = ['compass', 'lighthouse', 'balloon', 'turtle', 'plane', 'sailboat', 'kite'];

/** Greedy placement of the doodles into the free paper regions around the board. */
export function planDoodles(regions: Rect[], scale: number, seed: number): DoodlePlan {
  const rng = mulberry32(seed);
  const pad = 6;
  const gap = 10 * scale;
  let free: Rect[] = regions.filter((r) => r.w > 24 && r.h > 24).map((r) => ({ ...r }));
  const doodles: Doodle[] = [];

  for (const kind of ORDER) {
    const spec = SPECS[kind];
    const maxH = spec.maxH * scale;
    const minH = Math.max(34, spec.minH * Math.min(1, scale));
    let bestIdx = -1;
    let bestH = 0;
    free.forEach((r, i) => {
      const h = Math.min(r.h - 2 * pad, (r.w - 2 * pad) / spec.aspect, maxH);
      if (h < minH) return;
      if (h > bestH + 6 || (Math.abs(h - bestH) <= 6 && bestIdx >= 0 && r.w * r.h > free[bestIdx].w * free[bestIdx].h)) {
        bestIdx = i;
        bestH = h;
      }
    });
    if (bestIdx < 0) continue;
    const r = free[bestIdx];
    const h = bestH;
    const w = h * spec.aspect;
    let x: number;
    let y: number;
    if (r.h >= r.w) {
      x = r.x + (r.w - w) / 2 + (rng() - 0.5) * (r.w - w - 2 * pad) * 0.6;
      if (spec.grounded) {
        y = r.y + r.h - pad - h;
        free[bestIdx] = { x: r.x, y: r.y, w: r.w, h: y - gap - r.y };
      } else {
        y = r.y + pad;
        free[bestIdx] = { x: r.x, y: y + h + gap, w: r.w, h: r.y + r.h - (y + h + gap) };
      }
    } else {
      x = r.x + pad;
      const slack = r.h - 2 * pad - h;
      y = spec.grounded ? r.y + r.h - pad - h : r.y + pad + slack * (0.15 + rng() * 0.35);
      free[bestIdx] = { x: x + w + gap, y: r.y, w: r.x + r.w - (x + w + gap), h: r.h };
    }
    doodles.push({ kind, x, y, w, h, seed: Math.floor(rng() * 1e9) });
    free = free.filter((f) => f.w > 18 && f.h > 18);
  }

  // Sprinkle small stars and clouds into whatever paper is left.
  const sprinkles: Sprinkle[] = [];
  const taken: Rect[] = doodles.map((d) => ({ x: d.x - 4, y: d.y - 4, w: d.w + 8, h: d.h + 8 }));
  for (const r of free) {
    const area = r.w * r.h;
    const count = Math.min(5, Math.floor(area / (7000 * scale * scale)));
    for (let i = 0, tries = 0; i < count && tries < 40; tries++) {
      const cloudOk = r.w > 70 * scale && r.h > 38 * scale && rng() < 0.4;
      const s = cloudOk ? (26 + rng() * 18) * scale : (7 + rng() * 7) * scale;
      const bw = cloudOk ? s * 2.4 : s * 2;
      const bh = cloudOk ? s * 1.3 : s * 2;
      const x = r.x + bw / 2 + rng() * Math.max(0, r.w - bw);
      const y = r.y + bh / 2 + rng() * Math.max(0, r.h - bh);
      const box = { x: x - bw / 2, y: y - bh / 2, w: bw, h: bh };
      if (taken.some((t) => overlaps(t, box))) continue;
      taken.push(box);
      sprinkles.push({
        kind: cloudOk ? 'cloud' : rng() < 0.55 ? 'star' : 'twinkle',
        x,
        y,
        s,
        seed: Math.floor(rng() * 1e9),
        filled: rng() < 0.45,
      });
      i++;
    }
  }
  return { doodles, sprinkles };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Static doodles — drawn once into the paper layer (CSS px; ctx already scaled by dpr). */
export function drawDoodles(ctx: CanvasRenderingContext2D, plan: DoodlePlan): void {
  for (const s of plan.sprinkles) drawSprinkle(ctx, s);
  for (const d of plan.doodles) {
    const rng = mulberry32(d.seed);
    const S = new Sketch(ctx, rng, clamp(d.h * 0.011, 1, 2.1));
    ctx.save();
    switch (d.kind) {
      case 'compass':
        compass(S, d);
        break;
      case 'plane':
        planeLoop(S, d);
        break;
      case 'balloon':
        balloon(S, d);
        break;
      case 'kite':
        kite(S, d);
        break;
      case 'sailboat':
        sailboat(S, d);
        break;
      case 'lighthouse':
        lighthouse(S, d);
        break;
      case 'turtle':
        turtle(S, d);
        break;
    }
    ctx.restore();
  }
}

/** Live parts: the lighthouse beam sweeps and the paper plane drifts along its loop. */
export function drawDoodlesLive(ctx: CanvasRenderingContext2D, plan: DoodlePlan, timeMs: number, full: boolean): void {
  for (const d of plan.doodles) {
    if (d.kind === 'lighthouse') lighthouseBeam(ctx, d, timeMs, full);
    else if (d.kind === 'plane') paperPlane(ctx, d, timeMs, full);
  }
}

/* ---------------------------------------------------------------- pieces */

function circlePts(cx: number, cy: number, r: number, n = 40): Pt[] {
  return Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * TAU) * r, cy + Math.sin((i / n) * TAU) * r] as Pt);
}

function compass(S: Sketch, d: Doodle) {
  const cx = d.x + d.w / 2;
  const cy = d.y + d.h / 2;
  const R = Math.min(d.w, d.h) * 0.34;
  S.wash(circlePts(cx, cy, R * 1.02), SHEET_WHITE, 0.6);
  S.ellipse(cx, cy, R, R);
  S.ellipse(cx, cy, R * 0.82, R * 0.82, { width: S.lw * 0.7, alpha: 0.55 });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const r0 = i % 3 === 0 ? R * 0.84 : R * 0.9;
    S.line(
      [
        [cx + Math.cos(a) * r0, cy + Math.sin(a) * r0],
        [cx + Math.cos(a) * R * 0.97, cy + Math.sin(a) * R * 0.97],
      ],
      { passes: 1, width: S.lw * 0.6, alpha: 0.6, overshoot: 0 },
    );
  }
  const point = (a: number, len: number, half: number): [Pt, Pt, Pt] => [
    [cx + Math.cos(a) * len, cy + Math.sin(a) * len],
    [cx + Math.cos(a - Math.PI / 2) * half, cy + Math.sin(a - Math.PI / 2) * half],
    [cx + Math.cos(a + Math.PI / 2) * half, cy + Math.sin(a + Math.PI / 2) * half],
  ];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const [tip, l, r] = point(a, R * 0.64, R * 0.12);
    const pts: Pt[] = [[cx, cy], l, tip, r];
    S.fill(pts, PLAYER_LIGHT.blue, { base: 0.5 });
    S.poly(pts, { width: S.lw * 0.8 });
  }
  for (let i = 0; i < 4; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 2;
    const [tip, l, r] = point(a, R * 1.03, R * 0.17);
    S.wash([[cx, cy], r, tip], SHEET_WHITE, 0.95);
    S.fill([[cx, cy], l, tip], i === 0 ? ACCENT : PLAYER_COLOR.red, { base: 0.5 });
    S.poly([[cx, cy], l, tip, r]);
    S.line([[cx, cy], tip], { passes: 1, width: S.lw * 0.6, alpha: 0.6 });
  }
  S.wash(circlePts(cx, cy, R * 0.09, 16), PLAYER_COLOR.yellow);
  S.ellipse(cx, cy, R * 0.09, R * 0.09, { width: S.lw * 0.8 });
  const fs = Math.max(10, R * 0.3);
  S.text('U', cx, cy - R * 1.24, fs, ACCENT);
  S.text('T', cx + R * 1.24, cy, fs);
  S.text('S', cx, cy + R * 1.24, fs);
  S.text('B', cx - R * 1.24, cy, fs);
}

/** Figure-eight loop the paper plane follows. */
function planeLoopPoint(d: Doodle, t: number): Pt {
  const cx = d.x + d.w / 2;
  const cy = d.y + d.h / 2;
  const s = Math.sin(t);
  const c = Math.cos(t);
  const den = 1 + s * s;
  return [cx + (d.w * 0.42 * c) / den, cy + (d.h * 1.0 * s * c) / den];
}

function planeLoop(S: Sketch, d: Doodle) {
  const n = 64;
  for (let i = 0; i < n; i++) {
    if (S.rng() < 0.08) continue;
    const [x, y] = planeLoopPoint(d, (i / n) * TAU);
    S.dot(x, y, S.lw * 0.8, INK, 0.5);
  }
}

function paperPlane(ctx: CanvasRenderingContext2D, d: Doodle, timeMs: number, full: boolean) {
  const t = full ? timeMs * 0.00042 : 0.6;
  const [x, y] = planeLoopPoint(d, t);
  const [x2, y2] = planeLoopPoint(d, t + 0.02);
  const ang = Math.atan2(y2 - y, x2 - x);
  const L = d.h * 0.46;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1, L * 0.045);
  // Lower fold.
  ctx.beginPath();
  ctx.moveTo(L * 0.5, 0);
  ctx.lineTo(-L * 0.24, L * 0.03);
  ctx.lineTo(-L * 0.42, L * 0.27);
  ctx.closePath();
  ctx.fillStyle = mix(PAPER, INK, 0.12);
  ctx.fill();
  ctx.stroke();
  // Wing.
  ctx.beginPath();
  ctx.moveTo(L * 0.5, 0);
  ctx.lineTo(-L * 0.5, -L * 0.36);
  ctx.lineTo(-L * 0.24, L * 0.03);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.stroke();
  ctx.globalAlpha = 0.55;
  ctx.lineWidth *= 0.7;
  ctx.beginPath();
  ctx.moveTo(L * 0.42, -0.01 * L);
  ctx.lineTo(-L * 0.36, -L * 0.15);
  ctx.stroke();
  ctx.restore();
}

function balloonShape(cx: number, cy0: number, R: number): Pt[] {
  const pts: Pt[] = [];
  const lim = Math.PI - 0.42;
  for (let i = 0; i <= 40; i++) {
    const th = -lim + (2 * lim * i) / 40;
    const down = Math.max(0, -Math.cos(th));
    const xs = Math.sin(th) * (1 - 0.62 * Math.pow(down, 1.6));
    const ys = -Math.cos(th) * (1 + 0.3 * down);
    pts.push([cx + R * xs, cy0 + R * ys]);
  }
  return pts;
}

function balloon(S: Sketch, d: Doodle) {
  const ctx = S.ctx;
  const cx = d.x + d.w / 2;
  const R = d.w * 0.44;
  const cy0 = d.y + R * 1.02;
  const env = balloonShape(cx, cy0, R);
  const neckL = env[env.length - 1];
  const neckR = env[0];
  const bottom = Math.max(neckL[1], neckR[1]);
  ctx.save();
  ctx.beginPath();
  env.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.clip();
  const colors = [PLAYER_COLOR.red, SHEET_WHITE, PLAYER_COLOR.yellow, SHEET_WHITE, PLAYER_COLOR.red];
  for (let i = 0; i < 5; i++) {
    const a = (i - 2.5) / 2.5;
    const b = (i - 1.5) / 2.5;
    const band: Pt[] = [
      [cx + R * 1.5 * a, cy0 - R * 1.2],
      [cx + R * 1.5 * b, cy0 - R * 1.2],
      [cx + R * 0.32 * b, bottom + 2],
      [cx + R * 0.32 * a, bottom + 2],
    ];
    if (colors[i] === SHEET_WHITE) S.wash(band, SHEET_WHITE, 0.9);
    else S.fill(band, colors[i], { base: 0.45, unit: R * 1.2 });
  }
  ctx.restore();
  // Gore lines.
  for (const k of [-0.5, 0, 0.5]) {
    const pts: Pt[] = [];
    for (let i = 0; i <= 10; i++) {
      const f = i / 10;
      const y = cy0 - R + f * (bottom - (cy0 - R));
      const bulge = Math.sin(f * Math.PI * 0.95) * R * 0.95 + R * 0.12 * (1 - f);
      pts.push([cx + k * bulge * 1.15, y]);
    }
    S.line(pts, { passes: 1, width: S.lw * 0.7, alpha: 0.55, overshoot: 0 });
  }
  S.poly(env);
  // Ropes and basket.
  const bw = R * 0.52;
  const bh = R * 0.4;
  const by = bottom + R * 0.36;
  S.line([neckL, [cx - bw / 2 + 2, by]], { passes: 1, width: S.lw * 0.7 });
  S.line([neckR, [cx + bw / 2 - 2, by]], { passes: 1, width: S.lw * 0.7 });
  const basket: Pt[] = [
    [cx - bw / 2, by],
    [cx + bw / 2, by],
    [cx + bw * 0.42, by + bh],
    [cx - bw * 0.42, by + bh],
  ];
  S.fill(basket, '#B98A5C', { base: 0.5 });
  S.hatch(basket, 0.9, Math.max(3, bh * 0.22), INK, 0.3);
  S.poly(basket);
  S.line([[cx - bw / 2, by + bh * 0.3], [cx + bw / 2, by + bh * 0.3]], { passes: 1, width: S.lw * 0.7, alpha: 0.6 });
}

function kite(S: Sketch, d: Doodle) {
  const cx = d.x + d.w * 0.52;
  const top: Pt = [cx + d.w * 0.04, d.y + d.h * 0.03];
  const left: Pt = [d.x + d.w * 0.12, d.y + d.h * 0.25];
  const right: Pt = [d.x + d.w * 0.9, d.y + d.h * 0.22];
  const bot: Pt = [cx - d.w * 0.04, d.y + d.h * 0.55];
  const mid: Pt = [cx, d.y + d.h * 0.235];
  S.fill([top, left, mid], PLAYER_COLOR.blue, { base: 0.5 });
  S.fill([top, right, mid], PLAYER_LIGHT.yellow, { base: 0.55 });
  S.fill([left, bot, mid], PLAYER_LIGHT.yellow, { base: 0.55 });
  S.fill([right, bot, mid], PLAYER_COLOR.blue, { base: 0.5 });
  S.poly([top, right, bot, left]);
  S.line([top, bot], { passes: 1, width: S.lw * 0.8, alpha: 0.7 });
  S.line([left, right], { passes: 1, width: S.lw * 0.8, alpha: 0.7 });
  // Wavy tail string with little bows.
  const pts: Pt[] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    pts.push([bot[0] - f * d.w * 0.25 + Math.sin(f * TAU * 1.6) * d.w * 0.12, bot[1] + f * (d.y + d.h * 0.98 - bot[1])]);
  }
  S.line(pts, { passes: 1, width: S.lw * 0.8 });
  for (const f of [0.28, 0.55, 0.82]) {
    const i = Math.round(f * n);
    const [x, y] = pts[i];
    const b = d.w * 0.075;
    const bow1: Pt[] = [[x, y], [x - b, y - b * 0.6], [x - b, y + b * 0.6]];
    const bow2: Pt[] = [[x, y], [x + b, y - b * 0.6], [x + b, y + b * 0.6]];
    S.fill(bow1, ACCENT, { base: 0.6 });
    S.fill(bow2, ACCENT, { base: 0.6 });
    S.poly(bow1, { width: S.lw * 0.7 });
    S.poly(bow2, { width: S.lw * 0.7 });
  }
}

function waves(S: Sketch, x0: number, x1: number, y: number, amp: number, count: number, color = PLAYER_COLOR.blue) {
  const pts: Pt[] = [];
  const steps = Math.max(8, Math.round((x1 - x0) / 5));
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    pts.push([x0 + f * (x1 - x0), y + Math.sin(f * TAU * count) * amp]);
  }
  S.line(pts, { color, width: S.lw * 1.1, alpha: 0.85, passes: 2 });
}

function sailboat(S: Sketch, d: Doodle) {
  const { x, y, w, h } = d;
  const cx = x + w * 0.5;
  const deck = y + h * 0.64;
  const hull: Pt[] = [
    [x + w * 0.14, deck],
    [x + w * 0.86, deck],
    [x + w * 0.72, y + h * 0.8],
    [x + w * 0.3, y + h * 0.8],
  ];
  const main: Pt[] = [
    [cx + w * 0.02, y + h * 0.1],
    [cx + w * 0.02, deck - h * 0.05],
    [cx + w * 0.33, deck - h * 0.06],
  ];
  const jib: Pt[] = [
    [cx - w * 0.02, y + h * 0.18],
    [cx - w * 0.02, deck - h * 0.06],
    [cx - w * 0.27, deck - h * 0.07],
  ];
  S.wash(main, SHEET_WHITE, 0.95);
  S.hatch(main, -0.6, Math.max(3, h * 0.05), PLAYER_COLOR.blue, 0.35);
  S.fill(jib, PLAYER_COLOR.red, { base: 0.45 });
  S.poly(main);
  S.poly(jib);
  S.line([[cx, deck], [cx, y + h * 0.06]], { width: S.lw * 1.1 });
  const flag: Pt[] = [
    [cx, y + h * 0.06],
    [cx + w * 0.1, y + h * 0.09],
    [cx, y + h * 0.12],
  ];
  S.fill(flag, ACCENT, { base: 0.6 });
  S.poly(flag, { width: S.lw * 0.8 });
  S.fill(hull, '#B98A5C', { base: 0.55 });
  S.poly(hull);
  S.line([[x + w * 0.2, deck + h * 0.05], [x + w * 0.8, deck + h * 0.05]], { passes: 1, width: S.lw * 0.6, alpha: 0.5 });
  waves(S, x + w * 0.04, x + w * 0.96, y + h * 0.83, h * 0.025, 4);
  waves(S, x + w * 0.16, x + w * 0.9, y + h * 0.92, h * 0.02, 3.5);
}

function lighthouseGeom(d: Doodle) {
  const cx = d.x + d.w * 0.5;
  return {
    cx,
    baseY: d.y + d.h * 0.86,
    galleryY: d.y + d.h * 0.31,
    lanternTop: d.y + d.h * 0.18,
    lamp: [cx, d.y + d.h * 0.245] as Pt,
    bw: d.w * 0.2,
    tw: d.w * 0.13,
  };
}

function lighthouse(S: Sketch, d: Doodle) {
  const g = lighthouseGeom(d);
  const { cx, baseY, galleryY, lanternTop, bw, tw } = g;
  const { x, y, w, h } = d;
  // Rocks.
  const rocks: Pt[] = [
    [x + w * 0.08, y + h * 0.97],
    [x + w * 0.14, y + h * 0.88],
    [x + w * 0.28, y + h * 0.84],
    [x + w * 0.45, y + h * 0.855],
    [x + w * 0.64, y + h * 0.84],
    [x + w * 0.8, y + h * 0.87],
    [x + w * 0.92, y + h * 0.97],
  ];
  S.fill(rocks, '#A99F92', { base: 0.5 });
  S.poly(rocks);
  // Tower with stripes.
  const tower: Pt[] = [
    [cx - bw, baseY],
    [cx - tw, galleryY],
    [cx + tw, galleryY],
    [cx + bw, baseY],
  ];
  S.wash(tower, SHEET_WHITE, 0.95);
  const ctx = S.ctx;
  ctx.save();
  ctx.beginPath();
  tower.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.clip();
  const bands = 3;
  const span = baseY - galleryY;
  for (let i = 0; i < bands; i++) {
    const y0 = galleryY + span * (0.12 + i * 0.3);
    const band: Pt[] = [
      [cx - bw * 1.2, y0],
      [cx + bw * 1.2, y0 - span * 0.03],
      [cx + bw * 1.2, y0 + span * 0.15],
      [cx - bw * 1.2, y0 + span * 0.15 + span * 0.03],
    ];
    S.fill(band, PLAYER_COLOR.red, { base: 0.5, unit: bw * 3 });
  }
  ctx.restore();
  S.poly(tower);
  // Door and window.
  const door: Pt[] = [
    [cx - bw * 0.25, baseY],
    [cx - bw * 0.25, baseY - h * 0.06],
    [cx, baseY - h * 0.08],
    [cx + bw * 0.25, baseY - h * 0.06],
    [cx + bw * 0.25, baseY],
  ];
  S.fill(door, '#8C6A4A', { base: 0.6 });
  S.poly(door, { width: S.lw * 0.8 });
  S.wash(
    [
      [cx - tw * 0.3, galleryY + span * 0.45],
      [cx + tw * 0.3, galleryY + span * 0.45],
      [cx + tw * 0.3, galleryY + span * 0.55],
      [cx - tw * 0.3, galleryY + span * 0.55],
    ],
    PLAYER_LIGHT.yellow,
  );
  // Gallery.
  const gw = bw * 1.05;
  S.line([[cx - gw, galleryY], [cx + gw, galleryY]], { width: S.lw * 1.3 });
  S.line([[cx - gw, galleryY - h * 0.035], [cx + gw, galleryY - h * 0.035]], { passes: 1, width: S.lw * 0.8 });
  for (let i = 0; i <= 6; i++) {
    const px = cx - gw + (i / 6) * gw * 2;
    S.line([[px, galleryY], [px, galleryY - h * 0.035]], { passes: 1, width: S.lw * 0.6, overshoot: 0 });
  }
  // Lantern room with warm glow.
  const lantern: Pt[] = [
    [cx - tw * 0.82, galleryY - h * 0.035],
    [cx - tw * 0.82, lanternTop],
    [cx + tw * 0.82, lanternTop],
    [cx + tw * 0.82, galleryY - h * 0.035],
  ];
  S.fill(lantern, PLAYER_COLOR.yellow, { base: 0.75 });
  S.poly(lantern);
  S.line([[cx, lanternTop], [cx, galleryY - h * 0.035]], { passes: 1, width: S.lw * 0.6, alpha: 0.6 });
  // Roof and finial.
  const roof: Pt[] = [
    [cx - tw * 1.05, lanternTop],
    [cx, y + h * 0.075],
    [cx + tw * 1.05, lanternTop],
  ];
  S.fill(roof, ACCENT, { base: 0.55 });
  S.poly(roof);
  S.ellipse(cx, y + h * 0.06, w * 0.022, w * 0.022, { width: S.lw * 0.8 });
  // Sea.
  waves(S, x, x + w * 0.32, y + h * 0.95, h * 0.01, 2.5);
  waves(S, x + w * 0.68, x + w, y + h * 0.955, h * 0.01, 2.5);
}

function lighthouseBeam(ctx: CanvasRenderingContext2D, d: Doodle, timeMs: number, full: boolean) {
  const g = lighthouseGeom(d);
  const [lx, ly] = g.lamp;
  // A rotating lamp seen from the side: the beam swings from one side to the other.
  const phase = full ? timeMs * 0.0007 : 1.2;
  const c = Math.cos(phase);
  const len = d.h * 0.95;
  ctx.save();
  for (const side of [-1, 1]) {
    const strength = Math.max(0, side * c);
    if (strength < 0.02) continue;
    const reach = len * (0.35 + 0.65 * strength);
    const spread = d.h * (0.07 + 0.05 * (1 - strength));
    const ex = lx + side * reach;
    const grad = ctx.createLinearGradient(lx, ly, ex, ly);
    grad.addColorStop(0, `rgba(235, 198, 92, ${0.5 * strength})`);
    grad.addColorStop(1, 'rgba(235, 198, 92, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(lx, ly - d.h * 0.012);
    ctx.lineTo(ex, ly - spread - d.h * 0.03);
    ctx.lineTo(ex, ly + spread - d.h * 0.03);
    ctx.lineTo(lx, ly + d.h * 0.012);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(74, 63, 53, ${0.22 * strength})`;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(lx, ly - d.h * 0.012);
    ctx.lineTo(ex * 0.98 + lx * 0.02, ly - spread - d.h * 0.03);
    ctx.moveTo(lx, ly + d.h * 0.012);
    ctx.lineTo(ex * 0.98 + lx * 0.02, ly + spread - d.h * 0.03);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Lamp glow pulses when the lamp faces us.
  const facing = Math.max(0, Math.sin(phase));
  const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, d.w * 0.32);
  glow.addColorStop(0, `rgba(255, 236, 170, ${0.35 + facing * 0.45})`);
  glow.addColorStop(1, 'rgba(255, 236, 170, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(lx - d.w * 0.35, ly - d.w * 0.35, d.w * 0.7, d.w * 0.7);
  ctx.restore();
}

function turtle(S: Sketch, d: Doodle) {
  const { x, y, w, h } = d;
  const ground = y + h * 0.94;
  const shellL = x + w * 0.16;
  const shellR = x + w * 0.7;
  const shellTop = y + h * 0.42;
  const shellBase = y + h * 0.8;
  const scx = (shellL + shellR) / 2;
  const legColor = mix(PLAYER_COLOR.green, '#FFFFFF', 0.15);
  // Legs.
  for (const lx of [shellL + w * 0.07, shellL + w * 0.2, shellR - w * 0.2, shellR - w * 0.07]) {
    const leg: Pt[] = [
      [lx - w * 0.035, shellBase - 2],
      [lx + w * 0.035, shellBase - 2],
      [lx + w * 0.04, ground],
      [lx - w * 0.045, ground],
    ];
    S.fill(leg, legColor, { base: 0.6 });
    S.poly(leg, { width: S.lw * 0.8 });
  }
  // Tail.
  const tail: Pt[] = [
    [shellL + 3, shellBase - h * 0.08],
    [shellL - w * 0.07, shellBase - h * 0.02],
    [shellL + 3, shellBase - h * 0.01],
  ];
  S.fill(tail, legColor, { base: 0.6 });
  S.poly(tail, { width: S.lw * 0.8 });
  // Head and neck.
  const hx = x + w * 0.83;
  const hy = y + h * 0.6;
  const hr = h * 0.12;
  S.wash(circlePts(hx, hy, hr), legColor);
  S.fill(circlePts(hx, hy, hr), PLAYER_COLOR.green, { base: 0.4 });
  S.ellipse(hx, hy, hr, hr);
  S.line([[shellR - 4, shellBase - h * 0.12], [hx - hr * 0.7, hy + hr * 0.5]], { width: S.lw * 0.9 });
  // Eye, smile, blush.
  S.dot(hx + hr * 0.3, hy - hr * 0.2, hr * 0.26, INK);
  S.dot(hx + hr * 0.22, hy - hr * 0.3, hr * 0.09, '#FFFFFF');
  S.line(
    [
      [hx + hr * 0.05, hy + hr * 0.35],
      [hx + hr * 0.35, hy + hr * 0.5],
      [hx + hr * 0.7, hy + hr * 0.3],
    ],
    { passes: 1, width: S.lw * 0.8, overshoot: 0 },
  );
  S.dot(hx - hr * 0.15, hy + hr * 0.2, hr * 0.18, '#E8836B', 0.4);
  // Shell dome.
  const dome: Pt[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI + (i / 24) * Math.PI;
    dome.push([scx + Math.cos(a) * (shellR - shellL) * 0.5, shellBase + Math.sin(a) * (shellBase - shellTop)]);
  }
  S.fill(dome, PLAYER_COLOR.green, { base: 0.5 });
  S.poly(dome);
  // Hexagon pattern.
  const hexR = (shellR - shellL) * 0.12;
  for (const [px, py] of [
    [scx, shellTop + (shellBase - shellTop) * 0.45],
    [scx - hexR * 1.9, shellTop + (shellBase - shellTop) * 0.62],
    [scx + hexR * 1.9, shellTop + (shellBase - shellTop) * 0.62],
  ] as Pt[]) {
    const hex: Pt[] = Array.from({ length: 6 }, (_, i) => [
      px + Math.cos((i / 6) * TAU) * hexR,
      py + Math.sin((i / 6) * TAU) * hexR * 0.8,
    ]);
    S.poly(hex, { width: S.lw * 0.7, alpha: 0.6 });
  }
  S.line([[shellL - 2, shellBase], [shellR + 2, shellBase]], { width: S.lw * 1.2 });
  // Potted plant on top.
  const potW = w * 0.15;
  const potH = h * 0.15;
  const potY = shellTop + 2;
  const pot: Pt[] = [
    [scx - potW / 2, potY - potH],
    [scx + potW / 2, potY - potH],
    [scx + potW * 0.36, potY],
    [scx - potW * 0.36, potY],
  ];
  S.fill(pot, '#C9754E', { base: 0.6 });
  S.poly(pot);
  S.line([[scx - potW * 0.55, potY - potH], [scx + potW * 0.55, potY - potH]], { width: S.lw * 1.2 });
  const stemTop: Pt = [scx + w * 0.005, potY - potH - h * 0.22];
  S.line([[scx, potY - potH], stemTop], { color: '#5E8A4E', width: S.lw });
  for (const [ang, len] of [
    [-2.4, 0.13],
    [-0.75, 0.12],
    [-1.9, 0.1],
  ] as const) {
    const bx = scx + (ang < -1.5 ? -1 : 1) * 1.5;
    const by = potY - potH - h * (ang === -1.9 ? 0.15 : 0.07);
    const L = h * len;
    const tip: Pt = [bx + Math.cos(ang) * L, by + Math.sin(ang) * L];
    const nx = -Math.sin(ang) * L * 0.32;
    const ny = Math.cos(ang) * L * 0.32;
    const mid: Pt = [(bx + tip[0]) / 2, (by + tip[1]) / 2];
    const leaf: Pt[] = [[bx, by], [mid[0] + nx, mid[1] + ny], tip, [mid[0] - nx, mid[1] - ny]];
    S.fill(leaf, '#86B36F', { base: 0.6 });
    S.poly(leaf, { width: S.lw * 0.7 });
  }
  S.wash(starPts(stemTop[0], stemTop[1], h * 0.05, 0.5), PLAYER_COLOR.yellow);
  S.poly(starPts(stemTop[0], stemTop[1], h * 0.05, 0.5), { width: S.lw * 0.7 });
  // Ground and grass.
  S.line([[x + w * 0.04, ground + 1], [x + w * 0.97, ground + 1]], { passes: 1, width: S.lw * 0.8, alpha: 0.6 });
  for (const gx of [x + w * 0.1, x + w * 0.93]) {
    S.line([[gx - 3, ground], [gx - 5, ground - h * 0.08]], { passes: 1, width: S.lw * 0.7, color: '#5E8A4E' });
    S.line([[gx, ground], [gx + 1, ground - h * 0.1]], { passes: 1, width: S.lw * 0.7, color: '#5E8A4E' });
    S.line([[gx + 3, ground], [gx + 6, ground - h * 0.07]], { passes: 1, width: S.lw * 0.7, color: '#5E8A4E' });
  }
}

export function drawSprinkle(ctx: CanvasRenderingContext2D, s: Sprinkle) {
  const rng = mulberry32(s.seed);
  const S = new Sketch(ctx, rng, clamp(s.s * 0.09, 0.9, 1.6));
  if (s.kind === 'star') {
    const pts = starPts(s.x, s.y, s.s, 0.46, -Math.PI / 2 + (rng() - 0.5) * 0.4);
    if (s.filled) S.fill(pts, PLAYER_COLOR.yellow, { base: 0.6 });
    S.poly(pts);
  } else if (s.kind === 'twinkle') {
    const r = s.s;
    const pts: Pt[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU - Math.PI / 2;
      const rr = i % 2 === 0 ? r : r * 0.28;
      pts.push([s.x + Math.cos(a) * rr, s.y + Math.sin(a) * rr]);
    }
    if (s.filled) S.wash(pts, PLAYER_LIGHT.yellow);
    S.poly(pts, { width: S.lw * 0.9 });
  } else {
    const w = s.s * 2.2;
    const base = s.y + s.s * 0.35;
    const bumps = [
      [s.x - w * 0.32, s.s * 0.36],
      [s.x - w * 0.08, s.s * 0.55],
      [s.x + w * 0.2, s.s * 0.42],
      [s.x + w * 0.38, s.s * 0.26],
    ];
    // Scalloped top: the upper envelope of the bump circles.
    const pts: Pt[] = [];
    const x0 = s.x - w * 0.5;
    const x1 = s.x + w * 0.5;
    const n = 28;
    for (let i = 0; i <= n; i++) {
      const px = x0 + ((x1 - x0) * i) / n;
      let py = base;
      for (const [bx, br] of bumps) {
        const dx = px - bx;
        if (Math.abs(dx) < br) py = Math.min(py, base - br * 0.55 - Math.sqrt(br * br - dx * dx));
      }
      pts.push([px, py]);
    }
    pts.push([x1 - w * 0.06, base + s.s * 0.08], [x0 + w * 0.08, base + s.s * 0.08]);
    S.wash(pts, '#FFFFFF', 0.8);
    S.hatch(pts, 0.25, Math.max(3, s.s * 0.18), PLAYER_COLOR.blue, 0.25);
    S.poly(pts, { width: S.lw * 0.9 });
  }
}

/** Font readiness matters for the compass letters; keep a cheap probe here. */
export const DOODLE_FONT_PROBE = font(16);
