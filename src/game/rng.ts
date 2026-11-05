import type { Rng } from './types';

/** Small, fast seeded PRNG (mulberry32). Deterministic for tests and for the hand-drawn art. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Production randomness. */
export const browserRng: Rng = () => Math.random();

/**
 * An Rng that yields the given dice faces (1..6) in order, then falls back to `fallback`.
 * Lets tests script exact rolls through the public rollDice(state, rng) API.
 */
export function diceRng(faces: number[], fallback: Rng = mulberry32(1)): Rng {
  const queue = [...faces];
  return () => {
    const face = queue.shift();
    if (face === undefined) return fallback();
    return (face - 1 + 0.5) / 6;
  };
}
