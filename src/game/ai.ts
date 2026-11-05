import { HOME_ENTRY, LAST_TRACK, SAFE_INDICES, TRACK_LENGTH, trackIndexOf } from './board';
import { currentPlayer, findPawn, legalMoves } from './rules';
import type { GameState, Move, PlayerId, Rng } from './types';

/** Share of turns where the bot just picks any legal move, to feel human. */
export const BOT_RANDOM_CHANCE = 0.1;

/** Bot "thinking" time range in ms (before the speed setting is applied). */
export const BOT_THINK_MS: readonly [number, number] = [600, 900];

/**
 * Is a square on the main track within reach (1–6 squares) of an opponent pawn
 * that is behind it and still has that square ahead on its own route?
 */
export function isThreatened(state: GameState, me: PlayerId, index: number): boolean {
  for (const p of state.players) {
    if (p.id === me) continue;
    for (const pw of p.pawns) {
      const at = trackIndexOf(p.id, pw.progress);
      if (at === null) continue;
      const dist = (index - at + TRACK_LENGTH) % TRACK_LENGTH;
      if (dist >= 1 && dist <= 6 && pw.progress + dist <= LAST_TRACK) return true;
    }
  }
  return false;
}

function ownPawnsAt(state: GameState, me: PlayerId, index: number, except: string): number {
  const player = state.players.find((p) => p.id === me);
  if (!player) return 0;
  return player.pawns.filter((pw) => pw.id !== except && trackIndexOf(me, pw.progress) === index).length;
}

function victimProgress(state: GameState, move: Move): number {
  return Math.max(...move.captures.map((id) => findPawn(state, id)?.progress ?? 0));
}

/** True when `move` takes a currently endangered pawn somewhere it is no longer in danger. */
function escapesDanger(state: GameState, move: Move): boolean {
  if (move.from < 0 || move.from > LAST_TRACK) return false;
  const fromIndex = trackIndexOf(move.player, move.from)!;
  if (SAFE_INDICES.has(fromIndex) || !isThreatened(state, move.player, fromIndex)) return false;
  if (move.to >= HOME_ENTRY || move.landsOnSafe) return true;
  const toIndex = trackIndexOf(move.player, move.to)!;
  // Joining an own pawn forms a blockade, which cannot be captured.
  if (ownPawnsAt(state, move.player, toIndex, move.pawnId) > 0) return true;
  return !isThreatened(state, move.player, toIndex);
}

function pick<T>(items: T[], rng: Rng): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

type Tier = (moves: Move[], state: GameState) => Move[];

/** Priority list from the spec; the first tier with any candidate wins. */
const TIERS: Tier[] = [
  // 1) finish a pawn
  (ms) => ms.filter((m) => m.kind === 'finish'),
  // 2) leave the yard on a 6
  (ms) => ms.filter((m) => m.kind === 'leave'),
  // 3) capture, preferring the victim that had travelled furthest
  (ms, s) => {
    const caps = ms.filter((m) => m.captures.length > 0);
    if (caps.length === 0) return [];
    const best = Math.max(...caps.map((m) => victimProgress(s, m)));
    return caps.filter((m) => victimProgress(s, m) === best);
  },
  // 4) enter the home column
  (ms) => ms.filter((m) => m.entersHome),
  // 5) move to a safe square
  (ms) => ms.filter((m) => m.landsOnSafe),
  // 6) move an endangered pawn out of danger
  (ms, s) => ms.filter((m) => escapesDanger(s, m)),
  // 7) move the pawn that has travelled furthest
  (ms) => {
    const best = Math.max(...ms.map((m) => m.from));
    return ms.filter((m) => m.from === best);
  },
];

/** Choose a move for the current (bot) player, or null when nothing can move. */
export function chooseMove(state: GameState, rng: Rng = Math.random): Move | null {
  const moves = legalMoves(state);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];
  if (rng() < BOT_RANDOM_CHANCE) return pick(moves, rng);
  for (const tier of TIERS) {
    const candidates = tier(moves, state);
    if (candidates.length > 0) return pick(candidates, rng); // small random tie-break
  }
  return pick(moves, rng);
}

/** Convenience for UIs: whose turn is it and is it a bot? */
export function isBotTurn(state: GameState): boolean {
  return state.phase !== 'over' && currentPlayer(state).controller === 'bot';
}
