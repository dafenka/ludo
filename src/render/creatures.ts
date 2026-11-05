import type { PlayerId } from '../game/types';
import { INK, PLAYER_COLOR, mix } from './palette';
import { TAU, clamp } from './util';

export type Species = 'fox' | 'frog' | 'chick' | 'octopus';
export type Mood = 'normal' | 'happy' | 'dizzy' | 'sad';

export const SPECIES: Readonly<Record<PlayerId, Species>> = {
  red: 'fox',
  green: 'frog',
  yellow: 'chick',
  blue: 'octopus',
};

export const CREATURE_NAME: Readonly<Record<PlayerId, string>> = {
  red: 'Rubah',
  green: 'Katak',
  yellow: 'Anak Ayam',
  blue: 'Gurita',
};

export interface Pose {
  /** Pupil direction, each component -1..1. */
  look: [number, number];
  /** 0 = open, 1 = closed. */
  blink: number;
  mood: Mood;
  /** Seconds, for wiggles (tentacles, dizzy stars). */
  t: number;
  /** 0..1 wing flap for the chick while hopping. */
  flap?: number;
}

export const DEFAULT_POSE: Pose = { look: [0, 0.2], blink: 0, mood: 'normal', t: 0 };

const PUPIL = '#2C241F';
const BLUSH = '#E8836B';
const OUTLINE = 0.034;

/**
 * Draw a creature centered on (0,0), `size` px wide. One function per species is reused
 * at every size and position so a character always looks identical.
 * The creature's feet sit at about y = +0.45 * size.
 */
export function drawCreature(ctx: CanvasRenderingContext2D, player: PlayerId, size: number, pose: Pose): void {
  ctx.save();
  ctx.scale(size, size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (SPECIES[player]) {
    case 'fox':
      drawFox(ctx, pose);
      break;
    case 'frog':
      drawFrog(ctx, pose);
      break;
    case 'chick':
      drawChick(ctx, pose);
      break;
    case 'octopus':
      drawOctopus(ctx, pose);
      break;
  }
  moodExtras(ctx, pose);
  ctx.restore();
}

/** Soft body shading: lit from the top-left. */
function bodyGradient(ctx: CanvasRenderingContext2D, base: string, cy = 0): CanvasGradient {
  const g = ctx.createRadialGradient(-0.14, cy - 0.2, 0.02, 0, cy, 0.62);
  g.addColorStop(0, mix(base, '#FFFFFF', 0.38));
  g.addColorStop(0.45, base);
  g.addColorStop(1, mix(base, INK, 0.28));
  return g;
}

/**
 * Fill a union of shapes with one pencil silhouette outline: stroke everything twice as
 * thick first, then fill on top so only the outer half of the outline remains.
 */
function silhouette(ctx: CanvasRenderingContext2D, shapes: Path2D[], fill: string | CanvasGradient, ow = OUTLINE) {
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = ow * 2.9;
  ctx.translate(0.007, 0.009);
  for (const s of shapes) ctx.stroke(s);
  ctx.translate(-0.007, -0.009);
  ctx.globalAlpha = 0.92;
  ctx.lineWidth = ow * 2;
  for (const s of shapes) ctx.stroke(s);
  ctx.globalAlpha = 1;
  ctx.fillStyle = fill;
  for (const s of shapes) ctx.fill(s);
  ctx.restore();
}

function ellipsePath(x: number, y: number, rx: number, ry: number, rot = 0): Path2D {
  const p = new Path2D();
  p.ellipse(x, y, rx, ry, rot, 0, TAU);
  return p;
}

function fillEllipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, alpha = 1, rot = 0) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function thinOutline(ctx: CanvasRenderingContext2D, path: Path2D, alpha = 0.55, w = 0.022) {
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.globalAlpha *= alpha;
  ctx.lineWidth = w;
  ctx.stroke(path);
  ctx.restore();
}

function highlight(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  fillEllipse(ctx, x, y, rx, ry, '#FFFFFF', 0.34, -0.55);
}

