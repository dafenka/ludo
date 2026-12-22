import type { Sound } from '../audio';
import { TRACK } from '../game/board';
import type { GameEvent, PlayerId } from '../game/types';
import type { Clock } from './clock';
import { CREATURE_NAME, type Mood, SPECIES } from './creatures';
import { cellCenter, squareCenter, yardCenter } from './geometry';
import { ACCENT, INK, PLAYER_COLOR, PLAYER_DEEP } from './palette';
import type { Pt } from './pencil';
import type { PawnVisual, Renderer } from './renderer';
import { easeInOutSine, easeOutCubic, lerp, quadPoint } from './util';

export type LineKey =
  | 'start'
  | 'resume'
  | 'six'
  | 'capture'
  | 'captured'
  | 'homeColumn'
  | 'finished'
  | 'botThinking'
  | 'noMove'
  | 'win'
  | 'botWin'
  | 'idle'
  | 'idleChoose'
  | 'threeSixes';

export interface AnimatorHooks {
  say(key: LineKey, player?: PlayerId): void;
  isHuman(player: PlayerId): boolean;
  /** Duration multiplier: 1 = Santai, below 1 = Cepat. */
  speed(): number;
  onTurn(player: PlayerId): void;
  /** The die has come to rest. */
  onDice(player: PlayerId, value: number): void;
  onBoardChanged(): void;
}

type Ev<T extends GameEvent['type']> = Extract<GameEvent, { type: T }>;

/** Turns the core's events into the "living paper" moments, strictly one after another. */
export class Animator {
  private stepSide = 1;

  constructor(
    private r: Renderer,
    private clock: Clock,
    private sound: Sound,
    private hooks: AnimatorHooks,
  ) {}

  private d(ms: number): number {
    return ms * this.hooks.speed();
  }

  async play(events: GameEvent[]): Promise<void> {
    for (const e of events) await this.handle(e);
  }

  private async handle(e: GameEvent): Promise<void> {
    switch (e.type) {
      case 'DiceRolled':
        return this.diceRolled(e);
      case 'NoLegalMoves':
        this.hooks.say('noMove', e.player);
        this.moodFor(e.player, 'sad', 1100, (v) => v.loc.kind === 'yard');
        await this.clock.wait(this.d(1000));
        return;
      case 'PawnLeftYard':
        return this.leaveYard(e);
      case 'PawnStepped':
        return this.step(e);
      case 'PawnHome': {
        this.hooks.say('homeColumn', e.player);
        const hv = this.r.pawn(e.pawn);
        this.r.effects.sparkle(hv.x, hv.y, 0.6);
        this.sound.chime();
        return;
      }
      case 'PawnCaptured':
        return this.capture(e);
      case 'PawnFinished':
        return this.finish(e);
      case 'ExtraTurn':
        return this.extraTurn(e);
      case 'TurnChanged':
        return this.turnChanged(e);
      case 'GameWon':
        return this.win(e.player);
    }
  }

  /** Set a mood on some of a player's pawns for a while. */
  private moodFor(player: PlayerId, mood: Mood, ms: number, pick: (v: PawnVisual) => boolean = () => true): void {
    for (const v of this.r.pawns.values()) {
      if (v.owner !== player || v.controlled || !pick(v)) continue;
      v.mood = mood;
      v.moodUntil = this.clock.now + ms;
    }
  }

  /* --------------------------------------------------------------- dice */

