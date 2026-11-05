import { ACCENT, INK, PLAYER_COLOR, SHEET_WHITE, mix } from './palette';
import { type Pt, polyLength } from './pencil';
import { TAU, clamp01, easeOutCubic, font, span } from './util';

const CROWN: Pt[] = [
  [-0.5, 0],
  [-0.5, -0.5],
  [-0.25, -0.22],
  [0, -0.62],
  [0.25, -0.22],
  [0.5, -0.5],
  [0.5, 0],
];
const CROWN_LEN = polyLength([...CROWN, CROWN[0]]);

/** A tiny crown drawn live: outline first, then the gold fill and jewels. `w` = width in px. */
export function drawCrown(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, progress: number): void {
  if (progress <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w, w);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const path = new Path2D();
  CROWN.forEach(([px, py], i) => (i ? path.lineTo(px, py) : path.moveTo(px, py)));
  path.closePath();
  const fill = span(progress, 0.45, 0.4);
  if (fill > 0) {
    ctx.globalAlpha = fill;
    ctx.fillStyle = PLAYER_COLOR.yellow;
    ctx.fill(path);
    ctx.fillStyle = mix(PLAYER_COLOR.yellow, '#FFFFFF', 0.45);
    ctx.fillRect(-0.42, -0.14, 0.84, 0.08);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.075;
  const outline = clamp01(progress / 0.55);
  ctx.setLineDash([CROWN_LEN * outline, CROWN_LEN + 1]);
  ctx.stroke(path);
  ctx.setLineDash([]);
  const jewels = span(progress, 0.75, 0.25);
  if (jewels > 0) {
    for (const [jx, jy, c] of [
      [-0.5, -0.55, ACCENT],
      [0, -0.68, PLAYER_COLOR.blue],
      [0.5, -0.55, ACCENT],
    ] as const) {
      ctx.globalAlpha = jewels;
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(jx, jy, 0.085 * jewels, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.04;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * The "MENANG!" banner: a paper scroll that unrolls from the middle.
 * `progress` 0..1 unroll, `t` seconds for a gentle flutter.
 */
export function drawBanner(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  height: number,
  progress: number,
  title: string,
  sub: string,
  color: string,
  t: number,
): void {
  if (progress <= 0) return;
  const open = easeOutCubic(clamp01(progress));
  const half = Math.max(height * 0.18, (width / 2) * open);
  const wave = (x: number) => Math.sin(x / width * 5 + t * 2.2) * height * 0.035;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Ribbon tails behind the scroll ends.
  const tailOut = height * 0.55 * open;
  for (const s of [-1, 1]) {
    const ex = cx + s * half;
    const tail = new Path2D();
    tail.moveTo(ex - s * height * 0.1, cy - height * 0.18);
    tail.lineTo(ex + s * tailOut, cy - height * 0.1);
    tail.lineTo(ex + s * (tailOut - height * 0.22), cy + height * 0.18);
    tail.lineTo(ex + s * tailOut, cy + height * 0.46);
    tail.lineTo(ex - s * height * 0.1, cy + height * 0.38);
    tail.closePath();
    ctx.fillStyle = mix(color, INK, 0.12);
    ctx.fill(tail);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke(tail);
  }

  // Paper strip.
  const strip = new Path2D();
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const x = cx - half + (2 * half * i) / steps;
    const y = cy - height / 2 + wave(x);
    if (i === 0) strip.moveTo(x, y);
    else strip.lineTo(x, y);
  }
  for (let i = steps; i >= 0; i--) {
    const x = cx - half + (2 * half * i) / steps;
    strip.lineTo(x, cy + height / 2 + wave(x));
  }
  strip.closePath();
  ctx.fillStyle = SHEET_WHITE;
  ctx.fill(strip);
  ctx.save();
  ctx.clip(strip);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.18;
  ctx.fillRect(cx - half, cy + height * 0.18, half * 2, height);
  ctx.globalAlpha = 1;
  // Handwritten title, revealed as the strip opens.
  ctx.fillStyle = ACCENT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(Math.round(height * 0.5));
  ctx.fillText(title, cx, cy - height * 0.1 + wave(cx));
  ctx.fillStyle = INK;
  ctx.font = font(Math.round(height * 0.2));
  ctx.fillText(sub, cx, cy + height * 0.3 + wave(cx));
  // Pencil underline under the title.
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = Math.max(1.5, height * 0.03);
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  const uw = Math.min(half * 0.85, height * 1.6);
  ctx.moveTo(cx - uw, cy + height * 0.13);
  ctx.quadraticCurveTo(cx, cy + height * 0.2, cx + uw, cy + height * 0.1);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke(strip);

  // Rolled ends.
  for (const s of [-1, 1]) {
    const ex = cx + s * half;
    const rw = height * 0.16;
    const g = ctx.createLinearGradient(ex - rw, 0, ex + rw, 0);
    g.addColorStop(0, '#E9DDBE');
    g.addColorStop(0.5, '#FFFDF6');
    g.addColorStop(1, '#D9C79F');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(ex, cy + wave(ex), rw, height * 0.6, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(ex, cy - height * 0.6 + wave(ex) + 2, rw * 0.6, rw * 0.25, 0, 0, TAU);
    ctx.globalAlpha = 0.6;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** A pink pencil eraser for the restart wipe; (x, y) is its rubbing edge. */
export function drawEraser(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, angle: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const w = size;
  const h = size * 0.5;
  ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(74, 63, 53, 0.12)';
  ctx.fillRect(-w * 0.45, -h * 0.45, w, h);
  ctx.beginPath();
  ctx.moveTo(-w * 0.5, -h * 0.5);
  ctx.lineTo(w * 0.5, -h * 0.5);
  ctx.lineTo(w * 0.5, h * 0.5);
  ctx.lineTo(-w * 0.5, h * 0.5);
  ctx.closePath();
  ctx.fillStyle = '#F0A9A3';
  ctx.fill();
  ctx.fillStyle = PLAYER_COLOR.blue;
  ctx.fillRect(w * 0.12, -h * 0.5, w * 0.38, h);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(-w * 0.46, -h * 0.42, w * 0.55, h * 0.18);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w * 0.12, -h * 0.5);
  ctx.lineTo(w * 0.12, h * 0.5);
  ctx.stroke();
  ctx.restore();
}
