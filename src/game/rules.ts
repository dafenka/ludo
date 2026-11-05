import { FINISH, HOME_ENTRY, LAST_TRACK, SAFE_INDICES, YARD, trackIndexOf } from './board';
import {
  PLAYER_ORDER,
  type ActionResult,
  type ExtraTurnReason,
  type GameEvent,
  type GameSetup,
  type GameState,
  type Move,
  type PawnId,
  type PawnState,
  type PlayerId,
  type PlayerState,
  type Rng,
  type TurnChangeReason,
} from './types';

export const PAWNS_PER_PLAYER = 4;

export const pawnIdOf = (player: PlayerId, index: number): PawnId => `${player}-${index}`;

const zeroes = (): Record<PlayerId, number> => ({ red: 0, green: 0, blue: 0, yellow: 0 });

export function createGame(setup: GameSetup): GameState {
  const players: PlayerState[] = [];
  for (const id of PLAYER_ORDER) {
    const seat = setup.seats.find((s) => s.player === id);
    if (!seat || seat.kind === 'empty') continue;
    players.push({
      id,
      controller: seat.kind,
      pawns: Array.from({ length: PAWNS_PER_PLAYER }, (_, index) => ({
        id: pawnIdOf(id, index),
        owner: id,
        index,
        progress: YARD,
      })),
    });
  }
  if (players.length < 2) throw new Error('A game needs at least two seated players.');
  return {
    players,
    turn: 0,
    phase: 'roll',
    diceValue: null,
    consecutiveSixes: 0,
    winner: null,
    stats: { rolls: zeroes(), captures: zeroes(), lost: zeroes() },
    moveCount: 0,
  };
}

export function cloneState(s: GameState): GameState {
  return {
    ...s,
    players: s.players.map((p) => ({ ...p, pawns: p.pawns.map((pw) => ({ ...pw })) })),
    stats: { rolls: { ...s.stats.rolls }, captures: { ...s.stats.captures }, lost: { ...s.stats.lost } },
  };
}

export function currentPlayer(state: GameState): PlayerState {
  return state.players[state.turn];
}

export function findPlayer(state: GameState, id: PlayerId): PlayerState | undefined {
  return state.players.find((p) => p.id === id);
}

export function findPawn(state: GameState, id: PawnId): PawnState | undefined {
  for (const p of state.players) {
    const pawn = p.pawns.find((pw) => pw.id === id);
    if (pawn) return pawn;
  }
  return undefined;
}

/** All pawns (any player) standing on a given global track index. */
export function pawnsOnTrack(state: GameState, index: number): PawnState[] {
  const out: PawnState[] = [];
  for (const p of state.players) {
    for (const pw of p.pawns) if (trackIndexOf(p.id, pw.progress) === index) out.push(pw);
  }
  return out;
}

export function finishedCount(player: PlayerState): number {
  return player.pawns.filter((p) => p.progress === FINISH).length;
}

/** Roll with an injected random source (Math.random in production, seeded in tests). */
export function rollDice(state: GameState, rng: Rng): ActionResult {
  const value = Math.min(6, Math.max(1, Math.floor(rng() * 6) + 1));
  return applyRoll(state, value);
}

/** Apply a known dice value. Exposed so online play can replay a roll decided elsewhere. */
export function applyRoll(state: GameState, value: number): ActionResult {
  if (state.phase !== 'roll') throw new Error(`Cannot roll during phase "${state.phase}".`);
  if (!Number.isInteger(value) || value < 1 || value > 6) throw new Error(`Invalid dice value ${value}.`);

  const s = cloneState(state);
  const events: GameEvent[] = [];
  const player = currentPlayer(s);
  s.stats.rolls[player.id] += 1;
  s.diceValue = value;
  s.consecutiveSixes = value === 6 ? s.consecutiveSixes + 1 : 0;

  // Three sixes in a row: the third roll is forfeited and the turn passes.
  if (s.consecutiveSixes >= 3) {
    events.push({ type: 'DiceRolled', player: player.id, value, sixesInRow: s.consecutiveSixes, forfeited: true });
    passTurn(s, events, 'three-sixes');
    return { state: s, events };
  }

  events.push({ type: 'DiceRolled', player: player.id, value, sixesInRow: s.consecutiveSixes, forfeited: false });
  s.phase = 'move';

  if (legalMoves(s).length === 0) {
    events.push({ type: 'NoLegalMoves', player: player.id, value });
    if (value === 6) {
      // A six still earns another roll even when nothing could move.
      s.phase = 'roll';
      events.push({ type: 'ExtraTurn', player: player.id, reasons: ['six'] });
    } else {
      passTurn(s, events, 'no-moves');
    }
  }
  return { state: s, events };
}

