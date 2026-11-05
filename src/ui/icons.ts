import type { PlayerId } from '../game/types';
import { type Mood, drawCreature } from '../render/creatures';
import { ctx2d, makeCanvas } from '../render/util';

const cache = new Map<string, string>();

/**
 * PNG data URL of a creature, drawn by the exact same function as the pawns,
 * so the chip, picker and win card always match the board.
 */
export function creatureImage(player: PlayerId, size = 64, mood: Mood = 'normal'): string {
  const key = `${player}:${size}:${mood}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const scale = 2;
  const c = makeCanvas(size * scale, size * scale);
  const ctx = ctx2d(c);
  ctx.translate((size * scale) / 2 - (player === 'red' ? size * 0.06 : 0), (size * scale) / 2 + size * 0.02);
  drawCreature(ctx, player, size * scale * 0.78, { look: [0.15, 0.3], blink: 0, mood, t: 0.4 });
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}
