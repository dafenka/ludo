import { BOT_THINK_MS, chooseMove } from './game/ai';
import { YARD } from './game/board';
import { applyMove, currentPlayer, legalMoves, rollDice } from './game/rules';
import type { GameSetup, GameState, Move, PawnId, PlayerId, Rng } from './game/types';
import type { Animator, LineKey } from './render/animator';
import type { Clock } from './render/clock';
import { CREATURE_NAME } from './render/creatures';
import type { Renderer } from './render/renderer';
import type { Hud } from './ui/hud';
import { T } from './ui/strings';

export interface SessionDeps {
  renderer: Renderer;
  animator: Animator;
  clock: Clock;
  hud: Hud;
  rng: Rng;
  /** Duration multiplier from the speed setting. */
  speed(): number;
  /** Play forced moves without waiting for a tap. */
  autoMove(): boolean;
  say(key: LineKey, player?: PlayerId): void;
  save(session: GameSession): void;
  gameOver(session: GameSession): void;
}

const IDLE_MS = 15000;

/**
 * One game in progress. The pure core decides; this class asks it for results,
 * hands the events to the animator, and only then lets the next player act.
 * Humans are never auto-moved, even with a single legal move.
 */
export class GameSession {
  state: GameState;
  elapsedMs: number;
  private input: 'none' | 'roll' | 'move' = 'none';
  private legal: Move[] = [];
  private idleSince = 0;
  private alive = true;
  private ready = false;
  private lastActor: PlayerId | null = null;

  constructor(
    private deps: SessionDeps,
    readonly setup: GameSetup,
    readonly you: PlayerId | null,
    state: GameState,
    elapsedMs = 0,
  ) {
    this.state = state;
    this.elapsedMs = elapsedMs;
  }

  get acceptsRoll(): boolean {
    return this.input === 'roll';
  }

  get choosing(): boolean {
    return this.input === 'move';
  }

  get legalIds(): PawnId[] {
    return this.legal.map((m) => m.pawnId);
  }

  /** Hint shown while the turn passes to someone else, before their own prompt appears. */
  turnHint(p: PlayerId): string {
    return this.isHuman(p) ? '' : T.hintBot(CREATURE_NAME[p]);
  }

  isHuman(p: PlayerId): boolean {
    return this.state.players.some((pl) => pl.id === p && pl.controller === 'human');
  }

  /** True while this player still has a pawn waiting in the yard. */
  hasPawnInYard(p: PlayerId): boolean {
    return this.state.players.some((pl) => pl.id === p && pl.pawns.some((pw) => pw.progress === YARD));
  }

  private isYou(p: PlayerId): boolean {
    if (this.you) return this.you === p;
    return this.state.players.filter((pl) => pl.controller === 'human').length === 1 && this.isHuman(p);
  }

  async begin(resumed: boolean): Promise<void> {
    const { renderer, hud } = this.deps;
    renderer.setGame(this.state);
    const humans = this.state.players.filter((p) => p.controller === 'human');
    renderer.focusPlayer(this.you ?? humans[0]?.id ?? this.state.players[0].id, true, true);
    hud.setPlayers(this.state, this.you);
    hud.setRollEnabled(false);
    hud.setHint(T.skipIntro);
    await renderer.playIntro(this.deps.speed());
    if (!this.alive) return;
    this.ready = true;
    this.deps.say(resumed ? 'resume' : 'start');
    this.next();
  }

  stop(): void {
    this.alive = false;
    this.input = 'none';
    this.legal = [];
    this.deps.renderer.setSelectable([]);
  }

  private next(): void {
    if (!this.alive) return;
    const s = this.state;
    const { hud, renderer } = this.deps;
    hud.updateFinished(s);
    if (s.phase === 'over') {
      this.input = 'none';
      hud.setRollEnabled(false);
      hud.setHint('');
      this.deps.gameOver(this);
      return;
    }
    const p = currentPlayer(s);
    hud.setTurn(p.id);
    renderer.setTurn(p.id);
    renderer.focusPlayer(p.id, p.controller === 'human');
    // Passing the phone: announce whose turn it is when it moves to another human.
    const humanCount = s.players.filter((pl) => pl.controller === 'human').length;
    if (p.controller === 'human' && humanCount > 1 && this.lastActor !== p.id) hud.toast(p.id);
    this.lastActor = p.id;
    if (renderer.die.player !== p.id) renderer.placeDie(p.id);
    const name = CREATURE_NAME[p.id];
    if (p.controller === 'human') {
      this.idleSince = this.deps.clock.now;
      if (s.phase === 'roll') {
        this.input = 'roll';
        hud.setRollEnabled(true);
        renderer.die.waiting = true;
        hud.setHint(this.isYou(p.id) ? T.hintRollYou : T.hintRoll(name));
      } else {
        this.legal = legalMoves(s);
        // Moves that end up identical (e.g. any yard pawn on a 6) count as one choice.
        const distinct = new Set(this.legal.map((m) => `${m.from}>${m.to}`));
        renderer.setSelectable(this.legal);
        if (this.deps.autoMove() && distinct.size === 1) {
          hud.setHint(T.hintAuto);
          void this.autoMove(this.legal[0].pawnId);
        } else {
          this.input = 'move';
          hud.setHint(T.hintChoose);
          hud.announce(T.heardChoose(this.spokenMoves(p.pawns.map((pw) => pw.id))), true);
        }
      }
    } else {
      hud.setRollEnabled(false);
      hud.setHint(T.hintBot(name));
      void (s.phase === 'roll' ? this.botRoll() : this.botMove());
    }
  }

