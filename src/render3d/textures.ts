import * as THREE from 'three';
import { mulberry32 } from '../game/rng';
import type { PlayerId } from '../game/types';
import { type Pose, drawCreature, tinyStar } from '../render/creatures';
import { type CirclePath, drawDie, drawResultCircle } from '../render/dice';
import { grain } from '../render/grain';
import { drawFootprint } from '../render/effects';
import { drawCrown } from '../render/ornaments';
import { crayonFill } from '../render/pencil';
import { ACCENT, INK, PAPER, SHEET_WHITE } from '../render/palette';
import { TAU, ctx2d, font, makeCanvas } from '../render/util';

/** Every 3D texture is a canvas drawn with the same pencil code as the 2D game. */
export function canvasTex(c: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  t.needsUpdate = true;
  return t;
}

function dilate(src: HTMLCanvasElement, r: number, color: string): HTMLCanvasElement {
  const out = makeCanvas(src.width, src.height);
  const ctx = ctx2d(out);
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    ctx.drawImage(src, Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, out.width, out.height);
  return out;
}

/** White die-cut paper border with a faint pencil rim, like a cut-out sticker. */
export function stickerBorder(src: HTMLCanvasElement, r: number): HTMLCanvasElement {
  const out = makeCanvas(src.width, src.height);
  const ctx = ctx2d(out);
  ctx.drawImage(dilate(src, r + Math.max(1.4, r * 0.25), 'rgba(74, 63, 53, 0.55)'), 0, 0);
  // Cardboard edge peeking out bottom-right, so cut-outs read as thick paper.
  ctx.drawImage(dilate(src, r, '#D8C8A0'), r * 0.3, r * 0.45);
  ctx.drawImage(dilate(src, r, '#FFFEF8'), 0, 0);
  return out;
}

export function sticker(src: HTMLCanvasElement, r: number): HTMLCanvasElement {
  const out = stickerBorder(src, r);
  ctx2d(out).drawImage(src, 0, 0);
  return out;
}

/* ------------------------------------------------------------------ pawns */

export const SKIN_PX = 176;
const C_SIZE = 0.7;
const C_Y = 0.46;
/** Share of the standee height below the creature's feet (transparent margin). */
export const FEET_FROM_BOTTOM = 1 - (C_Y + 0.48 * C_SIZE);

function placeCreature(ctx: CanvasRenderingContext2D, player: PlayerId, pose: Pose) {
  ctx.save();
  ctx.translate(SKIN_PX / 2 - (player === 'red' ? SKIN_PX * 0.04 : 0), SKIN_PX * C_Y);
  drawCreature(ctx, player, SKIN_PX * C_SIZE, pose);
  ctx.restore();
}

export function creatureOutline(player: PlayerId): HTMLCanvasElement {
  const tmp = makeCanvas(SKIN_PX, SKIN_PX);
  placeCreature(ctx2d(tmp), player, { look: [0, 0], blink: 0, mood: 'normal', t: 0, flap: 0.5 });
  return stickerBorder(tmp, SKIN_PX * 0.045);
}

/** A pawn's face is redrawn only when its pose actually changes (blink, glance, mood). */
export class PawnSkin {
  readonly canvas = makeCanvas(SKIN_PX, SKIN_PX);
  readonly tex: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private key = '';

  constructor(
    readonly player: PlayerId,
    private outline: HTMLCanvasElement,
  ) {
    this.ctx = ctx2d(this.canvas);
    this.tex = canvasTex(this.canvas);
  }

  draw(pose: Pose, key: string): void {
    if (key === this.key) return;
    this.key = key;
    const c = this.ctx;
    c.clearRect(0, 0, SKIN_PX, SKIN_PX);
    c.drawImage(this.outline, 0, 0);
    placeCreature(c, this.player, pose);
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.tex.dispose();
  }
}

/* -------------------------------------------------------------------- die */