export function legalMoves(state: GameState): Move[] {
  if (state.phase !== 'move' || state.diceValue === null) return [];
  const player = currentPlayer(state);
  const d = state.diceValue;
  const moves: Move[] = [];

  for (const pawn of player.pawns) {
    const from = pawn.progress;
    if (from === FINISH) continue;

    let to: number;
    if (from === YARD) {
      if (d !== 6) continue; // leaving the yard needs a 6
      to = 0;
    } else {
      to = from + d;
      if (to > FINISH) continue; // entering the center needs an exact roll
    }

    const index = trackIndexOf(player.id, to);
    const landsOnSafe = index !== null && SAFE_INDICES.has(index);
    const captures = index !== null && !landsOnSafe ? capturableAt(state, player.id, index) : [];

    moves.push({
      pawnId: pawn.id,
      player: player.id,
      from,
      to,
      kind: from === YARD ? 'leave' : to === FINISH ? 'finish' : 'advance',
      captures,
      entersHome: from >= 0 && from <= LAST_TRACK && to >= HOME_ENTRY,
      landsOnSafe,
    });
  }
  return moves;
}

/**
 * Opponent pawns that a pawn landing on `index` would capture.
 *
 * Deliberate simplification of the blockade rule: a square holding two or more
 * pawns of one player cannot be captured, but it does NOT block movement —
 * other pawns may pass over it, or even land beside it, without effect.
 */
function capturableAt(state: GameState, mover: PlayerId, index: number): PawnId[] {
  const victims: PawnId[] = [];
  for (const p of state.players) {
    if (p.id === mover) continue;
    const here = p.pawns.filter((pw) => trackIndexOf(p.id, pw.progress) === index);
    if (here.length === 1) victims.push(here[0].id);
  }
  return victims;
}

export function applyMove(state: GameState, pawnId: PawnId): ActionResult {
  if (state.phase !== 'move') throw new Error(`Cannot move during phase "${state.phase}".`);
  const move = legalMoves(state).find((m) => m.pawnId === pawnId);
  if (!move) throw new Error(`Illegal move for pawn ${pawnId}.`);

  const s = cloneState(state);
  const events: GameEvent[] = [];
  const player = currentPlayer(s);
  const pawn = findPawn(s, pawnId)!;

  if (move.kind === 'leave') {
    pawn.progress = 0;
    events.push({ type: 'PawnLeftYard', player: player.id, pawn: pawn.id, to: 0 });
  } else {
    const total = move.to - move.from;
    for (let p = move.from + 1, step = 1; p <= move.to; p++, step++) {
      events.push({ type: 'PawnStepped', player: player.id, pawn: pawn.id, from: p - 1, to: p, step, total });
      if (p === HOME_ENTRY) events.push({ type: 'PawnHome', player: player.id, pawn: pawn.id });
    }
    pawn.progress = move.to;
  }

  for (const victimId of move.captures) {
    const victim = findPawn(s, victimId)!;
    const from = victim.progress;
    victim.progress = YARD;
    s.stats.captures[player.id] += 1;
    s.stats.lost[victim.owner] += 1;
    events.push({
      type: 'PawnCaptured',
      victim: victimId,
      victimOwner: victim.owner,
      by: pawn.id,
      byOwner: player.id,
      square: trackIndexOf(player.id, move.to)!,
      from,
      to: -1,
    });
  }

  s.moveCount += 1;

  if (move.to === FINISH) {
    const count = finishedCount(player);
    events.push({ type: 'PawnFinished', player: player.id, pawn: pawn.id, finishedCount: count });
    if (count === PAWNS_PER_PLAYER) {
      s.winner = player.id;
      s.phase = 'over';
      events.push({ type: 'GameWon', player: player.id });
      return { state: s, events };
    }
  }

  const reasons: ExtraTurnReason[] = [];
  if (s.diceValue === 6) reasons.push('six');
  if (move.captures.length > 0) reasons.push('capture');
  if (move.to === FINISH) reasons.push('finish');

  if (reasons.length > 0) {
    s.phase = 'roll';
    events.push({ type: 'ExtraTurn', player: player.id, reasons });
  } else {
    passTurn(s, events, 'normal');
  }
  return { state: s, events };
}

function passTurn(s: GameState, events: GameEvent[], reason: TurnChangeReason): void {
  const from = currentPlayer(s).id;
  s.turn = (s.turn + 1) % s.players.length;
  s.phase = 'roll';
  s.diceValue = null;
  s.consecutiveSixes = 0;
  events.push({ type: 'TurnChanged', from, to: currentPlayer(s).id, reason });
}

/** Light structural validation for states loaded from storage. */
export function isValidState(value: unknown): value is GameState {
  if (!value || typeof value !== 'object') return false;
  const s = value as GameState;
  if (!Array.isArray(s.players) || s.players.length < 2 || s.players.length > 4) return false;
  if (typeof s.turn !== 'number' || s.turn < 0 || s.turn >= s.players.length) return false;
  if (s.phase !== 'roll' && s.phase !== 'move' && s.phase !== 'over') return false;
  if (!s.stats || !s.stats.rolls || !s.stats.captures || !s.stats.lost) return false;
  for (const p of s.players) {
    if (!PLAYER_ORDER.includes(p.id) || (p.controller !== 'human' && p.controller !== 'bot')) return false;
    if (!Array.isArray(p.pawns) || p.pawns.length !== PAWNS_PER_PLAYER) return false;
    for (const pw of p.pawns) {
      if (typeof pw.progress !== 'number' || pw.progress < YARD || pw.progress > FINISH) return false;
      if (pw.owner !== p.id) return false;
    }
  }
  if (s.phase === 'move' && (s.diceValue === null || s.diceValue < 1 || s.diceValue > 6)) return false;
  return true;
}
