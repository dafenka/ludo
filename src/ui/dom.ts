import { mulberry32 } from '../game/rng';
import { ACCENT, INK } from '../render/palette';

type Child = Node | string | null | undefined | false;

/** Tiny element builder. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, string | number | boolean | EventListener | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Mark one button of a radio group as chosen or not. */
export function setRadio(b: HTMLButtonElement, on: boolean): void {
  b.classList.toggle('on', on);
  b.setAttribute('aria-checked', on ? 'true' : 'false');
}

/** One Tab stop per radio group: the chosen button, or the first one while nothing is chosen. */
export function syncRadios(group: HTMLElement): void {
  const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const stop = radios.find((b) => b.getAttribute('aria-checked') === 'true') ?? radios[0];
  for (const b of radios) b.tabIndex = b === stop ? 0 : -1;
}

/** Arrow keys, Home and End inside a radio group. `follow: false` only moves the focus, for choices that reload the page. */
export function radioKeys(group: HTMLElement, follow = true): HTMLElement {
  group.addEventListener('keydown', (e) => {
    const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const i = radios.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    let to: number;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = (i + 1) % radios.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') to = (i - 1 + radios.length) % radios.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = radios.length - 1;
    else return;
    e.preventDefault();
    radios[to].focus({ preventScroll: true });
    radios[to].scrollIntoView({ block: 'nearest' });
    if (follow) radios[to].click();
  });
  return group;
}

/** Parse an SVG string into a node. */
export function svg(markup: string): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild as SVGSVGElement;
}

function smoothPath(pts: [number, number][]): string {
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const l = pts[pts.length - 1];
  return d + ` L${l[0].toFixed(1)} ${l[1].toFixed(1)}`;
}

function loopPts(seed: number, cx = 50, cy = 50, rx = 47, ry = 44): [number, number][] {
  const rng = mulberry32(seed);
  const start = -2.6 + rng() * 0.6;
  const sweep = Math.PI * 2 + 0.5 + rng() * 0.3;
  const pts: [number, number][] = [];
  let dr = 0;
  for (let i = 0; i <= 30; i++) {
    const a = start + (sweep * i) / 30;
    dr = dr * 0.7 + (rng() - 0.5) * 0.05;
    const k = 1 + dr + (i / 30) * 0.06;
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return pts;
}

/*
 * Stretched SVG strokes keep their width via `vector-effect: non-scaling-stroke`, which also
 * makes dash lengths screen pixels. So each loop measures itself and publishes its on-screen
 * length as --len; CSS uses it to animate the pencil drawing the loop.
 */
const loopObserver =
  typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver((entries) => {
        for (const e of entries) setDashLength(e.target as SVGSVGElement, e.contentRect.width, e.contentRect.height);
      })
    : null;

function setDashLength(el: SVGSVGElement, w: number, hgt: number): void {
  if (w < 1 || hgt < 1) return;
  let len: number;
  if (el.dataset.kind === 'line') len = w * 2.3;
  else {
    const a = w / 2;
    const b = hgt / 2;
    len = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b))) * 1.16;
  }
  el.style.setProperty('--len', String(Math.ceil(len + 4)));
}

function observe(el: SVGSVGElement): SVGSVGElement {
  loopObserver?.observe(el);
  return el;
}

/** A red-pencil loop that stretches over its parent; drawn in when its parent gets `.on/.active/.ready`. */
export function pencilLoop(seed: number, color = ACCENT, width = 2.4): SVGSVGElement {
  const a = smoothPath(loopPts(seed));
  const b = smoothPath(loopPts(seed + 7, 50.5, 49.5, 46, 45));
  return observe(
    svg(
      `<svg class="pencil-loop" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">` +
        `<path d="${a}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" vector-effect="non-scaling-stroke" opacity="0.9"/>` +
        `<path d="${b}" fill="none" stroke="${color}" stroke-width="${(width * 0.6).toFixed(2)}" stroke-linecap="round" vector-effect="non-scaling-stroke" opacity="0.45"/>` +
        `</svg>`,
    ),
  );
}

