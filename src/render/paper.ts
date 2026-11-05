import { mulberry32 } from '../game/rng';
import { grain } from './grain';
import { PAPER } from './palette';

/**
 * Paint the sheet of paper into a device-pixel canvas.
 * Everything here is static; it is rendered once per resize.
 */
export function paintPaper(ctx: CanvasRenderingContext2D, wDev: number, hDev: number, dpr: number, seed = 7): void {
  const rng = mulberry32(seed);
  const g = grain();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, wDev, hDev);

  // Large, faint tonal blotches so the cream never looks flat.
  for (let i = 0; i < 7; i++) {
    const x = rng() * wDev;
    const y = rng() * hDev;
    const r = (0.25 + rng() * 0.45) * Math.max(wDev, hDev);
    const warm = rng() < 0.55;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, warm ? 'rgba(229, 208, 166, 0.20)' : 'rgba(255, 252, 238, 0.30)');
    grad.addColorStop(1, warm ? 'rgba(229, 208, 166, 0)' : 'rgba(255, 252, 238, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, wDev, hDev);
  }

  // Soft mottling.
  const mottle = ctx.createPattern(g.mottle, 'repeat');
  if (mottle) {
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = mottle;
    ctx.fillRect(0, 0, wDev, hDev);
    ctx.globalAlpha = 1;
  }

  // Very soft fold creases: one vertical, one horizontal, slightly off-center.
  crease(ctx, wDev * (0.5 + (rng() - 0.5) * 0.08), 'v', wDev, hDev, dpr);
  crease(ctx, hDev * (0.5 + (rng() - 0.5) * 0.08), 'h', wDev, hDev, dpr);

  // Warm vignette.
  const vg = ctx.createRadialGradient(
    wDev / 2,
    hDev / 2,
    Math.min(wDev, hDev) * 0.32,
    wDev / 2,
    hDev / 2,
    Math.hypot(wDev, hDev) * 0.62,
  );
  vg.addColorStop(0, 'rgba(160, 125, 80, 0)');
  vg.addColorStop(1, 'rgba(160, 125, 80, 0.17)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, wDev, hDev);

  // Fine tooth: dark specks + light fibres, at 1:1 device pixels.
  const dark = ctx.createPattern(g.dark, 'repeat');
  const light = ctx.createPattern(g.light, 'repeat');
  if (dark) {
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, wDev, hDev);
  }
  if (light) {
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, wDev, hDev);
  }
  ctx.restore();
}

function crease(ctx: CanvasRenderingContext2D, pos: number, dir: 'v' | 'h', w: number, h: number, dpr: number) {
  const bw = 54 * dpr;
  const grad =
    dir === 'v' ? ctx.createLinearGradient(pos - bw, 0, pos + bw, 0) : ctx.createLinearGradient(0, pos - bw, 0, pos + bw);
  grad.addColorStop(0, 'rgba(255, 255, 250, 0)');
  grad.addColorStop(0.44, 'rgba(255, 255, 250, 0.20)');
  grad.addColorStop(0.5, 'rgba(120, 98, 66, 0.09)');
  grad.addColorStop(0.58, 'rgba(120, 98, 66, 0.035)');
  grad.addColorStop(1, 'rgba(120, 98, 66, 0)');
  ctx.fillStyle = grad;
  if (dir === 'v') ctx.fillRect(pos - bw, 0, bw * 2, h);
  else ctx.fillRect(0, pos - bw, w, bw * 2);
}

/** Overlay grain on top of finished artwork so crayon, ink and paper share one texture. */
export function paintGrainOverlay(ctx: CanvasRenderingContext2D, wDev: number, hDev: number, alpha = 0.32): void {
  const g = grain();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const dark = ctx.createPattern(g.dark, 'repeat');
  if (dark) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, wDev, hDev);
  }
  ctx.restore();
}