  private async diceRolled(e: Ev<'DiceRolled'>): Promise<void> {
    const r = this.r;
    const die = r.die;
    if (die.player !== e.player) r.placeDie(e.player, true);
    r.newCircle(`${e.player}:${this.clock.now}`);
    die.waiting = false;
    die.rolled = false;
    die.circle = 0;
    die.rolling = true;
    die.appearTarget = 1;
    const [cx, cy] = yardCenter(e.player);
    const [lx, ly] = r.dieLaunch(e.player);
    const rollMs = r.is3D ? 580 : 450;
    die.result = e.value;
    die.rollStart = this.clock.now;
    die.rollDur = this.d(rollMs);
    r.cue('roll', [cx, cy]);
    const full = r.full;
    const spin = (Math.random() < 0.5 ? -1 : 1) * (full ? 7.5 : 0);
    let lastSwap = -1e9;
    die.trail = [];
    this.sound.dice();
    await this.clock.tween(this.d(rollMs), (t) => {
      const k = easeOutCubic(t);
      die.x = lerp(lx, cx, k);
      die.y = lerp(ly, cy, k);
      // Thrown in from above: lands, bounces twice, settles.
      die.z = full ? Math.abs(Math.cos(t * Math.PI * 2.5)) * Math.pow(1 - t, 1.3) : 0;
      die.rot = (1 - k) * spin;
      if (t < 0.8 && this.clock.now - lastSwap > 55) {
        let f = 1 + Math.floor(Math.random() * 6);
        if (f === die.face) f = (f % 6) + 1;
        die.face = f;
        lastSwap = this.clock.now;
      }
      if (t >= 0.8) die.face = e.value;
      die.trail.push([die.x, die.y - die.z]);
      if (die.trail.length > 10) die.trail.shift();
      die.trailAlpha = 1;
    });
    die.x = cx;
    die.y = cy;
    die.z = 0;
    die.rot = (Math.random() - 0.5) * 0.22;
    die.face = e.value;
    die.rolling = false;
    die.rolled = true;
    die.landAt = this.clock.now;
    this.sound.diceLand();
    this.sound.haptic(12);
    this.hooks.onDice(e.player, e.value);
    await this.clock.tween(this.d(260), (t) => (die.circle = t));

    if (e.forfeited) {
      r.effects.smoke(cx, cy);
      r.effects.stamp(cx, cy, 'HANGUS!', INK);
      this.sound.plop();
      this.hooks.say('threeSixes', e.player);
      await this.clock.wait(this.d(1100));
    } else if (e.value === 6) {
      r.effects.sparkle(cx, cy);
      r.cue('six', [cx, cy]);
      r.effects.stamp(cx, cy, 'ENAM!');
      this.sound.sparkle();
      if (this.hooks.isHuman(e.player)) this.hooks.say('six', e.player);
      await this.clock.wait(this.d(280));
    } else {
      await this.clock.wait(this.d(120));
    }
  }

  /* -------------------------------------------------------------- moves */

  /** One hop with an arc, squash & stretch, and a pencil-dot trail behind it. */
  private async hop(v: PawnVisual, to: Pt, dur: number, height: number, trail: boolean, release = true, crouch = false): Promise<void> {
    const from: Pt = [v.x, v.y];
    const full = this.r.full;
    const h = (full ? height : height * 0.45) * this.r.hopScale;
    const scale0 = v.scale;
    const scale1 = v.restScale;
    v.controlled = true;
    // Anticipation: a little crouch before the first jump of a move.
    if (crouch && full) {
      await this.clock.tween(this.d(80), (t) => {
        const k = Math.sin((t * Math.PI) / 2);
        v.sy = 1 - 0.11 * k;
        v.sx = 1 + 0.06 * k;
      });
    }
    let dots = 0;
    await this.clock.tween(dur, (t) => {
      v.x = lerp(from[0], to[0], t);
      v.y = lerp(from[1], to[1], t);
      v.z = 4 * h * t * (1 - t);
      v.scale = lerp(scale0, scale1, t);
      if (full) {
        const up = Math.sin(t * Math.PI);
        v.sx = 1 - up * 0.05;
        v.sy = 1 + up * 0.07;
        v.flap = Math.abs(Math.sin(t * Math.PI * 3));
      }
      // Each landing leaves a footprint of that creature, alternating left and right.
      if (trail && dots === 0 && t >= 0.93) {
        dots = 1;
        const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
        this.stepSide = -this.stepSide;
        const off = 0.13 * this.stepSide;
        this.r.effects.footprint(to[0] - Math.sin(ang) * off, to[1] + Math.cos(ang) * off + (this.r.is3D ? 0 : 0.3), ang, SPECIES[v.owner]);
      }
    });
    v.x = to[0];
    v.y = to[1];
    v.z = 0;
    v.sx = 1;
    v.sy = 1;
    v.flap = 0;
    v.scale = scale1;
    v.landAt = this.clock.now;
    v.controlled = !release;
  }

