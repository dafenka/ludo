/**
 * Core game types. Pure data only — no DOM, no canvas — so the same core can
 * later run on a server or be synced between devices for an online mode.
 */

export type PlayerId = 'red' | 'green' | 'blue' | 'yellow';

/** Fixed turn order: red → green → blue → yellow. Empty seats are skipped. */
export const PLAYER_ORDER: readonly PlayerId[] = ['red', 'green', 'blue', 'yellow'];

export type Controller = 'human' | 'bot';
export type SeatKind = Controller | 'empty';

export interface SeatSetup {
  player: PlayerId;
  kind: SeatKind;
}

export interface GameSetup {
  seats: SeatSetup[];
}

/** Globally unique pawn id, e.g. "green-2". */
export type PawnId = string;

export interface PawnState {
  id: PawnId;
  owner: PlayerId;
  /** 0..3 — also the pawn's fixed spot inside its yard. */
  index: number;
  /**
   * Progress model:
   *  -1      in the yard
   *  0..50   on the main track (global index = (startIndex + progress) % 52)
   *  51..55  in the home column
   *  56      finished in the center (exact roll required)
   */
  progress: number;
}

export interface PlayerState {
  id: PlayerId;
  controller: Controller;
  pawns: PawnState[];
}

export type Phase = 'roll' | 'move' | 'over';

export interface GameStats {
  /** Dice rolls made by each player. */
  rolls: Record<PlayerId, number>;
  /** Opponent pawns each player has sent home. */
  captures: Record<PlayerId, number>;
  /** Own pawns each player has lost to captures. */
  lost: Record<PlayerId, number>;
}

export interface GameState {
  /** Seated players only, in turn order. */
  players: PlayerState[];
  /** Index into `players` of the player whose turn it is. */
  turn: number;
  phase: Phase;
  /** Last rolled value for the current turn (null right after a turn change). */
  diceValue: number | null;
  consecutiveSixes: number;
  winner: PlayerId | null;
  stats: GameStats;
  /** Number of completed moves, handy for saves and debugging. */
  moveCount: number;
}

export interface Move {
  pawnId: PawnId;
  player: PlayerId;
  from: number;
  to: number;
  kind: 'leave' | 'advance' | 'finish';
  /** Opponent pawns that would be sent home by this move. */
  captures: PawnId[];
  /** True when the move crosses from the main track into the home column. */
  entersHome: boolean;
  /** True when the destination is a safe square of the main track. */
  landsOnSafe: boolean;
}

export type ExtraTurnReason = 'six' | 'capture' | 'finish';
export type TurnChangeReason = 'normal' | 'no-moves' | 'three-sixes';

/**
 * Everything the renderer needs to animate a state transition, in order.
 * The renderer never reads rules; it only plays these.
 */
export type GameEvent =
  | { type: 'DiceRolled'; player: PlayerId; value: number; sixesInRow: number; forfeited: boolean }
  | { type: 'NoLegalMoves'; player: PlayerId; value: number }
  | { type: 'PawnLeftYard'; player: PlayerId; pawn: PawnId; to: number }
  | { type: 'PawnStepped'; player: PlayerId; pawn: PawnId; from: number; to: number; step: number; total: number }
  | {
      type: 'PawnCaptured';
      victim: PawnId;
      victimOwner: PlayerId;
      by: PawnId;
      byOwner: PlayerId;
      /** Global track index where the capture happened. */
      square: number;
      /** Victim's progress before the capture. */
      from: number;
      to: -1;
    }
  | { type: 'PawnHome'; player: PlayerId; pawn: PawnId }
  | { type: 'PawnFinished'; player: PlayerId; pawn: PawnId; finishedCount: number }
  | { type: 'ExtraTurn'; player: PlayerId; reasons: ExtraTurnReason[] }
  | { type: 'TurnChanged'; from: PlayerId; to: PlayerId; reason: TurnChangeReason }
  | { type: 'GameWon'; player: PlayerId };

export type GameEventType = GameEvent['type'];

/** Random source in [0, 1). Injected so tests can be deterministic. */
export type Rng = () => number;

export interface ActionResult {
  state: GameState;
  events: GameEvent[];
}
