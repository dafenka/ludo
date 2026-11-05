import type { PlayerId } from './types';

/** [col, row] on the 15×15 grid, origin top-left. */
export type Cell = readonly [number, number];

export const BOARD_SIZE = 15;
export const TRACK_LENGTH = 52;

/** Progress milestones (see PawnState.progress). */
export const YARD = -1;
export const LAST_TRACK = 50;
export const HOME_ENTRY = 51;
export const FINISH = 56;

/** Main track, index 0..51, exactly as specified. */
export const TRACK: readonly Cell[] = [
  [1, 6], [2, 6], [3, 6], [4, 6], [5, 6], [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0], [7, 0], [8, 0],
  [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6], [14, 7], [14, 8],
  [13, 8], [12, 8], [11, 8], [10, 8], [9, 8], [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14], [7, 14], [6, 14],
  [6, 13], [6, 12], [6, 11], [6, 10], [6, 9], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8], [0, 7], [0, 6],
];

export const START_INDEX: Readonly<Record<PlayerId, number>> = { red: 0, green: 13, blue: 26, yellow: 39 };

/** Safe squares (global track indices). Pawns here can never be captured. */
export const SAFE_INDICES: ReadonlySet<number> = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

/** Non-start safe squares, drawn with a small star. */
export const STAR_INDICES: readonly number[] = [8, 21, 34, 47];

/** Home columns, 5 squares each, ordered from the entrance towards the center. */
export const HOME_COLUMNS: Readonly<Record<PlayerId, readonly Cell[]>> = {
  red: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  green: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
  yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
};

/** Top-left cell of each 6×6 yard. */
export const YARD_ORIGIN: Readonly<Record<PlayerId, Cell>> = {
  red: [0, 0],
  green: [9, 0],
  blue: [9, 9],
  yellow: [0, 9],
};

/** Global track index for a pawn's progress, or null when it is not on the main track. */
export function trackIndexOf(player: PlayerId, progress: number): number | null {
  if (progress < 0 || progress > LAST_TRACK) return null;
  return (START_INDEX[player] + progress) % TRACK_LENGTH;
}

/** Inverse of trackIndexOf for a given player (progress 0..51 relative to their start). */
export function progressForTrackIndex(player: PlayerId, index: number): number {
  return (index - START_INDEX[player] + TRACK_LENGTH) % TRACK_LENGTH;
}

export function isSafeIndex(index: number): boolean {
  return SAFE_INDICES.has(index);
}