  private async leaveYard(e: Ev<'PawnLeftYard'>): Promise<void> {
    const v = this.r.pawn(e.pawn);
    const from: Pt = [v.x, v.y];
    this.r.setPawnProgress(e.pawn, e.to);
    const to = this.r.restOf(e.pawn);
    // Springing out of the yard.
    this.r.effects.bits(from[0], from[1], [PLAYER_COLOR[e.player], '#FFFFFF'], 8);
    this.r.effects.shock(from[0], from[1], PLAYER_COLOR[e.player], 1.1);
    this.sound.boing();
    this.sound.hop(1);
    await this.hop(v, to, this.d(360), 1.1, true, true, true);
    this.r.effects.shock(to[0], to[1], PLAYER_COLOR[e.player], 1);
    this.hooks.onBoardChanged();
  }

  private async step(e: Ev<'PawnStepped'>): Promise<void> {
    const v = this.r.pawn(e.pawn);
    this.r.setPawnProgress(e.pawn, e.to);
    const last = e.step === e.total;
    // Intermediate squares: hop through the middle; last square: land in the stack slot.
    const to = last || e.to >= 56 ? this.r.restOf(e.pawn) : squareCenter(e.player, e.to);
    if (!last) {
      // keep scale steady while passing over squares
      v.restScale = v.scale;
    }
    this.sound.hop(e.step);
    if (this.hooks.isHuman(e.player)) this.sound.haptic(last ? 10 : 4);
    // Walk rhythm: a beat of anticipation, brisk middle steps, a heavier final landing.
    const dur = 185 * (e.step === 1 ? 1.12 : 1) * (last ? 1.28 : e.total > 2 ? 0.9 : 1);
    // Stay "in hand" between squares so pawns being passed don't shuffle aside.
    await this.hop(v, to, this.d(dur), last ? 0.56 : 0.42, true, last, e.step === 1);
    if (last) {
      this.sound.land();
      this.hooks.onBoardChanged();
    }
  }

  /* ------------------------------------------------------------ capture */

  private async capture(e: Ev<'PawnCaptured'>): Promise<void> {
    const r = this.r;
    const victim = r.pawn(e.victim);
    const attacker = r.pawn(e.by);
    const at = cellCenter(TRACK[e.square]);
    r.effects.burst(at[0], at[1], [PLAYER_COLOR[e.byOwner], PLAYER_COLOR.yellow, '#FFFFFF']);
    this.sound.capture();
    this.sound.haptic([20, 40, 14]);
    r.cue('capture', at);
    r.effects.stamp(at[0], at[1], 'KENA!');
    r.effects.shock(at[0], at[1], ACCENT, 1.6);
    r.effects.bits(at[0], at[1], [PLAYER_COLOR[e.victimOwner], '#FFFFFF', PLAYER_COLOR[e.byOwner]], 10);
    // The victim's family in the yard looks on, sad.
    this.moodFor(e.victimOwner, 'sad', 1500, (v) => v.loc.kind === 'yard');
    if (this.hooks.isHuman(e.byOwner)) {
      this.hooks.say('capture', e.byOwner);
      r.mascotMood('happy', 1600);
    } else if (this.hooks.isHuman(e.victimOwner)) {
      this.hooks.say('captured', e.victimOwner);
      r.mascotMood('sad', 1600);
    }
    attacker.mood = 'happy';
    attacker.moodUntil = this.clock.now + 1000;
    victim.mood = 'dizzy';
    victim.moodUntil = 0;

    const from: Pt = [victim.x, victim.y];
    r.setPawnProgress(e.victim, -1);
    victim.controlled = true;
    const to = r.restOf(e.victim);
    const scale0 = victim.scale;
    const scale1 = victim.restScale;
    const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const mx = (from[0] + to[0]) / 2;
    const my = (from[1] + to[1]) / 2;
    // 2D: a big arc across the sheet. 3D: straight over the board, high in the air.
    const ctrl: Pt = r.is3D ? [mx, my] : [mx + (7.5 - mx) * 0.3, my - Math.max(2.2, dist * 0.6)];
    const arc = r.is3D ? 2.2 + dist * 0.2 : 0.5;
    const pts: Pt[] = [];
    const heights: number[] = [];
    for (let i = 0; i < 42; i++) {
      pts.push(quadPoint(from[0], from[1], ctrl[0], ctrl[1], to[0], to[1], i / 41));
      heights.push(Math.sin((i / 41) * Math.PI) * arc + 0.45);
    }
    const path = r.effects.addPath(pts, INK, r.is3D ? heights : undefined);
    this.sound.whoosh();
    const full = r.full;
    await this.clock.tween(this.d(full ? 980 : 620), (t) => {
      const k = easeInOutSine(t);
      const [x, y] = quadPoint(from[0], from[1], ctrl[0], ctrl[1], to[0], to[1], k);
      victim.x = x;
      victim.y = y;
      victim.z = Math.sin(k * Math.PI) * arc;
      victim.spin = full ? Math.sin(t * Math.PI * 2) * 0.22 * (1 - t) : 0;
      victim.scale = lerp(scale0, scale1, t) * (1 + Math.sin(t * Math.PI) * (full ? 0.12 : 0.05));
      path.reveal = k;
    });
    path.fade = 0;
    victim.x = to[0];
    victim.y = to[1];
    victim.z = 0;
    victim.spin = 0;
    victim.scale = scale1;
    victim.controlled = false;
    victim.landAt = this.clock.now;
    // Back in the yard: a thump, paper scraps, a dizzy moment, then a sulk.
    victim.mood = 'dizzy';
    victim.moodUntil = 0;
    r.effects.shock(to[0], to[1], PLAYER_COLOR[e.victimOwner], 1.5);
    r.effects.bits(to[0], to[1], [PLAYER_COLOR[e.victimOwner], '#FFFFFF'], 10);
    r.effects.smoke(to[0], to[1], 4);
    r.effects.stamp(to[0], to[1], 'PULANG!', INK);
    this.sound.plop();
    this.sound.haptic(18);
    if (this.hooks.isHuman(e.victimOwner)) this.sound.sad();
    this.hooks.onBoardChanged();
    await this.clock.wait(this.d(650));
    victim.mood = 'sad';
    victim.moodUntil = this.clock.now + 1300;
  }

