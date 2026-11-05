import { ACCENT, INK, PLAYER_COLOR } from './palette';
import { TAU, clamp, font } from './util';

export type MascotMood = 'idle' | 'happy' | 'cheer' | 'sleep' | 'sad';

export interface MascotPose {
  /** Seconds. */
  t: number;
  blink: number;
  /** 0..1 mouth openness while speaking. */
  talk: number;
  mood: MascotMood;
  /** Vertical lift in mascot units (positive = up). */
  hop: number;
  /** Pupil x direction, -1..1. */
  look: number;
  /** 0..1 pop-in scale (intro). */
  appear: number;
}

const PARCH = '#F4E6C4';
const PARCH_EDGE = '#D8C08E';
const HAT = '#CFAE6B';

function ell(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, alpha = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function inkStroke(ctx: CanvasRenderingContext2D, w: number, alpha = 0.9) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = w;
  ctx.globalAlpha = alpha;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/**
 * Draw the mascot with its feet at (x, y). `px` = pixels per mascot unit (the mascot is ~100 units tall).
 */
export function drawMascot(ctx: CanvasRenderingContext2D, x: number, y: number, px: number, pose: MascotPose): void {
  if (pose.appear <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(px, px);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Ground shadow stays on the ground while the body hops.
  ell(ctx, 0, -1, 24 - pose.hop * 0.6, 4, INK, 0.13);

  const s = pose.appear;
  ctx.translate(0, -pose.hop);
  ctx.scale(s, s);

  const cheer = pose.mood === 'cheer';
  const wave = Math.sin(pose.t * (cheer ? 14 : 4));

  // Feet.
  for (const fx of [-10, 10]) {
    ctx.beginPath();
    ctx.ellipse(fx, -4, 8, 4.4, 0, 0, TAU);
    ctx.fillStyle = '#E6D3A6';
    ctx.fill();
    inkStroke(ctx, 1.6);
  }

  // Flag pole (held in the right hand) — behind the arm, in front of the body edge.
  const handR: [number, number] = cheer ? [33, -62 + wave * 3] : [31, -47];
  const poleTop: [number, number] = [handR[0] + (cheer ? 2 : 0), handR[1] - 46];
  const poleBot: [number, number] = [handR[0] - (cheer ? 1 : 0), handR[1] + 26];

  // Body: an upright rolled-up map.
  const body = new Path2D();
  body.moveTo(-21, -70);
  body.lineTo(-21, -12);
  body.ellipse(0, -12, 21, 4.6, 0, Math.PI, 0, true);
  body.lineTo(21, -70);
  body.ellipse(0, -70, 21, 5.6, 0, 0, Math.PI, true);
  body.closePath();
  const grad = ctx.createLinearGradient(-21, 0, 21, 0);
  grad.addColorStop(0, '#E1CC9C');
  grad.addColorStop(0.32, '#F8EDD2');
  grad.addColorStop(0.7, PARCH);
  grad.addColorStop(1, PARCH_EDGE);
  ctx.fillStyle = grad;
  ctx.fill(body);
  ctx.save();
  ctx.clip(body);
  // Map markings: dotted route, mountains, an X.
  ctx.strokeStyle = ACCENT;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.3;
  ctx.setLineDash([2.2, 2.6]);
  ctx.beginPath();
  ctx.moveTo(-16, -17);
  ctx.bezierCurveTo(-6, -32, 4, -14, 12, -27);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-18, -20);
  ctx.lineTo(-14, -16);
  ctx.moveTo(-14, -20);
  ctx.lineTo(-18, -16);
  ctx.stroke();
  ctx.strokeStyle = INK;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(1, -21);
  ctx.lineTo(5, -28);
  ctx.lineTo(9, -21);
  ctx.moveTo(7, -22);
  ctx.lineTo(10.5, -27);
  ctx.lineTo(14, -22);
  ctx.stroke();
  ctx.strokeStyle = PLAYER_COLOR.blue;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.moveTo(-12, -29);
  ctx.quadraticCurveTo(-10, -31, -8, -29);
  ctx.quadraticCurveTo(-6, -27, -4, -29);
  ctx.stroke();
  // Sheet edge of the roll.
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(14, -66);
  ctx.quadraticCurveTo(15.5, -40, 14, -14);
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.stroke(body);
  inkStrokePath(ctx, body, 1.8);
  ctx.restore();

  // Top of the roll with its spiral.
  ctx.beginPath();
  ctx.ellipse(0, -70, 21, 5.6, 0, 0, TAU);
  ctx.fillStyle = '#EAD9AF';
  ctx.fill();
  inkStroke(ctx, 1.5);
  ctx.beginPath();
  for (let a = 0; a < TAU * 2.6; a += 0.25) {
    const r = 1 + a * 1.05;
    const px = Math.cos(a) * r;
    const py = -70 + Math.sin(a) * r * 0.26;
    if (a === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  inkStroke(ctx, 1, 0.55);

  // Curled flap at the lower right, showing the map's back.
  const flap = new Path2D();
  flap.moveTo(14, -27);
  flap.quadraticCurveTo(27, -25, 28, -15);
  flap.quadraticCurveTo(22, -12, 15, -13);
  flap.closePath();
  ctx.fillStyle = '#FBF3DD';
  ctx.fill(flap);
  inkStrokePath(ctx, flap, 1.3);

  // Face.
  const eyeY = -48;
  for (const side of [-1, 1] as const) {
    const ex = side * 8.5;
    drawMascotEye(ctx, ex, eyeY, 5.6, pose, side);
  }
  ell(ctx, -14.5, -39.5, 3.6, 2.1, '#E8836B', 0.5);
  ell(ctx, 14.5, -39.5, 3.6, 2.1, '#E8836B', 0.5);
  drawMascotMouth(ctx, pose);

  // Left arm (resting on the hip, or raised when cheering).
  const handL: [number, number] = cheer ? [-33, -62 - wave * 3] : [-28, -29];
  ctx.beginPath();
  ctx.moveTo(-20, -40);
  ctx.quadraticCurveTo(-27, cheer ? -50 : -38, handL[0], handL[1]);
  inkStroke(ctx, 1.8);
  ell(ctx, handL[0], handL[1], 3.2, 3.2, '#EFE0BB');
  ctx.beginPath();
  ctx.arc(handL[0], handL[1], 3.2, 0, TAU);
  inkStroke(ctx, 1.3);

  // Flag.
  ctx.beginPath();
  ctx.moveTo(poleBot[0], poleBot[1]);
  ctx.lineTo(poleTop[0], poleTop[1]);
  ctx.strokeStyle = '#7B5B3E';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ell(ctx, poleTop[0], poleTop[1] - 1.5, 2, 2, PLAYER_COLOR.yellow);
  const flag = new Path2D();
  const fw = 23;
  const fh = 15;
  const top = poleTop[1] + 1;
  flag.moveTo(poleTop[0], top);
  for (let i = 1; i <= 8; i++) {
    const f = i / 8;
    flag.lineTo(poleTop[0] + f * fw, top + f * fh * 0.42 + Math.sin(pose.t * (cheer ? 12 : 5) + f * 4) * 1.7 * f);
  }
  for (let i = 8; i >= 0; i--) {
    const f = i / 8;
    flag.lineTo(poleTop[0] + f * fw * 0.98, top + fh - f * fh * 0.5 + Math.sin(pose.t * (cheer ? 12 : 5) + f * 4 + 0.6) * 1.7 * f);
  }
  flag.closePath();
  ctx.fillStyle = ACCENT;
  ctx.fill(flag);
  inkStrokePath(ctx, flag, 1.3);
  // A tiny star on the flag.
  ctx.save();
  ctx.translate(poleTop[0] + 8, top + fh * 0.5);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 3.4 : 1.4;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fillStyle = PLAYER_COLOR.yellow;
  ctx.fill();
  ctx.restore();

  // Right arm holding the pole.
  ctx.beginPath();
  ctx.moveTo(20, -41);
  ctx.quadraticCurveTo(27, cheer ? -52 : -42, handR[0], handR[1]);
  inkStroke(ctx, 1.8);
  ell(ctx, handR[0], handR[1], 3.3, 3.3, '#EFE0BB');
  ctx.beginPath();
  ctx.arc(handR[0], handR[1], 3.3, 0, TAU);
  inkStroke(ctx, 1.3);

  // Explorer hat (pith helmet), tilted a little.
  ctx.save();
  ctx.translate(0, -73);
  ctx.rotate(-0.12 + (cheer ? wave * 0.05 : 0));
  ctx.beginPath();
  ctx.ellipse(0, 0, 28, 6.2, 0, 0, TAU);
  ctx.fillStyle = '#BE9A58';
  ctx.fill();
  inkStroke(ctx, 1.6);
  const dome = new Path2D();
  dome.moveTo(-17, -1);
  dome.bezierCurveTo(-17, -22, 17, -22, 17, -1);
  dome.closePath();
  const hg = ctx.createLinearGradient(-17, -20, 17, 0);
  hg.addColorStop(0, '#E5C98E');
  hg.addColorStop(1, HAT);
  ctx.fillStyle = hg;
  ctx.fill(dome);
  ctx.save();
  ctx.clip(dome);
  ctx.fillStyle = '#8B6A3F';
  ctx.fillRect(-18, -6, 36, 5);
  ctx.restore();
  inkStrokePath(ctx, dome, 1.6);
  ell(ctx, 0, -17.5, 3, 1.6, '#B48E4E');
  ell(ctx, -7, -12, 4, 2.2, '#FFFFFF', 0.35);
  ctx.restore();

  // Sleep: floating z's.
  if (pose.mood === 'sleep') {
    ctx.save();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) {
      const f = (pose.t * 0.45 + i / 3) % 1;
      ctx.globalAlpha = Math.sin(f * Math.PI) * 0.8;
      ctx.font = font(9 + f * 8);
      ctx.fillText('z', 22 + f * 16, -92 - f * 26);
    }
    ctx.restore();
  }
  ctx.restore();
}

function inkStrokePath(ctx: CanvasRenderingContext2D, path: Path2D, w: number) {
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = w;
  ctx.stroke(path);
  ctx.globalAlpha = 0.3;
  ctx.lineWidth = w * 1.4;
  ctx.translate(0.5, 0.4);
  ctx.stroke(path);
  ctx.restore();
}

function drawMascotEye(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, pose: MascotPose, side: -1 | 1) {
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  const closed = pose.mood === 'sleep' || pose.blink > 0.8;
  if (pose.mood === 'happy' || pose.mood === 'cheer') {
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.8, y + r * 0.2);
    ctx.quadraticCurveTo(x, y - r * 0.9, x + r * 0.8, y + r * 0.2);
    ctx.stroke();
  } else if (closed) {
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.8, y);
    ctx.quadraticCurveTo(x, y + r * 0.5, x + r * 0.8, y);
    ctx.stroke();
  } else {
    const open = clamp(1 - pose.blink, 0.2, 1);
    ctx.translate(x, y);
    ctx.scale(1, open);
    ell(ctx, 0, 0, r, r, '#FFFFFF');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.lineWidth = 1.1;
    ctx.stroke();
    const lx = clamp(pose.look, -1, 1) * r * 0.3;
    const ly = pose.mood === 'sad' ? r * 0.25 : 0.4;
    ell(ctx, lx, ly, r * 0.6, r * 0.62, '#2C241F');
    ell(ctx, lx - r * 0.22, ly - r * 0.25, r * 0.24, r * 0.24, '#FFFFFF');
    ell(ctx, lx + r * 0.2, ly + r * 0.2, r * 0.1, r * 0.1, '#FFFFFF', 0.85);
    if (pose.mood === 'sad') {
      ctx.setTransform(ctx.getTransform().scale(1, 1 / open));
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-side * r * 0.9, -r * 1.25);
      ctx.lineTo(side * r * 0.5, -r * 1.7);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawMascotMouth(ctx: CanvasRenderingContext2D, pose: MascotPose) {
  const y = -39.5;
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.5;
  if (pose.mood === 'sleep') {
    ell(ctx, 0, y, 1.6, 1.3 + Math.sin(pose.t * 2) * 0.4, '#7A3B2E');
  } else if (pose.talk > 0.05 || pose.mood === 'cheer' || pose.mood === 'happy') {
    const open = pose.mood === 'cheer' ? 0.9 : Math.max(pose.talk, pose.mood === 'happy' ? 0.55 : 0);
    ctx.beginPath();
    ctx.moveTo(-4.2, y - 0.8);
    ctx.quadraticCurveTo(0, y + 1 + open * 5.5, 4.2, y - 0.8);
    ctx.closePath();
    ctx.fillStyle = '#7A3B2E';
    ctx.fill();
    ctx.stroke();
    ell(ctx, 0, y + open * 2.6, 2, 0.6 + open, '#E98C7E');
  } else if (pose.mood === 'sad') {
    ctx.beginPath();
    ctx.moveTo(-3.5, y + 1.5);
    ctx.quadraticCurveTo(0, y - 1.5, 3.5, y + 1.5);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-3.8, y - 0.5);
    ctx.quadraticCurveTo(0, y + 3, 3.8, y - 0.5);
    ctx.stroke();
  }
  ctx.restore();
}
