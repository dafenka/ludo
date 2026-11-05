import { describe, expect, it } from 'vitest';
import { chooseMove } from '../src/game/ai';
import {
  FINISH,
  HOME_COLUMNS,
  SAFE_INDICES,
  START_INDEX,
  TRACK,
  TRACK_LENGTH,
  YARD_ORIGIN,
  progressForTrackIndex,
  trackIndexOf,
} from '../src/game/board';
import { diceRng, mulberry32 } from '../src/game/rng';
import { applyMove, applyRoll, createGame, findPawn, legalMoves, rollDice } from '../src/game/rules';
import { PLAYER_ORDER, type GameEvent, type GameSetup, type GameState, type PlayerId } from '../src/game/types';

const twoPlayers: GameSetup = {
  seats: [
    { player: 'red', kind: 'human' },
    { player: 'green', kind: 'bot' },
    { player: 'blue', kind: 'empty' },
    { player: 'yellow', kind: 'empty' },
  ],
};

const fourBots: GameSetup = { seats: PLAYER_ORDER.map((player) => ({ player, kind: 'bot' as const })) };

/** Build a state with explicit pawn progress per player (missing pawns stay in the yard). */
function withPawns(setup: GameSetup, pos: Partial<Record<PlayerId, number[]>>, turn: PlayerId = 'red'): GameState {
  const s = createGame(setup);
  for (const p of s.players) {
    const list = pos[p.id] ?? [];
    p.pawns.forEach((pw, i) => (pw.progress = list[i] ?? -1));
  }
  s.turn = s.players.findIndex((p) => p.id === turn);
  return s;
}

const types = (events: GameEvent[]) => events.map((e) => e.type);

describe('board geometry', () => {
  it('has 52 unique, connected track squares', () => {
    expect(TRACK).toHaveLength(TRACK_LENGTH);
    expect(new Set(TRACK.map(([c, r]) => `${c},${r}`)).size).toBe(52);
    for (let i = 0; i < TRACK.length; i++) {
      const [c1, r1] = TRACK[i];
      const [c2, r2] = TRACK[(i + 1) % TRACK.length];
      expect(Math.max(Math.abs(c1 - c2), Math.abs(r1 - r2))).toBe(1);
    }
  });

  it('puts each start square next to its yard and links the home column to the last track square', () => {
    for (const id of PLAYER_ORDER) {
      const [sc, sr] = TRACK[START_INDEX[id]];
      const [yc, yr] = YARD_ORIGIN[id];
      const dc = Math.max(yc - sc, 0, sc - (yc + 5));
      const dr = Math.max(yr - sr, 0, sr - (yr + 5));
      expect(dc + dr).toBe(1);
      const [lc, lr] = TRACK[trackIndexOf(id, 50)!];
      const [hc, hr] = HOME_COLUMNS[id][0];
      expect(Math.abs(lc - hc) + Math.abs(lr - hr)).toBe(1);
      expect(START_INDEX[id] === 0 || SAFE_INDICES.has(START_INDEX[id])).toBe(true);
      expect(progressForTrackIndex(id, START_INDEX[id])).toBe(0);
    }
  });
});

describe('turn order', () => {
  it('goes red → green → blue → yellow and skips empty seats', () => {
    const s = createGame({
      seats: [
        { player: 'red', kind: 'bot' },
        { player: 'green', kind: 'empty' },
        { player: 'blue', kind: 'human' },
        { player: 'yellow', kind: 'bot' },
      ],
    });
    expect(s.players.map((p) => p.id)).toEqual(['red', 'blue', 'yellow']);
    const r1 = applyRoll(s, 3); // nothing can move → turn passes
    expect(r1.state.players[r1.state.turn].id).toBe('blue');
    const r2 = applyRoll(r1.state, 2);
    expect(r2.state.players[r2.state.turn].id).toBe('yellow');
    const r3 = applyRoll(r2.state, 1);
    expect(r3.state.players[r3.state.turn].id).toBe('red');
  });

  it('refuses to start with fewer than two players', () => {
    expect(() => createGame({ seats: [{ player: 'red', kind: 'human' }] })).toThrow();
  });
});

