import { PLAYER_ORDER, type PlayerId } from '../game/types';
import { clamp } from './util';

export const PAPER = '#F7F0DC';
export const INK = '#4A3F35';
export const ACCENT = '#B5502F';
export const SHEET_WHITE = '#FFFDF6';

export const PLAYER_COLOR: Readonly<Record<PlayerId, string>> = {
  red: '#D08359',
  green: '#9DBE8C',
  yellow: '#EBC65C',
  blue: '#7FA8C9',
};

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
}

/** Linear mix of two hex colors. */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const mapPlayers = (fn: (c: string) => string): Record<PlayerId, string> =>
  Object.fromEntries(PLAYER_ORDER.map((p) => [p, fn(PLAYER_COLOR[p])])) as Record<PlayerId, string>;

/** Home-column shade. */
export const PLAYER_LIGHT = mapPlayers((c) => mix(c, '#FFFFFF', 0.42));
/** Deeper shade used as the home column fills in. */
export const PLAYER_DEEP = mapPlayers((c) => mix(c, INK, 0.16));
/** Darker accents for feet, ears and details. */
export const PLAYER_DARK = mapPlayers((c) => mix(c, INK, 0.34));