/** Wobbly underline for the title. */
export function pencilUnderline(seed: number, color = ACCENT): SVGSVGElement {
  const rng = mulberry32(seed);
  const pts: [number, number][] = [];
  for (let i = 0; i <= 12; i++) pts.push([2 + i * 8, 8 + Math.sin(i * 0.9) * 2 + (rng() - 0.5) * 2 - i * 0.25]);
  const back: [number, number][] = [];
  for (let i = 0; i <= 8; i++) back.push([92 - i * 9, 11 + Math.sin(i * 1.3) * 1.5 + (rng() - 0.5) * 1.5]);
  return observe(
    svg(
      `<svg class="pencil-underline" data-kind="line" viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true" focusable="false">` +
        `<path d="${smoothPath(pts)}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" vector-effect="non-scaling-stroke"/>` +
        `<path d="${smoothPath(back)}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke" opacity="0.6"/>` +
        `</svg>`,
    ),
  );
}

/** Outline path for the speech bubble at an exact pixel size, with a little tail. */
export function bubbleOutline(w: number, hgt: number, tail: 'left' | 'up', seed: number): string {
  const rng = mulberry32(seed);
  const r = Math.min(16, hgt / 2.4);
  const j = () => (rng() - 0.5) * 1.6;
  const pts: [number, number][] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= 4; i++) {
      const a = a0 + (i / 4) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r + j() * 0.4, cy + Math.sin(a) * r + j() * 0.4]);
    }
  };
  // Start top-left, go clockwise.
  corner(r, r, Math.PI);
  if (tail === 'up') {
    pts.push([22, j()], [28, -11], [36, j()]);
  }
  for (let x = 40; x < w - r; x += 40) pts.push([x, j()]);
  corner(w - r, r, -Math.PI / 2);
  for (let y = r + 24; y < hgt - r; y += 24) pts.push([w + j(), y]);
  corner(w - r, hgt - r, 0);
  for (let x = w - r - 40; x > r; x -= 40) pts.push([x, hgt + j()]);
  corner(r, hgt - r, Math.PI / 2);
  if (tail === 'left') {
    const ty = Math.min(hgt - r - 6, 30);
    pts.push([j(), ty + 8], [-13, ty - 2], [j(), ty - 6]);
  }
  for (let y = hgt - r - 24; y > r; y -= 24) pts.push([j(), y]);
  pts.push(pts[0]);
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) d += ` L${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)}`;
  return d + ' Z';
}

const ICON = (body: string) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="${INK}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  pause: ICON('<path d="M8.5 5.5c.3 4.4-.2 8.6 0 13"/><path d="M15.6 5.2c-.2 4.5.2 8.8 0 13.2"/>'),
  play: ICON('<path d="M8 5.3c4.3 2.1 7.4 4.3 10.4 6.8-3.1 2.4-6.2 4.6-10.4 6.7-.2-4.6-.3-8.9 0-13.5z"/>'),
  soundOn: ICON(
    '<path d="M4 9.8c1.4-.1 2.6 0 3.8 0 1.8-1.6 3.4-3 5.2-4.3.2 4.4.2 8.6 0 13-1.8-1.4-3.4-2.7-5.2-4.3H4c-.2-1.5-.1-2.9 0-4.4z"/><path d="M16.3 9.1c1.1 1.8 1.1 3.9 0 5.8"/><path d="M18.8 6.6c2.2 3.4 2.2 7.4 0 10.8"/>',
  ),
  soundOff: ICON(
    '<path d="M4 9.8c1.4-.1 2.6 0 3.8 0 1.8-1.6 3.4-3 5.2-4.3.2 4.4.2 8.6 0 13-1.8-1.4-3.4-2.7-5.2-4.3H4c-.2-1.5-.1-2.9 0-4.4z"/><path d="M16.2 9.4l4.6 5.2"/><path d="M20.7 9.3l-4.4 5.4"/>',
  ),
  pencil: ICON('<path d="M4.6 19.5l1-4.4L15.9 4.6c1-.9 2.3-.8 3.2.2.9 1 .9 2.2 0 3.2L8.8 18.4z"/><path d="M13.9 6.6l3.3 3.3"/><path d="M4.6 19.5l4.1-1"/>'),
};