describe('leaving the yard', () => {
  it('is not possible without a 6 and the turn passes', () => {
    for (const v of [1, 2, 3, 4, 5]) {
      const { state, events } = applyRoll(createGame(twoPlayers), v);
      expect(types(events)).toEqual(['DiceRolled', 'NoLegalMoves', 'TurnChanged']);
      expect(state.players[state.turn].id).toBe('green');
      expect(state.phase).toBe('roll');
    }
  });

  it('is possible on a 6, onto the start square, with an extra roll', () => {
    const rolled = rollDice(createGame(twoPlayers), diceRng([6]));
    const moves = legalMoves(rolled.state);
    expect(moves).toHaveLength(4);
    expect(moves.every((m) => m.kind === 'leave' && m.to === 0)).toBe(true);
    const { state, events } = applyMove(rolled.state, 'red-0');
    expect(findPawn(state, 'red-0')!.progress).toBe(0);
    expect(types(events)).toEqual(['PawnLeftYard', 'ExtraTurn']);
    expect(state.players[state.turn].id).toBe('red');
    expect(state.phase).toBe('roll');
  });
});

describe('captures', () => {
  it('captures an opponent on a non-safe square and grants an extra roll', () => {
    // red pawn at global 3; green pawn at global 5 (not safe)
    const greenAt5 = progressForTrackIndex('green', 5);
    const s = withPawns(twoPlayers, { red: [3], green: [greenAt5] });
    const rolled = applyRoll(s, 2);
    const move = legalMoves(rolled.state).find((m) => m.pawnId === 'red-0')!;
    expect(move.captures).toEqual(['green-0']);
    const { state, events } = applyMove(rolled.state, 'red-0');
    expect(findPawn(state, 'green-0')!.progress).toBe(-1);
    expect(findPawn(state, 'red-0')!.progress).toBe(5);
    expect(types(events)).toEqual(['PawnStepped', 'PawnStepped', 'PawnCaptured', 'ExtraTurn']);
    const extra = events.at(-1) as Extract<GameEvent, { type: 'ExtraTurn' }>;
    expect(extra.reasons).toEqual(['capture']);
    expect(state.stats.captures.red).toBe(1);
    expect(state.stats.lost.green).toBe(1);
  });

  it('never captures on a safe square', () => {
    for (const safe of [8, 21, 34, 47]) {
      const greenThere = progressForTrackIndex('green', safe);
      const redFrom = progressForTrackIndex('red', safe) - 4;
      const s = withPawns(twoPlayers, { red: [redFrom], green: [greenThere] });
      const rolled = applyRoll(s, 4);
      const move = legalMoves(rolled.state).find((m) => m.pawnId === 'red-0')!;
      expect(move.landsOnSafe).toBe(true);
      expect(move.captures).toEqual([]);
      const { state } = applyMove(rolled.state, 'red-0');
      expect(findPawn(state, 'green-0')!.progress).toBe(greenThere);
      expect(trackIndexOf('red', findPawn(state, 'red-0')!.progress)).toBe(safe);
    }
  });

  it('cannot capture a blockade of two pawns, but may pass or join it', () => {
    const g = progressForTrackIndex('green', 6);
    const s = withPawns(twoPlayers, { red: [2, 1], green: [g, g] });
    const rolled = applyRoll(s, 4);
    const land = legalMoves(rolled.state).find((m) => m.pawnId === 'red-0')!;
    expect(land.to).toBe(6);
    expect(land.captures).toEqual([]);
    const pass = legalMoves(rolled.state).find((m) => m.pawnId === 'red-1')!;
    expect(pass.to).toBe(5);
    const { state } = applyMove(rolled.state, 'red-0');
    expect(findPawn(state, 'green-0')!.progress).toBe(g);
    expect(findPawn(state, 'green-1')!.progress).toBe(g);
  });
});

describe('home column and finishing', () => {
  it('emits PawnHome when entering the home column', () => {
    const s = withPawns(twoPlayers, { red: [49] });
    const rolled = applyRoll(s, 3);
    const { events, state } = applyMove(rolled.state, 'red-0');
    expect(types(events)).toEqual(['PawnStepped', 'PawnStepped', 'PawnHome', 'PawnStepped', 'TurnChanged']);
    expect(findPawn(state, 'red-0')!.progress).toBe(52);
  });

  it('needs an exact roll to finish; overshooting pawns cannot move', () => {
    const s = withPawns(twoPlayers, { red: [53, 10] });
    const over = applyRoll(s, 4);
    const moves = legalMoves(over.state);
    expect(moves.map((m) => m.pawnId)).toEqual(['red-1']);

    const onlyOvershoot = withPawns(twoPlayers, { red: [53, 56, 56, 56] });
    const stuck = applyRoll(onlyOvershoot, 5);
    expect(types(stuck.events)).toEqual(['DiceRolled', 'NoLegalMoves', 'TurnChanged']);

    const exact = applyRoll(s, 3);
    const { state, events } = applyMove(exact.state, 'red-0');
    expect(findPawn(state, 'red-0')!.progress).toBe(FINISH);
    expect(types(events)).toEqual(['PawnStepped', 'PawnStepped', 'PawnStepped', 'PawnFinished', 'ExtraTurn']);
    expect((events.at(-1) as Extract<GameEvent, { type: 'ExtraTurn' }>).reasons).toEqual(['finish']);
  });

  it('declares a winner when the fourth pawn finishes', () => {
    const s = withPawns(twoPlayers, { red: [56, 56, 56, 54], green: [10] });
    const rolled = applyRoll(s, 2);
    const { state, events } = applyMove(rolled.state, 'red-3');
    expect(state.phase).toBe('over');
    expect(state.winner).toBe('red');
    expect(types(events).slice(-2)).toEqual(['PawnFinished', 'GameWon']);
    expect(() => applyRoll(state, 3)).toThrow();
  });
});