/** Big shiny eye: white, dark pupil, two highlights. Handles blink and moods. */
function eye(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, pose: Pose, side: -1 | 1) {
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  if (pose.mood === 'dizzy') {
    fillEllipse(ctx, x, y, r, r, '#FFFFFF');
    ctx.lineWidth = r * 0.16;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = r * 0.2;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    const spin = pose.t * 7 * side;
    for (let a = 0; a <= TAU * 2.2; a += 0.3) {
      const rr = (r * 0.82 * a) / (TAU * 2.2);
      const px = x + Math.cos(a + spin) * rr;
      const py = y + Math.sin(a + spin) * rr;
      if (a === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  } else if (pose.mood === 'happy') {
    ctx.lineWidth = r * 0.32;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.78, y + r * 0.25);
    ctx.quadraticCurveTo(x, y - r * 0.85, x + r * 0.78, y + r * 0.25);
    ctx.stroke();
  } else {
    const open = clamp(1 - pose.blink, 0, 1);
    if (open < 0.2) {
      ctx.lineWidth = r * 0.3;
      ctx.beginPath();
      ctx.moveTo(x - r * 0.78, y);
      ctx.quadraticCurveTo(x, y + r * 0.45, x + r * 0.78, y);
      ctx.stroke();
    } else {
      ctx.translate(x, y);
      ctx.scale(1, open);
      fillEllipse(ctx, 0, 0, r, r, '#FFFFFF');
      ctx.lineWidth = r * 0.16;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
      const lx = clamp(pose.look[0], -1, 1) * r * 0.32;
      const ly = clamp(pose.look[1], -1, 1) * r * 0.3 + (pose.mood === 'sad' ? r * 0.2 : 0);
      fillEllipse(ctx, lx, ly, r * 0.6, r * 0.62, PUPIL);
      fillEllipse(ctx, lx - r * 0.2, ly - r * 0.25, r * 0.24, r * 0.24, '#FFFFFF');
      fillEllipse(ctx, lx + r * 0.2, ly + r * 0.2, r * 0.1, r * 0.1, '#FFFFFF', 0.85);
    }
    if (pose.mood === 'sad') {
      ctx.lineWidth = r * 0.22;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      // Brows slant up towards the middle of the face.
      const bx = open < 0.2 ? x : 0;
      const by = open < 0.2 ? y : 0;
      ctx.moveTo(bx - side * r * 0.9, by - r * 1.3);
      ctx.lineTo(bx + side * r * 0.5, by - r * 1.75);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function blush(ctx: CanvasRenderingContext2D, x: number, y: number) {
  fillEllipse(ctx, -x, y, 0.062, 0.036, BLUSH, 0.45);
  fillEllipse(ctx, x, y, 0.062, 0.036, BLUSH, 0.45);
}

/** Mouth by mood. `w` is half-width. */
function mouth(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, pose: Pose, curve = 1) {
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.022;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (pose.mood === 'sad') {
    ctx.moveTo(x - w * 0.7, y + w * 0.35);
    ctx.quadraticCurveTo(x, y - w * 0.35, x + w * 0.7, y + w * 0.35);
    ctx.stroke();
  } else if (pose.mood === 'dizzy') {
    ctx.moveTo(x - w * 0.8, y);
    ctx.bezierCurveTo(x - w * 0.3, y - w * 0.4, x + w * 0.1, y + w * 0.4, x + w * 0.8, y);
    ctx.stroke();
  } else if (pose.mood === 'happy') {
    ctx.moveTo(x - w, y - w * 0.15);
    ctx.quadraticCurveTo(x, y + w * 1.15, x + w, y - w * 0.15);
    ctx.closePath();
    ctx.fillStyle = '#7A3B2E';
    ctx.fill();
    ctx.stroke();
    fillEllipse(ctx, x, y + w * 0.42, w * 0.42, w * 0.2, '#E98C7E');
  } else {
    ctx.moveTo(x - w, y);
    ctx.quadraticCurveTo(x, y + w * 0.75 * curve, x + w, y);
    ctx.stroke();
  }
  ctx.restore();
}

function moodExtras(ctx: CanvasRenderingContext2D, pose: Pose) {
  if (pose.mood === 'dizzy') {
    for (let i = 0; i < 3; i++) {
      const a = pose.t * 4 + (i * TAU) / 3;
      const x = Math.cos(a) * 0.34;
      const y = -0.52 + Math.sin(a) * 0.09;
      tinyStar(ctx, x, y, 0.065, i === 1 ? '#EBC65C' : '#FFFFFF');
    }
  } else if (pose.mood === 'sad') {
    const drop = (pose.t * 0.9) % 1;
    ctx.save();
    ctx.globalAlpha = 1 - drop;
    const x = -0.21;
    const y = 0.02 + drop * 0.18;
    ctx.fillStyle = '#9CC7E6';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.014;
    ctx.beginPath();
    ctx.moveTo(x, y - 0.06);
    ctx.quadraticCurveTo(x + 0.045, y + 0.01, x, y + 0.035);
    ctx.quadraticCurveTo(x - 0.045, y + 0.01, x, y - 0.06);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

export function tinyStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = r * 0.22;
  ctx.globalAlpha = 0.9;
  ctx.stroke();
  ctx.restore();
}

/* ------------------------------------------------------------------ fox */

function drawFox(ctx: CanvasRenderingContext2D, pose: Pose) {
  const base = PLAYER_COLOR.red;
  const dark = mix(base, INK, 0.3);
  // Feet behind the body.
  silhouette(ctx, [ellipsePath(-0.14, 0.41, 0.09, 0.052), ellipsePath(0.14, 0.41, 0.09, 0.052)], dark);

  const tail = new Path2D();
  tail.moveTo(0.18, 0.3);
  tail.bezierCurveTo(0.52, 0.38, 0.66, 0.08, 0.52, -0.18);
  tail.bezierCurveTo(0.45, -0.02, 0.36, 0.08, 0.22, 0.1);
  tail.closePath();

  const earL = new Path2D();
  earL.moveTo(-0.34, -0.08);
  earL.quadraticCurveTo(-0.37, -0.4, -0.27, -0.5);
  earL.quadraticCurveTo(-0.15, -0.38, -0.05, -0.3);
  earL.closePath();
  const earR = new Path2D();
  earR.moveTo(0.34, -0.08);
  earR.quadraticCurveTo(0.37, -0.4, 0.27, -0.5);
  earR.quadraticCurveTo(0.15, -0.38, 0.05, -0.3);
  earR.closePath();

  const body = ellipsePath(0, 0.05, 0.36, 0.37);
  silhouette(ctx, [tail, earL, earR, body], bodyGradient(ctx, base, 0.05));

  // White tail tip.
  ctx.save();
  ctx.clip(tail);
  fillEllipse(ctx, 0.53, -0.14, 0.13, 0.12, '#FFF8EE');
  ctx.restore();
  // Inner ears.
  ctx.save();
  ctx.fillStyle = '#F4D9C6';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 0.28, -0.16);
    ctx.quadraticCurveTo(s * 0.3, -0.36, s * 0.26, -0.42);
    ctx.quadraticCurveTo(s * 0.18, -0.33, s * 0.12, -0.27);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  highlight(ctx, -0.16, -0.17, 0.1, 0.055);

  // White snout and cheeks.
  const snout = new Path2D();
  snout.ellipse(0, 0.17, 0.21, 0.14, 0, 0, TAU);
  ctx.fillStyle = '#FFF8EE';
  ctx.fill(snout);
  thinOutline(ctx, snout, 0.35, 0.018);
  fillEllipse(ctx, 0, 0.105, 0.046, 0.033, INK);
  fillEllipse(ctx, -0.012, 0.095, 0.014, 0.009, '#FFFFFF', 0.8);

  eye(ctx, -0.13, -0.05, 0.088, pose, -1);
  eye(ctx, 0.13, -0.05, 0.088, pose, 1);
  blush(ctx, 0.235, 0.07);
  if (pose.mood === 'normal') {
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.arc(-0.026, 0.152, 0.026, 0.1, Math.PI - 0.1);
    ctx.moveTo(0.052, 0.152);
    ctx.arc(0.026, 0.152, 0.026, 0.1, Math.PI - 0.1);
    ctx.stroke();
    ctx.restore();
  } else mouth(ctx, 0, 0.17, 0.05, pose);
}

/* ----------------------------------------------------------------- frog */

function drawFrog(ctx: CanvasRenderingContext2D, pose: Pose) {
  const base = PLAYER_COLOR.green;
  const dark = mix(base, INK, 0.3);
  silhouette(ctx, [ellipsePath(-0.21, 0.4, 0.1, 0.05), ellipsePath(0.21, 0.4, 0.1, 0.05)], dark);

  const body = ellipsePath(0, 0.1, 0.43, 0.31);
  const bumpL = ellipsePath(-0.19, -0.16, 0.155, 0.15);
  const bumpR = ellipsePath(0.19, -0.16, 0.155, 0.15);
  silhouette(ctx, [bumpL, bumpR, body], bodyGradient(ctx, base, 0.02));

  fillEllipse(ctx, 0, 0.21, 0.27, 0.15, '#DCEBD1', 0.85);
  highlight(ctx, -0.22, -0.24, 0.07, 0.04);
  for (const [x, y, r] of [
    [0.31, 0.07, 0.034],
    [-0.33, 0.13, 0.03],
    [0.25, 0.25, 0.024],
  ] as const)
    fillEllipse(ctx, x, y, r, r, mix(base, INK, 0.2), 0.6);

  eye(ctx, -0.19, -0.17, 0.1, pose, -1);
  eye(ctx, 0.19, -0.17, 0.1, pose, 1);
  blush(ctx, 0.29, 0.07);
  fillEllipse(ctx, -0.04, 0.0, 0.012, 0.009, INK, 0.7);
  fillEllipse(ctx, 0.04, 0.0, 0.012, 0.009, INK, 0.7);
  mouth(ctx, 0, 0.055, 0.17, pose, 0.7);
}

/* ---------------------------------------------------------------- chick */

function drawChick(ctx: CanvasRenderingContext2D, pose: Pose) {
  const base = PLAYER_COLOR.yellow;
  const orange = '#E59A3E';
  // Feet: little three-toed lines.
  ctx.save();
  ctx.strokeStyle = orange;
  ctx.lineWidth = 0.035;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    const fx = s * 0.12;
    ctx.beginPath();
    ctx.moveTo(fx, 0.37);
    ctx.lineTo(fx, 0.44);
    ctx.moveTo(fx, 0.44);
    ctx.lineTo(fx - 0.05, 0.47);
    ctx.moveTo(fx, 0.44);
    ctx.lineTo(fx + 0.05, 0.47);
    ctx.moveTo(fx, 0.44);
    ctx.lineTo(fx, 0.48);
    ctx.stroke();
  }
  ctx.restore();

  const flap = (pose.flap ?? 0) * 0.6;
  const body = ellipsePath(0, 0.05, 0.37, 0.385);
  const wingL = ellipsePath(-0.35, 0.1, 0.085, 0.13, 0.35 + flap);
  const wingR = ellipsePath(0.35, 0.1, 0.085, 0.13, -0.35 - flap);
  const tuft = new Path2D();
  tuft.moveTo(-0.05, -0.3);
  tuft.quadraticCurveTo(-0.13, -0.42, -0.06, -0.5);
  tuft.quadraticCurveTo(-0.03, -0.42, 0.0, -0.36);
  tuft.quadraticCurveTo(0.03, -0.47, 0.11, -0.47);
  tuft.quadraticCurveTo(0.06, -0.39, 0.06, -0.3);
  tuft.closePath();
  silhouette(ctx, [tuft, wingL, wingR, body], bodyGradient(ctx, base, 0.05));

  fillEllipse(ctx, 0, 0.22, 0.21, 0.13, '#FBEDBE', 0.9);
  highlight(ctx, -0.16, -0.17, 0.1, 0.055);

  eye(ctx, -0.14, -0.06, 0.086, pose, -1);
  eye(ctx, 0.14, -0.06, 0.086, pose, 1);
  blush(ctx, 0.24, 0.06);

  // Beak (opens when happy).
  const open = pose.mood === 'happy' ? 0.035 : pose.mood === 'sad' ? 0.004 : 0.012;
  ctx.save();
  ctx.fillStyle = orange;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.016;
  ctx.beginPath();
  ctx.moveTo(-0.065, 0.06);
  ctx.quadraticCurveTo(0, -0.005, 0.065, 0.06);
  ctx.lineTo(0, 0.075);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-0.05, 0.068 + open);
  ctx.lineTo(0.05, 0.068 + open);
  ctx.lineTo(0, 0.12 + open);
  ctx.closePath();
  ctx.fillStyle = mix(orange, INK, 0.12);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/* -------------------------------------------------------------- octopus */

function drawOctopus(ctx: CanvasRenderingContext2D, pose: Pose) {
  const base = PLAYER_COLOR.blue;
  const xs = [-0.27, -0.135, 0, 0.135, 0.27];
  const tentacles: Path2D[] = xs.map((x0, i) => {
    const p = new Path2D();
    const n = 7;
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      const y = 0.16 + f * 0.27;
      const sway = Math.sin(pose.t * 3.1 + i * 1.3 + f * 2.4) * 0.035 * f;
      const spread = x0 * (1 + f * 0.35);
      const curl = k === n ? Math.sign(x0 || (i % 2 ? 1 : -1)) * 0.03 : 0;
      if (k === 0) p.moveTo(spread + sway, y);
      else p.lineTo(spread + sway + curl, y - (k === n ? 0.02 : 0));
    }
    return p;
  });
  const head = ellipsePath(0, -0.05, 0.355, 0.36);

  // Outline pass for tentacles and head, then fills on top.
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.92;
  ctx.lineWidth = 0.1 + OUTLINE * 2;
  for (const t of tentacles) ctx.stroke(t);
  ctx.lineWidth = OUTLINE * 2;
  ctx.stroke(head);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = mix(base, INK, 0.12);
  ctx.lineWidth = 0.1;
  for (const t of tentacles) ctx.stroke(t);
  ctx.fillStyle = bodyGradient(ctx, base, -0.05);
  ctx.fill(head);
  ctx.restore();

  for (const [x, y, r] of [
    [0.17, -0.27, 0.045],
    [0.27, -0.11, 0.028],
    [-0.24, -0.23, 0.034],
  ] as const)
    fillEllipse(ctx, x, y, r, r, mix(base, '#FFFFFF', 0.4), 0.85);
  highlight(ctx, -0.15, -0.24, 0.1, 0.055);

  eye(ctx, -0.13, -0.04, 0.092, pose, -1);
  eye(ctx, 0.13, -0.04, 0.092, pose, 1);
  blush(ctx, 0.23, 0.07);
  mouth(ctx, 0, 0.1, 0.06, pose);
}
