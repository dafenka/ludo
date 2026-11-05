import { mulberry32 } from '../game/rng';
import { ctx2d, makeCanvas } from './util';

interface GrainSet {
  /** Fine dark specks (paper tooth, graphite dust). */
  dark: HTMLCanvasElement;
  /** Fine light specks (fibres catching light). */
  light: HTMLCanvasElement;
  /** Soft, low-frequency mottling. */
  mottle: HTMLCanvasElement;
}

let cache: GrainSet | null = null;

function speckles(size: number, rgb: [number, number, number], density: number, maxAlpha: number, seed: number) {
  const c = makeCanvas(size, size);
  const ctx = ctx2d(c);
  const img = ctx.createImageData(size, size);
  const rng = mulberry32(seed);
  for (let i = 0; i < size * size; i++) {
    const r = rng();
    const a = r < density ? Math.pow(1 - r / density, 2.2) * maxAlpha : 0;
    img.data[i * 4] = rgb[0];
    img.data[i * 4 + 1] = rgb[1];
    img.data[i * 4 + 2] = rgb[2];
    img.data[i * 4 + 3] = a;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function mottle(size: number, seed: number) {
  // Blurry blobs: draw a coarse noise and upscale it smoothly.
  const coarse = 24;
  const small = makeCanvas(coarse, coarse);
  const sctx = ctx2d(small);
  const img = sctx.createImageData(coarse, coarse);
  const rng = mulberry32(seed);
  for (let i = 0; i < coarse * coarse; i++) {
    const v = rng();
    img.data[i * 4] = 120;
    img.data[i * 4 + 1] = 96;
    img.data[i * 4 + 2] = 60;
    img.data[i * 4 + 3] = Math.round(v * v * 60);
  }
  sctx.putImageData(img, 0, 0);
  const c = makeCanvas(size, size);
  const ctx = ctx2d(c);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, size, size);
  return c;
}

export function grain(): GrainSet {
  if (!cache) {
    cache = {
      dark: speckles(192, [74, 63, 53], 0.34, 58, 11),
      light: speckles(192, [255, 255, 250], 0.22, 80, 23),
      mottle: mottle(384, 37),
    };
  }
  return cache;
}

/**
 * Knock tiny speckles out of whatever is already drawn (crayon on toothy paper).
 * Works in device pixels, so call with an identity transform or any transform —
 * it resets the transform itself.
 */
export function grainOut(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number): void {
  const g = grain();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = strength;
  const pat = ctx.createPattern(g.dark, 'repeat');
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}