  /* ------------------------------------------------------------- finish */

  private async finish(e: Ev<'PawnFinished'>): Promise<void> {
    const v = this.r.pawn(e.pawn);
    v.mood = 'happy';
    v.moodUntil = this.clock.now + 1500;
    this.r.effects.sparkle(v.x, v.y - 0.3, 0.75);
    this.r.effects.firework(7.5, 7.5, 1.4, [PLAYER_COLOR[e.player], PLAYER_COLOR.yellow, '#FFFFFF']);
    this.r.effects.shock(7.5, 7.5, PLAYER_COLOR[e.player], 2.2);
    this.r.effects.stamp(7.5, 7.5, 'SAMPAI!', PLAYER_DEEP[e.player]);
    this.sound.finish();
    this.sound.haptic(16);
    this.r.cue('finish', [v.x, v.y]);
    this.hooks.say('finished', e.player);
    await this.clock.tween(this.d(620), (t) => (v.crown = t));
    this.hooks.onBoardChanged();
  }

  private async extraTurn(e: Ev<'ExtraTurn'>): Promise<void> {
    const die = this.r.die;
    const [cx, cy] = yardCenter(e.player);
    this.r.effects.note(cx, cy - 1.25, 'lagi!');
    const c0 = die.circle;
    await this.clock.tween(this.d(320), (t) => (die.circle = c0 * (1 - t)));
    die.rolled = false;
    die.face = 0;
  }

  private async turnChanged(e: Ev<'TurnChanged'>): Promise<void> {
    const die = this.r.die;
    this.hooks.onTurn(e.to);
    die.appearTarget = 0;
    await this.clock.wait(this.d(150));
    this.r.placeDie(e.to);
    await this.clock.wait(this.d(220));
  }

  /* ---------------------------------------------------------------- win */

  private async win(player: PlayerId): Promise<void> {
    const r = this.r;
    this.sound.win();
    this.sound.haptic([25, 60, 25, 60, 45]);
    r.setCelebrating(player);
    r.showBanner('MENANG!', `${CREATURE_NAME[player]} juara!`, player);
    r.confetti();
    r.cue('win');
    const colors = [PLAYER_COLOR.red, PLAYER_COLOR.yellow, PLAYER_COLOR.green, PLAYER_COLOR.blue, '#FFFFFF'];
    for (let i = 0; i < (r.full ? 5 : 2); i++) {
      r.effects.firework(7.5 + (Math.random() - 0.5) * 9, 7.5 + (Math.random() - 0.5) * 9, 3.5 + Math.random() * 2, colors, i * 420);
    }
    r.mascotMood('cheer', 0);
    this.hooks.say(this.hooks.isHuman(player) ? 'win' : 'botWin', player);
    await this.clock.wait(this.d(2300));
  }
}