  /** The choices in words, by the number key that picks them. */
  private spokenMoves(pawns: PawnId[]): string {
    const what = (m: Move): string =>
      m.kind === 'leave' ? T.heardLeave : m.kind === 'finish' ? T.heardFinish : m.captures.length > 0 ? T.heardCapture : T.heardForward;
    return this.legal.map((m) => `${pawns.indexOf(m.pawnId) + 1}: ${what(m)}.`).join(' ');
  }

  /** LEMPAR DADU (button, die tap or keyboard). */
  roll(): void {
    if (this.input !== 'roll') return;
    this.input = 'none';
    this.deps.hud.setRollEnabled(false);
    this.deps.renderer.die.waiting = false;
    this.deps.renderer.wakeMascot();
    void this.doRoll();
  }

  /** Tap on a highlighted pawn. Returns true when the move was accepted. */
  choose(id: PawnId): boolean {
    if (this.input !== 'move' || !this.legal.some((m) => m.pawnId === id)) return false;
    this.input = 'none';
    this.legal = [];
    this.deps.renderer.setSelectable([]);
    this.deps.renderer.hover = null;
    this.deps.renderer.wakeMascot();
    this.deps.hud.setHint('');
    void this.doMove(id);
    return true;
  }

  /** Keyboard 1–4: the current player's pawn with that number. */
  chooseIndex(i: number): boolean {
    const p = currentPlayer(this.state);
    const pawn = p.pawns[i];
    return pawn ? this.choose(pawn.id) : false;
  }

  private async doRoll(): Promise<void> {
    const p = currentPlayer(this.state);
    this.deps.hud.setHint(p.controller === 'bot' ? T.hintBot(CREATURE_NAME[p.id]) : '');
    const res = rollDice(this.state, this.deps.rng);
    this.state = res.state;
    this.deps.save(this); // before the show: closing the tab halfway must not hand out a new throw
    await this.deps.animator.play(res.events);
    if (!this.alive) return;
    this.next();
  }

  private async doMove(id: PawnId): Promise<void> {
    const res = applyMove(this.state, id);
    this.state = res.state;
    // The winning move is the exception: it stays unsaved until the win is counted, so a closed tab can play it again.
    if (this.state.phase !== 'over') this.deps.save(this);
    await this.deps.animator.play(res.events);
    if (!this.alive) return;
    this.next();
  }

  /** "Matic": show which pawn will go for a beat, then walk it without a tap. */
  private async autoMove(id: PawnId): Promise<void> {
    await this.deps.clock.wait(this.deps.speed() * 560);
    if (!this.alive) return;
    this.legal = [];
    this.deps.renderer.setSelectable([]);
    this.deps.hud.setHint('');
    await this.doMove(id);
  }

  private async botRoll(): Promise<void> {
    await this.deps.clock.wait(this.deps.speed() * (420 + Math.random() * 220));
    if (!this.alive) return;
    await this.doRoll();
  }

  private async botMove(): Promise<void> {
    const moves = legalMoves(this.state);
    if (moves.length > 1 && Math.random() < 0.35) this.deps.say('botThinking');
    const [lo, hi] = BOT_THINK_MS;
    this.deps.renderer.setThinking(currentPlayer(this.state).id);
    await this.deps.clock.wait(this.deps.speed() * (lo + Math.random() * (hi - lo)));
    if (!this.alive) return;
    this.deps.renderer.setThinking(null);
    const m = chooseMove(this.state, this.deps.rng) ?? moves[0];
    await this.doMove(m.pawnId);
  }

  update(dt: number): void {
    if (!this.alive || !this.ready) return;
    if (this.state.phase !== 'over') this.elapsedMs += dt;
    if (this.input !== 'none' && this.deps.clock.now - this.idleSince > IDLE_MS) {
      this.idleSince = this.deps.clock.now;
      this.deps.say('idle');
      this.deps.renderer.mascotMood('sleep', 0);
    }
  }
}