describe('sixes and extra turns', () => {
  it('forfeits the third consecutive six and passes the turn', () => {
    let s = withPawns(twoPlayers, { red: [10] });
    let r = applyRoll(s, 6);
    r = applyMove(r.state, 'red-0');
    expect(r.state.consecutiveSixes).toBe(1);
    r = applyRoll(r.state, 6);
    r = applyMove(r.state, 'red-0');
    expect(r.state.consecutiveSixes).toBe(2);
    const before = findPawn(r.state, 'red-0')!.progress;
    s = r.state;
    const third = applyRoll(s, 6);
    expect(types(third.events)).toEqual(['DiceRolled', 'TurnChanged']);
    expect((third.events[0] as Extract<GameEvent, { type: 'DiceRolled' }>).forfeited).toBe(true);
    expect((third.events[1] as Extract<GameEvent, { type: 'TurnChanged' }>).reason).toBe('three-sixes');
    expect(findPawn(third.state, 'red-0')!.progress).toBe(before);
    expect(third.state.players[third.state.turn].id).toBe('green');
    expect(third.state.consecutiveSixes).toBe(0);
  });

  it('gives an extra roll for a 6, and passes the turn on a plain move', () => {
    const s = withPawns(twoPlayers, { red: [10] });
    const six = applyMove(applyRoll(s, 6).state, 'red-0');
    expect(types(six.events).at(-1)).toBe('ExtraTurn');
    const plain = applyMove(applyRoll(s, 4).state, 'red-0');
    expect(types(plain.events).at(-1)).toBe('TurnChanged');
    expect(plain.state.players[plain.state.turn].id).toBe('green');
  });

  it('a non-six roll resets the six counter', () => {
    const s = withPawns(twoPlayers, { red: [10] });
    const a = applyMove(applyRoll(s, 6).state, 'red-0');
    const b = applyRoll(a.state, 2);
    expect(b.state.consecutiveSixes).toBe(0);
  });
});

describe('bot', () => {
  it('follows the priority list', () => {
    // finish beats everything
    let s = applyRoll(withPawns(twoPlayers, { red: [53, -1, 3] }), 3).state;
    expect(chooseMove(s, () => 0.5)!.kind).toBe('finish');
    // leaving the yard beats capturing
    const g = progressForTrackIndex('green', 9);
    s = applyRoll(withPawns(twoPlayers, { red: [3, -1], green: [g] }), 6).state;
    expect(chooseMove(s, () => 0.5)!.kind).toBe('leave');
    // capture when no leave/finish is available
    s = applyRoll(withPawns(twoPlayers, { red: [5, 20], green: [progressForTrackIndex('green', 9)] }), 4).state;
    expect(chooseMove(s, () => 0.5)!.captures).toEqual(['green-0']);
  });

  it('plays complete four-bot games without dead ends', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rng = mulberry32(seed);
      let s = createGame(fourBots);
      let guard = 0;
      while (s.phase !== 'over') {
        if (++guard > 20000) throw new Error(`game ${seed} did not finish`);
        if (s.phase === 'roll') s = rollDice(s, rng).state;
        else {
          const m = chooseMove(s, rng);
          expect(m).not.toBeNull();
          s = applyMove(s, m!.pawnId).state;
        }
      }
      expect(s.winner).not.toBeNull();
      const winner = s.players.find((p) => p.id === s.winner)!;
      expect(winner.pawns.every((p) => p.progress === FINISH)).toBe(true);
    }
  });
});
