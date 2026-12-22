import { describe, expect, it } from 'vitest';
import type { Move } from '../src/game/types';
import { spokenMoves } from '../src/ui/spoken';

const pawns = ['red-0', 'red-1', 'red-2', 'red-3'];
const move = (i: number, from: number, to: number, more: Partial<Move> = {}): Move => ({
  pawnId: pawns[i],
  player: 'red',
  from,
  to,
  kind: 'advance',
  captures: [],
  entersHome: false,
  landsOnSafe: false,
  ...more,
});

describe('choices for screen readers', () => {
  it('names how far each pawn still has to go, so no two choices sound alike', () => {
    const text = spokenMoves([move(0, 3, 7), move(1, 10, 14), move(2, 40, 44)], pawns);
    expect(text).toBe('1: sisa 53 langkah, maju. 2: sisa 46 langkah, maju. 3: sisa 16 langkah, maju.');
  });

  it('says what a move does', () => {
    const text = spokenMoves(
      [
        move(0, -1, 0, { kind: 'leave' }),
        move(1, 2, 8, { landsOnSafe: true }),
        move(2, 48, 54, { entersHome: true }),
        move(3, 50, 56, { kind: 'finish' }),
      ],
      pawns,
    );
    expect(text).toBe('1: keluar kandang. 2: sisa 54 langkah, maju ke petak aman. 3: sisa 8 langkah, maju ke jalur rumah. 4: sisa 6 langkah, masuk rumah.');
    expect(spokenMoves([move(1, 10, 14, { captures: ['blue-1'] })], pawns)).toBe('2: sisa 46 langkah, maju dan memulangkan gundu lawan.');
  });

  it('names pawns that stand together only once', () => {
    const leave = { kind: 'leave' as const };
    expect(spokenMoves([move(0, -1, 0, leave), move(1, -1, 0, leave), move(3, 20, 26)], pawns)).toBe('1: keluar kandang. 4: sisa 36 langkah, maju.');
  });
});
