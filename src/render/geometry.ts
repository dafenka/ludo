import { FINISH, HOME_COLUMNS, HOME_ENTRY, LAST_TRACK, TRACK, YARD_ORIGIN, type Cell, trackIndexOf } from '../game/board';
import type { PlayerId } from '../game/types';
import type { Pt } from './pencil';

/** Logical place of a pawn, used to compute resting positions and stacking. */
export type Loc =
  | { kind: 'yard' }
  | { kind: 'track'; index: number }
  | { kind: 'home'; step: number }
  | { kind: 'center' };

/** Pawn spots inside a yard: a 2×2 arrangement on the white inner square. */
export const YARD_SPOT_OFFSETS: readonly Pt[] = [
  [2, 2],
  [4, 2],
  [2, 4],
  [4, 4],
];

export const BOARD_CENTER: Pt = [7.5, 7.5];

/** Direction from the board center towards each player's home column / triangle. */
export const OUTWARD: Readonly<Record<PlayerId, Pt>> = {
  red: [-1, 0],
  green: [0, -1],
  blue: [1, 0],
  yellow: [0, 1],
};

export const cellCenter = (c: Cell): Pt => [c[0] + 0.5, c[1] + 0.5];

export function yardSpot(player: PlayerId, index: number): Pt {
  const [ox, oy] = YARD_ORIGIN[player];
  const [dx, dy] = YARD_SPOT_OFFSETS[index % 4];
  return [ox + dx, oy + dy];
}

export function yardCenter(player: PlayerId): Pt {
  const [ox, oy] = YARD_ORIGIN[player];
  return [ox + 3, oy + 3];
}

export function locOf(player: PlayerId, progress: number): Loc {
  if (progress < 0) return { kind: 'yard' };
  if (progress <= LAST_TRACK) return { kind: 'track', index: trackIndexOf(player, progress)! };
  if (progress < FINISH) return { kind: 'home', step: progress - HOME_ENTRY };
  return { kind: 'center' };
}

/** Center of the square a pawn occupies at `progress` (0..56). */
export function squareCenter(player: PlayerId, progress: number): Pt {
  if (progress <= LAST_TRACK) return cellCenter(TRACK[trackIndexOf(player, Math.max(0, progress))!]);
  if (progress < FINISH) return cellCenter(HOME_COLUMNS[player][progress - HOME_ENTRY]);
  return BOARD_CENTER;
}

/** Up to four resting slots inside a player's center triangle. */
export function centerSlot(player: PlayerId, slot: number): Pt {
  const [ox, oy] = OUTWARD[player];
  const px = -oy;
  const py = ox;
  // Three along the outer edge, one nearer the middle; spaced so crowns don't cover heads.
  const slots: Pt[] = [
    [1.2, -0.8],
    [1.2, 0.8],
    [1.2, 0],
    [0.55, 0],
  ];
  const [a, b] = slots[slot % 4];
  return [BOARD_CENTER[0] + ox * a + px * b, BOARD_CENTER[1] + oy * a + py * b];
}

export interface Stack {
  offsets: Pt[];
  scale: number;
}

const STACKS: Stack[] = [
  { offsets: [[0, 0]], scale: 1 },
  { offsets: [[-0.2, 0.03], [0.2, -0.03]], scale: 0.8 },
  { offsets: [[-0.2, -0.14], [0.2, -0.14], [0, 0.16]], scale: 0.7 },
  { offsets: [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.18], [0.2, 0.18]], scale: 0.64 },
];

/** Offsets for n pawns sharing one square. */
export function stackFor(n: number): Stack {
  if (n <= 4) return STACKS[Math.max(0, n - 1)];
  const offsets: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3) % 3;
    offsets.push([(col - 1) * 0.3, (row - 1) * 0.3]);
  }
  return { offsets, scale: 0.48 };
}

/** Where a pawn at `progress` will go next — used to aim its eyes. */
export function nextTarget(player: PlayerId, progress: number): Pt | null {
  if (progress < 0) return cellCenter(TRACK[trackIndexOf(player, 0)!]);
  if (progress >= FINISH) return null;
  return squareCenter(player, progress + 1);
}