export function dieFaceCanvas(face: number): HTMLCanvasElement {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  ctx.fillStyle = '#FFFDF6';
  ctx.fillRect(0, 0, S, S);
  const pat = ctx.createPattern(grain().dark, 'repeat');
  if (pat) {
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, S, S);
    ctx.globalAlpha = 1;
  }
  ctx.translate(S / 2, S / 2);
  drawDie(ctx, S * 0.86, face, '#F6EFDC');
  return c;
}

/* ------------------------------------------------------- decals & sprites */

export function blobCanvas(): HTMLCanvasElement {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(60, 48, 38, 0.62)');
  g.addColorStop(0.5, 'rgba(60, 48, 38, 0.28)');
  g.addColorStop(1, 'rgba(60, 48, 38, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return c;
}

export function dashRingCanvas(color: string, cross: boolean): HTMLCanvasElement {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineWidth = 13;
  ctx.setLineDash([24, 18]);
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.4, 0, TAU);
  ctx.stroke();
  if (cross) {
    ctx.setLineDash([]);
    ctx.lineWidth = 15;
    const k = S * 0.17;
    ctx.beginPath();
    ctx.moveTo(S / 2 - k, S / 2 - k);
    ctx.lineTo(S / 2 + k, S / 2 + k);
    ctx.moveTo(S / 2 + k, S / 2 - k);
    ctx.lineTo(S / 2 - k, S / 2 + k);
    ctx.stroke();
  }
  return c;
}

export function dotCanvas(color = '#FFFFFF'): HTMLCanvasElement {
  const S = 64;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.36, 0, TAU);
  ctx.fill();
  return c;
}

export function starCanvas(color: string): HTMLCanvasElement {
  const S = 96;
  const c = makeCanvas(S, S);
  tinyStar(ctx2d(c), S / 2, S / 2, S * 0.4, color);
  return c;
}

export function twinkleCanvas(color: string): HTMLCanvasElement {
  const S = 96;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  const r = S * 0.42;
  ctx.translate(S / 2, S / 2);
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(r * 0.12, -r * 0.12, r, 0);
  ctx.quadraticCurveTo(r * 0.12, r * 0.12, 0, r);
  ctx.quadraticCurveTo(-r * 0.12, r * 0.12, -r, 0);
  ctx.quadraticCurveTo(-r * 0.12, -r * 0.12, 0, -r);
  ctx.closePath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.stroke();
  return c;
}

export function puffCanvas(): HTMLCanvasElement {
  const S = 96;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  ctx.fillStyle = 'rgba(255, 254, 248, 0.92)';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.36, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(74, 63, 53, 0.5)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.36, -2.4, 0.9);
  ctx.stroke();
  return c;
}

export function textCanvas(text: string, color: string, px = 72): HTMLCanvasElement {
  const probe = ctx2d(makeCanvas(4, 4));
  probe.font = font(px);
  const w = Math.ceil(probe.measureText(text).width + px * 0.7);
  const c = makeCanvas(w, Math.ceil(px * 1.45));
  const ctx = ctx2d(c);
  ctx.font = font(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#FFFEF8';
  ctx.lineWidth = px * 0.24;
  ctx.strokeText(text, w / 2, px * 0.74);
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, px * 0.74);
  return c;
}

