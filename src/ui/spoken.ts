import { FINISH } from '../game/board';
import type { Move, PawnId } from '../game/types';
import { T } from './strings';

function describe(m: Move): string {
  if (m.kind === 'leave') return T.heardLeave;
  const what =
    m.kind === 'finish' ? T.heardFinish : m.captures.length > 0 ? T.heardCapture : m.entersHome ? T.heardHomeColumn : m.landsOnSafe ? T.heardSafe : T.heardForward;
  return `${T.heardLeft(FINISH - m.from)} ${what}`;
}

/**
 * The choices in words, by the number key that picks them. Each names how far that pawn still has to
 * go, so no two different choices sound alike. Pawns standing together are one choice: only the first is named.
 */
export function spokenMoves(moves: Move[], pawns: PawnId[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of moves) {
    const key = `${m.from}>${m.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`${pawns.indexOf(m.pawnId) + 1}: ${describe(m)}.`);
  }
  return out.join(' ');
}
