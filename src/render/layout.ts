import { type Rect, clamp } from './util';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface BoardRect {
  x: number;
  y: number;
  size: number;
  cell: number;
}

export interface Layout {
  w: number;
  h: number;
  portrait: boolean;
  board: BoardRect;
  /** Mascot feet anchor and pixels per mascot unit (the mascot is ~100 units tall). */
  mascot: { x: number; y: number; px: number };
  /** Where the speech bubble goes, and which way its tail points. */
  bubble: { x: number; y: number; maxW: number; tail: 'left' | 'up' };
  /** Turn chips, roll button and hint. */
  panel: Rect;
  /** Small buttons: jeda, suara, pengaturan. */
  toolbar: Rect;
  /** Free paper around everything, for doodles. */
  regions: Rect[];
  /** Overall size factor for doodles. */
  scale: number;
}

/** Mascot drawing spans roughly x -30..56 and y -100..0 in its own units. */
const MASCOT_LEFT = 32;
const MASCOT_W = 90;
const MASCOT_H = 104;

export function computeLayout(w: number, h: number, safe: Insets): Layout {
  const ix = safe.left;
  const iy = safe.top;
  const iw = Math.max(200, w - safe.left - safe.right);
  const ih = Math.max(200, h - safe.top - safe.bottom);
  const portrait = ih > iw * 1.02;
  const scale = clamp(Math.min(iw, ih) / 760, 0.62, 1.35);
  return portrait ? portraitLayout(w, h, ix, iy, iw, ih, scale) : landscapeLayout(w, h, ix, iy, iw, ih, scale);
}

function landscapeLayout(w: number, h: number, ix: number, iy: number, iw: number, ih: number, scale: number): Layout {
  const pad = clamp(Math.min(iw, ih) * 0.03, 8, 26);
  const leftMin = clamp(iw * 0.17, 126, 280);
  const rightMin = clamp(iw * 0.21, 196, 300);
  const size = Math.max(200, Math.min(ih - 2 * pad, iw - leftMin - rightMin - 2 * pad));
  const spare = Math.max(0, iw - (leftMin + rightMin + size + 2 * pad));
  const leftW = leftMin + spare / 2;
  const bx = ix + leftW + pad;
  const by = iy + (ih - size) / 2;

  const mascotH = clamp(Math.min(leftW * 0.6, ih * 0.22), 62, 124);
  const px = mascotH / MASCOT_H;
  const mascot = { x: ix + pad + MASCOT_LEFT * px, y: iy + pad * 0.6 + mascotH + 10 * px, px };
  const bubble = { x: ix + pad, y: mascot.y + 10, maxW: Math.max(140, leftW - pad * 1.5), tail: 'up' as const };

  const colX = bx + size + pad;
  const colW = ix + iw - pad - colX;
  const toolbar = { x: colX, y: iy + pad * 0.6, w: colW, h: 52 };
  const panelH = Math.min(ih - toolbar.h - pad * 2.5, 236);
  const panelY = Math.max(toolbar.y + toolbar.h + pad, by + size / 2 - panelH / 2);
  const panel = { x: colX, y: panelY, w: colW, h: panelH };

  const regions: Rect[] = [];
  const leftTop = bubble.y + 86;
  regions.push({ x: ix, y: leftTop, w: leftW, h: iy + ih - leftTop });
  const aboveTop = toolbar.y + toolbar.h + 6;
  if (panel.y - aboveTop > 40) regions.push({ x: colX - pad * 0.5, y: aboveTop, w: colW + pad, h: panel.y - aboveTop - 6 });
  const belowTop = panel.y + panel.h + 8;
  if (iy + ih - belowTop > 40) regions.push({ x: colX - pad * 0.5, y: belowTop, w: colW + pad, h: iy + ih - belowTop });
  if (by - iy > 44) regions.push({ x: bx, y: iy, w: size, h: by - iy - 6 });
  if (iy + ih - (by + size) > 44) regions.push({ x: bx, y: by + size + 6, w: size, h: iy + ih - (by + size) - 6 });

  return { w, h, portrait: false, board: { x: bx, y: by, size, cell: size / 15 }, mascot, bubble, panel, toolbar, regions, scale };
}

function portraitLayout(w: number, h: number, ix: number, iy: number, iw: number, ih: number, scale: number): Layout {
  const pad = clamp(iw * 0.035, 8, 22);
  const topH = clamp(ih * 0.105, 62, 104);
  const toolbarH = 48;
  // Tall enough for the real content (chips + roll button + hint + panel padding):
  // when this budget was smaller than the content, the 3D panel grew past its rect
  // and the hint landed on top of the toolbar row.
  const panelH = clamp(ih * 0.23, 186, 214);
  const size = Math.max(200, Math.min(iw - pad * 1.2, ih - topH - panelH - toolbarH - pad * 3));
  const bx = ix + (iw - size) / 2;
  const spareV = Math.max(0, ih - (topH + size + panelH + toolbarH + pad * 3));
  const by = iy + topH + pad * 0.6 + Math.min(spareV * 0.3, 28);

  const px = (topH * 0.84) / MASCOT_H;
  const mascot = { x: ix + pad + MASCOT_LEFT * px, y: iy + topH * 0.97, px };
  const bx0 = ix + pad + MASCOT_W * px + 4;
  const bubble = { x: bx0, y: iy + pad * 0.4, maxW: Math.max(150, ix + iw - pad - bx0), tail: 'left' as const };

  const panel = { x: ix + pad, y: by + size + pad * 0.7, w: iw - pad * 2, h: panelH };
  const toolbar = { x: ix + pad, y: panel.y + panel.h + 4, w: iw - pad * 2, h: toolbarH };

  const regions: Rect[] = [];
  const bottomTop = toolbar.y + toolbar.h + 6;
  if (iy + ih - bottomTop > 36) regions.push({ x: ix, y: bottomTop, w: iw, h: iy + ih - bottomTop });
  const side = (iw - size) / 2;
  if (side > 40) {
    regions.push({ x: ix, y: by, w: side - 4, h: size });
    regions.push({ x: bx + size + 4, y: by, w: side - 4, h: size });
  }
  const gapTop = iy + topH + 4;
  if (by - gapTop > 40) regions.push({ x: ix + iw * 0.45, y: gapTop, w: iw * 0.55, h: by - gapTop - 4 });

  return { w, h, portrait: true, board: { x: bx, y: by, size, cell: size / 15 }, mascot, bubble, panel, toolbar, regions, scale };
}

/** Free paper around a centered menu card. */
export function menuRegions(w: number, h: number, card: Rect): Rect[] {
  const m = 8;
  const regions: Rect[] = [];
  if (card.x > 60) regions.push({ x: m, y: m, w: card.x - m * 2, h: h - m * 2 });
  const right = card.x + card.w;
  if (w - right > 60) regions.push({ x: right + m, y: m, w: w - right - m * 2, h: h - m * 2 });
  if (card.y > 50) regions.push({ x: card.x, y: m, w: card.w, h: card.y - m * 2 });
  const bottom = card.y + card.h;
  if (h - bottom > 50) regions.push({ x: card.x, y: bottom + m, w: card.w, h: h - bottom - m * 2 });
  return regions;
}