export function confettiCanvas(color: string, seed: number): HTMLCanvasElement {
  const S = 64;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  const rng = mulberry32(seed);
  ctx.strokeStyle = color;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const n = 4 + Math.floor(rng() * 2);
  for (let i = 0; i < n; i++) {
    const x = 10 + (i / (n - 1)) * (S - 20);
    const y = S / 2 + (i % 2 ? 1 : -1) * (8 + rng() * 10);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  return c;
}

export function questionCanvas(): HTMLCanvasElement {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  ctx.fillStyle = SHEET_WHITE;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.4, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = ACCENT;
  ctx.font = font(78);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', S / 2, S / 2 + 4);
  return c;
}

export function drawCrownInto(c: HTMLCanvasElement, progress: number): void {
  const ctx = ctx2d(c);
  ctx.clearRect(0, 0, c.width, c.height);
  drawCrown(ctx, c.width / 2, c.height * 0.78, c.width * 0.74, progress);
}

/** The red-pencil result loop, drawn into a decal that spans 2.3 board units. */
export function drawCircleInto(c: HTMLCanvasElement, path: CirclePath, progress: number): void {
  const ctx = ctx2d(c);
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.save();
  ctx.translate(c.width / 2, c.height / 2);
  ctx.scale(c.width / 2.3, c.height / 2.3);
  drawResultCircle(ctx, path, progress, 0.085);
  ctx.restore();
}

export function paperTileCanvas(): HTMLCanvasElement {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  const g = grain();
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, S, S);
  const mottle = ctx.createPattern(g.mottle, 'repeat');
  if (mottle) {
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = mottle;
    ctx.fillRect(0, 0, S, S);
  }
  const dark = ctx.createPattern(g.dark, 'repeat');
  if (dark) {
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, S, S);
  }
  const light = ctx.createPattern(g.light, 'repeat');
  if (light) {
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, S, S);
  }
  return c;
}

/** The board card before anything is drawn on it (also what the eraser leaves behind). */
export function blankCardCanvas(px: number): HTMLCanvasElement {
  const c = makeCanvas(px, px);
  const ctx = ctx2d(c);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = SHEET_WHITE;
  ctx.globalAlpha = 0.58;
  ctx.fillRect(0, 0, px, px);
  const dark = ctx.createPattern(grain().dark, 'repeat');
  if (dark) {
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, px, px);
  }
  return c;
}

export function footprintCanvas(species: string): HTMLCanvasElement {
  const S = 96;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  ctx.translate(S / 2, S / 2);
  drawFootprint(ctx, species, S * 0.8, INK);
  return c;
}

/** Solid white ring, tinted per use (shockwaves). */
export function ringCanvas(): HTMLCanvasElement {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = ctx2d(c);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 20;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.42, 0, TAU);
  ctx.stroke();
  return c;
}

/** Thought cloud with a little trail of bubbles. */
export function thoughtCanvas(): HTMLCanvasElement {
  const W = 256;
  const H = 168;
  const c = makeCanvas(W, H);
  const ctx = ctx2d(c);
  const blobs: [number, number, number][] = [
    [128, 70, 54],
    [78, 78, 40],
    [178, 78, 40],
    [104, 46, 36],
    [154, 46, 36],
  ];
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  for (const [x, y, r] of blobs) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
  }
  ctx.fillStyle = '#FFFEF8';
  for (const [x, y, r] of blobs) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  for (const [x, y, r] of [
    [62, 134, 13],
    [40, 156, 8],
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  return c;
}

/** A paper butterfly wing (crayon fill, pencil outline), hinge on the left edge. */
export function wingCanvas(color: string, seed: number): HTMLCanvasElement {
  const W = 160;
  const H = 128;
  const c = makeCanvas(W, H);
  const ctx = ctx2d(c);
  const shape = (g: CanvasRenderingContext2D) => {
    g.moveTo(6, 64);
    g.bezierCurveTo(30, 6, 120, -4, 150, 34);
    g.bezierCurveTo(158, 58, 120, 66, 96, 66);
    g.bezierCurveTo(128, 78, 138, 118, 104, 122);
    g.bezierCurveTo(70, 124, 30, 100, 6, 64);
    g.closePath();
  };
  crayonFill(ctx, shape, { x: 0, y: 0, w: W, h: H }, color, mulberry32(seed), W, { base: 0.55, density: 0.1 });
  ctx.beginPath();
  shape(ctx);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 254, 248, 0.85)';
  for (const [x, y, r] of [
    [104, 36, 12],
    [86, 96, 9],
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  return c;
}
