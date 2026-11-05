import { HOME_COLUMNS, TRACK } from '../game/board';
import { PLAYER_ORDER, type GameState, type Move, type PawnId, type PlayerId } from '../game/types';
import { buildBoardArt, type BoardArt } from './boardArt';
import type { Clock, Tween } from './clock';
import { type Mood, type Pose, drawCreature } from './creatures';
import { type CirclePath, drawDie, drawMotionLines, drawResultCircle, makeLoopSquare, makeResultCircle } from './dice';
import { type DoodlePlan, drawDoodles, drawDoodlesLive, planDoodles } from './doodles';
import { Effects } from './effects';
import {
  type Loc,
  cellCenter,
  centerSlot,
  locOf,
  nextTarget,
  stackFor,
  yardCenter,
  yardSpot,
} from './geometry';
import { type Insets, type Layout, computeLayout, menuRegions } from './layout';
import { type MascotMood, drawMascot } from './mascot';
import { drawBanner, drawCrown, drawEraser } from './ornaments';
import { ACCENT, INK, PLAYER_COLOR, PLAYER_DEEP, PLAYER_LIGHT } from './palette';
import { paintPaper } from './paper';
import { type Pt, drawStroke } from './pencil';
import {
  type Rect,
  TAU,
  approach,
  clamp,
  clamp01,
  ctx2d,
  easeOutBack,
  easeOutBounce,
  easeOutCubic,
  hashString,
  lerp,
  makeCanvas,
  span,
} from './util';

export type Mode = 'menu' | 'game';
export type CueKind = 'roll' | 'six' | 'capture' | 'finish' | 'win';

/** Size of a pawn relative to a cell, by place. */
export const TRACK_SCALE = 0.86;
export const YARD_SCALE = 1.04;
export const CENTER_SCALE = 0.42;

export interface PawnVisual {
  id: PawnId;
  owner: PlayerId;
  index: number;
  progress: number;
  loc: Loc;
  /** Ground position in board units. */
  x: number;
  y: number;
  /** Hop height in board units. */
  z: number;
  /** Squash & stretch set by tweens. */
  sx: number;
  sy: number;
  scale: number;
  rest: Pt;
  restScale: number;
  controlled: boolean;
  mood: Mood;
  moodUntil: number;
  blinkAt: number;
  blinkStart: number;
  look: [number, number];
  phase: number;
  crown: number;
  landAt: number;
  flap: number;
  spin: number;
  arrived: number;
  introAt: number;
  glanceAt: number;
  glanceUntil: number;
  glance: [number, number];
  /** Smoothed velocity in board units/s (for leaning into hops). */
  vx: number;
  vy: number;
  px: number;
  py: number;
  lastLand: number;
}

export interface DieVisual {
  player: PlayerId | null;
  face: number;
  x: number;
  y: number;
  z: number;
  rot: number;
  appear: number;
  appearTarget: number;
  rolled: boolean;
  rolling: boolean;
  circle: number;
  circlePath: CirclePath;
  trail: Pt[];
  trailAlpha: number;
  landAt: number;
  waiting: boolean;
  /** Value being rolled, when the tumble started and how long it lasts (used by the 3D die). */
  result: number;
  rollStart: number;
  rollDur: number;
}

interface MascotState {
  mood: MascotMood;
  moodUntil: number;
  talkUntil: number;
  hopAt: number;
  blinkAt: number;
  blinkStart: number;
  appear: number;
  look: number;
}

interface IntroState {
  t: number;
  total: number;
  f: number;
  tween: Tween | null;
}

interface WipeState {
  snap: HTMLCanvasElement;
  pts: Pt[];
  cum: number[];
  len: number;
  done: number;
  target: number;
  ew: number;
  crumbs: { x: number; y: number; vx: number; vy: number; age: number; c: string }[];
}

interface BannerState {
  start: number;
  title: string;
  sub: string;
  color: string;
}

const INTRO_MS = 2600;

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx2dCache: CanvasRenderingContext2D | null = null;
  dpr = 1;
  layout: Layout;
  mode: Mode = 'menu';
  /** Gerakan: penuh (true) / sedikit (false). */
  full = true;
  /** True for the 3D paper diorama view. */
  readonly is3D: boolean = false;
  /** Hop height multiplier (3D hops a bit higher so it reads from a low camera). */
  hopScale = 1;

  protected safe: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  protected menuCard: Rect | null = null;
  protected paperLayer: HTMLCanvasElement | null = null;
  protected doodleLayer: HTMLCanvasElement | null = null;
  protected staticLayer: HTMLCanvasElement | null = null;
  protected art: BoardArt | null = null;
  protected plan: DoodlePlan = { doodles: [], sprinkles: [] };
  protected dirty = true;

  pawns = new Map<PawnId, PawnVisual>();
  die: DieVisual;
  protected mascotState: MascotState;
  readonly effects = new Effects();
  protected banner: BannerState | null = null;
  protected selectable = new Map<PawnId, Move>();
  hover: PawnId | null = null;
  protected deepen: Record<PlayerId, number[]> = { red: [0, 0, 0, 0, 0], green: [0, 0, 0, 0, 0], blue: [0, 0, 0, 0, 0], yellow: [0, 0, 0, 0, 0] };
  protected intro: IntroState | null = null;
  protected wipe: WipeState | null = null;
  protected arrivals = 0;
  /** Whose yard is circled as "your turn", and since when (for the draw-in). */
  protected activePlayer: PlayerId | null = null;
  protected activeAt = -1e9;
  /** A bot that is "thinking" gets a thought bubble over its yard. */
  protected thinking: PlayerId | null = null;
  protected thinkingAt = 0;
  protected yardLoops: Record<PlayerId, CirclePath> = {
    red: makeLoopSquare(11, 2.86),
    green: makeLoopSquare(12, 2.86),
    blue: makeLoopSquare(13, 2.86),
    yellow: makeLoopSquare(14, 2.86),
  };
  protected celebrating: PlayerId | null = null;
  protected seated: PlayerId[] = [];
  onLayout?: (layout: Layout) => void;

  constructor(
    canvas: HTMLCanvasElement,
    protected clock: Clock,
  ) {
    this.canvas = canvas;
    this.layout = computeLayout(window.innerWidth, window.innerHeight, this.safe);
    this.die = this.freshDie();
    this.mascotState = { mood: 'idle', moodUntil: 0, talkUntil: 0, hopAt: -1e9, blinkAt: 1500, blinkStart: -1e9, appear: 1, look: 0 };
  }

  protected freshDie(): DieVisual {
    return {
      player: null,
      face: 6,
      x: 0,
      y: 0,
      z: 0,
      rot: 0,
      appear: 0,
      appearTarget: 0,
      rolled: false,
      rolling: false,
      circle: 0,
      circlePath: makeResultCircle(1, 0.84, 0.76),
      trail: [],
      trailAlpha: 0,
      landAt: -1e9,
      waiting: false,
      result: 1,
      rollStart: -1e9,
      rollDur: 450,
    };
  }

  /* ------------------------------------------------------------ sizing */

  setSafeInsets(i: Insets): void {
    this.safe = i;
  }

  setMenuCard(r: Rect | null): void {
    const same =
      r && this.menuCard && Math.abs(r.x - this.menuCard.x) < 2 && Math.abs(r.y - this.menuCard.y) < 2 && Math.abs(r.w - this.menuCard.w) < 2 && Math.abs(r.h - this.menuCard.h) < 2;
    if (same) return;
    this.menuCard = r;
    if (this.mode === 'menu') this.dirty = true;
  }

  resize(w: number, h: number): void {
    const raw = window.devicePixelRatio || 1;
    let dpr = Math.min(raw, 2);
    const maxPixels = 8_300_000;
    if (w * h * dpr * dpr > maxPixels) dpr = Math.max(1, Math.sqrt(maxPixels / (w * h)));
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.layout = computeLayout(w, h, this.safe);
    this.dirty = true;
    this.onLayout?.(this.layout);
  }

  setMode(mode: Mode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.dirty = true;
  }

  /** Redraw cached layers (e.g. after web fonts arrive). */
  invalidate(): void {
    this.dirty = true;
  }

  protected ensureLayers(): void {
    if (!this.dirty) return;
    this.dirty = false;
    const { w, h } = this.layout;
    const dpr = this.dpr;
    const W = this.canvas.width;
    const H = this.canvas.height;
    this.paperLayer = makeCanvas(W, H);
    paintPaper(ctx2d(this.paperLayer), W, H, dpr);

    const regions =
      this.mode === 'game'
        ? this.layout.regions
        : this.menuCard
          ? menuRegions(w, h, this.menuCard)
          : [{ x: 0, y: 0, w, h }];
    this.plan = planDoodles(regions, this.layout.scale, this.mode === 'game' ? 202 : 404);
    this.doodleLayer = makeCanvas(W, H);
    const dctx = ctx2d(this.doodleLayer);
    dctx.scale(dpr, dpr);
    drawDoodles(dctx, this.plan);

    this.art = this.mode === 'game' ? buildBoardArt(this.layout.board.cell * dpr) : null;

    this.staticLayer = makeCanvas(W, H);
    const sctx = ctx2d(this.staticLayer);
    sctx.drawImage(this.paperLayer, 0, 0);
    sctx.drawImage(this.doodleLayer, 0, 0);
    if (this.art) {
      const b = this.layout.board;
      sctx.drawImage(this.art.fills, b.x * dpr, b.y * dpr, b.size * dpr, b.size * dpr);
      sctx.setTransform(dpr * b.cell, 0, 0, dpr * b.cell, b.x * dpr, b.y * dpr);
      for (const s of this.art.strokes) drawStroke(sctx, s);
      sctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }

  /* -------------------------------------------------------- coordinates */

  toScreen(u: number, v: number): Pt {
    const b = this.layout.board;
    return [b.x + u * b.cell, b.y + v * b.cell];
  }

  get cell(): number {
    return this.layout.board.cell;
  }

  /* ------------------------------------------------------------ pawns */

  /** Create visuals for a game and place every pawn where the state says, instantly. */
  setGame(state: GameState): void {
    this.pawns.clear();
    this.selectable.clear();
    this.thinking = null;
    this.effects.clear();
    this.banner = null;
    this.celebrating = null;
    this.hover = null;
    this.seated = state.players.map((p) => p.id);
    for (const k of PLAYER_ORDER) this.deepen[k] = [0, 0, 0, 0, 0];
    let k = 0;
    for (const p of state.players) {
      for (const pw of p.pawns) {
        const v: PawnVisual = {
          id: pw.id,
          owner: p.id,
          index: pw.index,
          progress: pw.progress,
          loc: locOf(p.id, pw.progress),
          x: 0,
          y: 0,
          z: 0,
          sx: 1,
          sy: 1,
          scale: 1,
          rest: [0, 0],
          restScale: 1,
          controlled: false,
          mood: 'normal',
          moodUntil: 0,
          blinkAt: this.clock.now + 800 + Math.random() * 3000,
          blinkStart: -1e9,
          look: [0, 0.2],
          phase: Math.random() * TAU,
          crown: pw.progress >= 56 ? 1 : 0,
          landAt: -1e9,
          flap: 0,
          spin: 0,
          arrived: k,
          introAt: 0,
          glanceAt: this.clock.now + 2000 + Math.random() * 5000,
          glanceUntil: 0,
          glance: [0, 0],
          vx: 0,
          vy: 0,
          px: 0,
          py: 0,
          lastLand: -1e9,
        };
        this.pawns.set(pw.id, v);
        k++;
      }
    }
    this.arrivals = k;
    this.computeRest();
    for (const v of this.pawns.values()) {
      v.x = v.rest[0];
      v.y = v.rest[1];
      v.scale = v.restScale;
      v.px = v.x;
      v.py = v.y;
    }
    for (const p of state.players) {
      const deep = Math.max(0, ...p.pawns.map((pw) => (pw.progress >= 56 ? 5 : pw.progress >= 51 ? pw.progress - 50 : 0)));
      this.deepen[p.id] = [0, 1, 2, 3, 4].map((i) => (i < deep ? 0.6 : 0));
    }
    const cur = state.players[state.turn].id;
    this.placeDie(cur, true);
    this.setTurn(cur, true);
    this.die.rolled = state.phase === 'move' && state.diceValue !== null;
    this.die.face = this.die.rolled ? state.diceValue! : 0;
    this.die.circle = this.die.rolled ? 1 : 0;
  }

  pawn(id: PawnId): PawnVisual {
    const v = this.pawns.get(id);
    if (!v) throw new Error(`No visual for ${id}`);
    return v;
  }

  /** Update a pawn's logical place (after a step, capture, finish…). */
  setPawnProgress(id: PawnId, progress: number): void {
    const v = this.pawn(id);
    v.progress = progress;
    v.loc = locOf(v.owner, progress);
    v.arrived = ++this.arrivals;
  }

  /** Where a pawn would rest right now, given everyone else (updates its restScale too). */
  restOf(id: PawnId): Pt {
    this.computeRest(id);
    const v = this.pawn(id);
    return [v.rest[0], v.rest[1]];
  }

  setThinking(p: PlayerId | null): void {
    if (p !== this.thinking) this.thinkingAt = this.clock.now;
    this.thinking = p;
  }

  setSelectable(moves: Move[]): void {
    this.selectable.clear();
    for (const m of moves) this.selectable.set(m.pawnId, m);
  }

  /** Board point a selectable move would land on (for eye direction and markers). */
  destination(m: Move): Pt {
    if (m.to >= 56) return centerSlot(m.player, 2);
    return nextTarget(m.player, m.to - 1) ?? yardCenter(m.player);
  }

  isSelectable(id: PawnId): boolean {
    return this.selectable.has(id);
  }

  setCelebrating(p: PlayerId | null): void {
    this.celebrating = p;
  }

  /** Lazily created so a WebGL subclass never asks its canvas for a 2D context. */
  protected get ctx(): CanvasRenderingContext2D {
    if (!this.ctx2dCache) this.ctx2dCache = ctx2d(this.canvas);
    return this.ctx2dCache;
  }

  /** 3D only: take this player's seat at the table (humans only). */
  focusPlayer(_player: PlayerId, _human: boolean, _instant = false): void {}

  /** 3D only: camera punch and shake for the big moments. */
  cue(_kind: CueKind, _at?: Pt): void {}

  /** Game-time speed multiplier (3D slows time for the capture moment). */
  timeScale(): number {
    return 1;
  }

  /** 3D only: pointer parallax, -1..1 on each axis. */
  pointerAt(_nx: number, _ny: number): void {}

  /** Celebration confetti. */
  confetti(): void {
    const b = this.layout.board;
    this.effects.confetti(-b.x / b.cell, (this.layout.w - b.x) / b.cell, -b.y / b.cell - 0.5, this.full ? 90 : 28);
  }

  mount(stage: HTMLElement): void {
    stage.append(this.canvas);
  }

  /** Take the view off the page but keep it ready to come back (switching 2D/3D). */
  unmount(): void {
    this.canvas.remove();
  }

  dispose(): void {
    this.unmount();
  }

  /**
   * Resting spot of every pawn, with stacking. Pawns that are mid-animation are left out
   * (so others don't shuffle while someone hops past) unless `focus` names one of them.
   */
  protected computeRest(focus: PawnId | null = null): void {
    const groups = new Map<string, PawnVisual[]>();
    for (const v of this.pawns.values()) {
      if (v.controlled && v.id !== focus) continue;
      const l = v.loc;
      const key =
        l.kind === 'yard' ? `y:${v.id}` : l.kind === 'track' ? `t:${l.index}` : l.kind === 'home' ? `h:${v.owner}:${l.step}` : `c:${v.owner}`;
      const list = groups.get(key);
      if (list) list.push(v);
      else groups.set(key, [v]);
    }
    for (const [key, list] of groups) {
      list.sort((a, b) => a.arrived - b.arrived);
      const first = list[0];
      if (key[0] === 'y') {
        first.rest = yardSpot(first.owner, first.index);
        first.restScale = YARD_SCALE;
      } else if (key[0] === 'c') {
        list.forEach((v, i) => {
          v.rest = centerSlot(v.owner, i);
          v.restScale = CENTER_SCALE;
        });
      } else {
        const l = first.loc;
        const base = l.kind === 'track' ? cellCenter(TRACK[l.index]) : l.kind === 'home' ? cellCenter(HOME_COLUMNS[first.owner][l.step]) : first.rest;
        const st = stackFor(list.length);
        list.forEach((v, i) => {
          v.rest = [base[0] + st.offsets[i][0], base[1] + st.offsets[i][1]];
          v.restScale = TRACK_SCALE * st.scale;
        });
      }
    }
  }

  /* --------------------------------------------------------------- die */

  /**
   * The yard highlight belongs to the session's committed turn, never to the die's
   * travels: the animator moves the die into the next yard a beat before the turn is
   * committed, and pausing inside that beat used to freeze the highlight on the wrong
   * yard while the HUD still named the current player.
   */
  setTurn(player: PlayerId, instant = false): void {
    if (player !== this.activePlayer) {
      this.activePlayer = player;
      this.activeAt = instant ? -1e9 : this.clock.now;
    }
  }

  placeDie(player: PlayerId, instant = false): void {
    const d = this.die;
    const [cx, cy] = yardCenter(player);
    d.player = player;
    d.x = cx;
    d.y = cy;
    d.z = 0;
    d.rot = 0;
    d.rolled = false;
    d.rolling = false;
    d.circle = 0;
    d.trail = [];
    d.face = 0;
    d.appearTarget = 1;
    if (instant) d.appear = 1;
    else d.appear = 0;
  }

  /** Where the die starts its tumble: from the yard's outer edge, between the pawn spots. */
  dieLaunch(player: PlayerId): Pt {
    const [cx, cy] = yardCenter(player);
    const top = player === 'red' || player === 'green';
    return [cx, cy + (top ? -2.45 : 2.45)];
  }

  /* ------------------------------------------------------------ mascot */

  mascotSay(durationMs: number): void {
    this.mascotState.talkUntil = this.clock.now + durationMs * 0.75;
    this.mascotState.hopAt = this.clock.now;
    if (this.mascotState.mood === 'sleep') this.mascotState.mood = 'idle';
  }

  mascotMood(mood: MascotMood, ms = 1600): void {
    this.mascotState.mood = mood;
    this.mascotState.moodUntil = ms > 0 ? this.clock.now + ms : Infinity;
  }

  wakeMascot(): void {
    if (this.mascotState.mood === 'sleep') this.mascotState.mood = 'idle';
  }

  /* ------------------------------------------------------------ banner */

  showBanner(title: string, sub: string, player: PlayerId): void {
    this.banner = { start: this.clock.now, title, sub, color: PLAYER_COLOR[player] };
  }

  hideBanner(): void {
    this.banner = null;
  }

  /* ------------------------------------------------------------- intro */

  /** Sketch the board in, color the yards, hop pawns in. Resolves when done or skipped. */
  playIntro(speed: number): Tween {
    const total = INTRO_MS * speed * (this.full ? 1 : 0.6);
    const f = total / INTRO_MS;
    this.intro = { t: 0, total, f, tween: null };
    const order: PawnVisual[] = [];
    for (const p of this.seated) for (const v of this.pawns.values()) if (v.owner === p) order.push(v);
    order.forEach((v, k) => (v.introAt = (1150 + k * 65) * f));
    this.mascotState.appear = 0;
    this.die.appear = 0;
    const tween = this.clock.tween(total, (p) => {
      if (this.intro) this.intro.t = p * total;
    });
    this.intro.tween = tween;
    void tween.then(() => {
      this.intro = null;
      this.mascotState.appear = 1;
    });
    return tween;
  }

  get introActive(): boolean {
    return this.intro !== null;
  }

  skipIntro(): void {
    this.intro?.tween?.finish();
  }

  /* -------------------------------------------------------------- wipe */

  /** Eraser-scrub transition: rubs out the current picture down to blank paper. */
  playWipe(speed: number): Tween {
    this.ensureLayers();
    const snap = makeCanvas(this.canvas.width, this.canvas.height);
    ctx2d(snap).drawImage(this.canvas, 0, 0);
    const { w, h } = this.layout;
    const ew = clamp(Math.min(w, h) * 0.24, 80, 190);
    const rows = Math.max(3, Math.ceil(h / (ew * 0.72)));
    const pts: Pt[] = [];
    for (let r = 0; r < rows; r++) {
      const y = ((r + 0.5) * h) / rows;
      const ltr = r % 2 === 0;
      const x0 = ltr ? -ew * 0.5 : w + ew * 0.5;
      const x1 = ltr ? w + ew * 0.5 : -ew * 0.5;
      const steps = Math.max(4, Math.round(w / 70));
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        pts.push([lerp(x0, x1, f), y + Math.sin(i * 1.4 + r) * ew * 0.1 + (f - 0.5) * ew * 0.22]);
      }
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const len = cum[cum.length - 1];
    this.wipe = { snap, pts, cum, len, done: 0, target: 0, ew, crumbs: [] };
    const tween = this.clock.tween((this.full ? 1000 : 600) * speed, (p) => {
      if (this.wipe) this.wipe.target = p * len;
    });
    void tween.then(() => {
      this.wipe = null;
    });
    return tween;
  }

  protected pointAt(w: WipeState, at: number): { p: Pt; a: number } {
    let i = 1;
    while (i < w.cum.length - 1 && w.cum[i] < at) i++;
    const seg = w.cum[i] - w.cum[i - 1] || 1;
    const f = clamp01((at - w.cum[i - 1]) / seg);
    const a = w.pts[i - 1];
    const b = w.pts[i];
    return { p: [lerp(a[0], b[0], f), lerp(a[1], b[1], f)], a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  }

  protected drawWipe(dt: number): void {
    const w = this.wipe!;
    const ctx = this.ctx;
    const dpr = this.dpr;
    if (w.target > w.done) {
      const sctx = ctx2d(w.snap);
      sctx.save();
      sctx.globalCompositeOperation = 'destination-out';
      sctx.lineCap = 'round';
      sctx.lineJoin = 'round';
      sctx.lineWidth = w.ew * dpr;
      sctx.beginPath();
      const start = this.pointAt(w, w.done).p;
      sctx.moveTo(start[0] * dpr, start[1] * dpr);
      for (let i = 0; i < w.pts.length; i++) {
        if (w.cum[i] > w.done && w.cum[i] < w.target) sctx.lineTo(w.pts[i][0] * dpr, w.pts[i][1] * dpr);
      }
      const end = this.pointAt(w, w.target).p;
      sctx.lineTo(end[0] * dpr, end[1] * dpr);
      sctx.stroke();
      sctx.restore();
      const steps = Math.min(4, Math.ceil((w.target - w.done) / 40));
      for (let i = 0; i < steps; i++) {
        w.crumbs.push({
          x: end[0] + (Math.random() - 0.5) * w.ew * 0.6,
          y: end[1] + (Math.random() - 0.5) * w.ew * 0.4,
          vx: (Math.random() - 0.5) * 60,
          vy: -20 - Math.random() * 40,
          age: 0,
          c: Math.random() < 0.5 ? '#E7A39D' : '#B9AE9E',
        });
      }
      w.done = w.target;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.paperLayer) ctx.drawImage(this.paperLayer, 0, 0);
    ctx.drawImage(w.snap, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const c of w.crumbs) {
      c.age += dt;
      c.vy += 260 * (dt / 1000);
      c.x += c.vx * (dt / 1000);
      c.y += c.vy * (dt / 1000);
      ctx.globalAlpha = Math.max(0, 1 - c.age / 700);
      ctx.fillStyle = c.c;
      ctx.fillRect(c.x, c.y, 3, 2.4);
    }
    w.crumbs = w.crumbs.filter((c) => c.age < 700);
    ctx.globalAlpha = 1;
    const head = this.pointAt(w, w.done);
    drawEraser(ctx, head.p[0], head.p[1], w.ew * 0.55, head.a * 0.25 - 0.35);
  }

  /* ----------------------------------------------------------- update */

  update(dt: number): void {
    const now = this.clock.now;
    this.effects.density = this.full ? 1 : 0.35;
    this.effects.update(dt);
    this.computeRest();
    const k = approach(dt, 14);
    const die = this.die;
    for (const v of this.pawns.values()) {
      if (!v.controlled) {
        v.x += (v.rest[0] - v.x) * k;
        v.y += (v.rest[1] - v.y) * k;
        v.scale += (v.restScale - v.scale) * k;
      }
      if (dt > 0) {
        const kv = approach(dt, 14);
        v.vx += (((v.x - v.px) / dt) * 1000 - v.vx) * kv;
        v.vy += (((v.y - v.py) / dt) * 1000 - v.vy) * kv;
      }
      v.px = v.x;
      v.py = v.y;
      if (v.landAt !== v.lastLand) {
        v.lastLand = v.landAt;
        if (!this.is3D && this.full && !this.intro && now - v.landAt < 80) this.effects.puff(v.x, v.y + 0.36);
      }
      if (now >= v.blinkAt) {
        v.blinkStart = now;
        v.blinkAt = now + 2500 + Math.random() * 2500;
      }
      if (v.moodUntil && now > v.moodUntil) {
        v.mood = 'normal';
        v.moodUntil = 0;
      }
      // Where should the eyes go?
      let target: Pt | null = null;
      const sel = this.selectable.get(v.id);
      if (sel) target = this.destination(sel);
      if (!target && die.rolling && die.player === v.owner) target = [die.x, die.y];
      if (!target && this.full && now >= v.glanceAt) {
        v.glance = [Math.random() * 2 - 1, Math.random() * 1.2 - 0.4];
        v.glanceUntil = now + 700;
        v.glanceAt = now + 3000 + Math.random() * 4000;
      }
      let look: [number, number];
      if (now < v.glanceUntil && !target) look = v.glance;
      else {
        const t = target ?? nextTarget(v.owner, v.progress);
        if (t) {
          const dx = t[0] - v.x;
          const dy = t[1] - v.y;
          const d = Math.hypot(dx, dy) || 1;
          look = [dx / d, (dy / d) * 0.8];
        } else look = [0, 0.4];
      }
      v.look[0] += (look[0] - v.look[0]) * approach(dt, 9);
      v.look[1] += (look[1] - v.look[1]) * approach(dt, 9);
    }
    // Die pop-in.
    die.appear += (die.appearTarget - die.appear) * approach(dt, 12);
    if (die.trailAlpha > 0) die.trailAlpha = Math.max(0, die.trailAlpha - dt / 250);
    // Mascot.
    const m = this.mascotState;
    if (now >= m.blinkAt) {
      m.blinkStart = now;
      m.blinkAt = now + 2600 + Math.random() * 2600;
    }
    if (m.moodUntil !== Infinity && now > m.moodUntil && m.mood !== 'sleep') m.mood = 'idle';
    const lookTarget = die.player ? (yardCenter(die.player)[0] > 7 ? 1 : -0.2) : 0.3;
    m.look += (lookTarget - m.look) * approach(dt, 3);
    // Home columns fill in as pawns climb.
    for (const p of this.seated) {
      let reach = 0;
      for (const v of this.pawns.values()) {
        if (v.owner !== p) continue;
        if (v.loc.kind === 'home') reach = Math.max(reach, v.loc.step + 1);
        else if (v.loc.kind === 'center') reach = 5;
      }
      const row = this.deepen[p];
      for (let i = 0; i < 5; i++) row[i] += ((i < reach ? 0.6 : 0) - row[i]) * approach(dt, 3);
    }
  }

  /* ------------------------------------------------------------- draw */

  draw(dt: number): void {
    this.ensureLayers();
    const ctx = this.ctx;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.wipe) {
      this.drawWipe(dt);
      return;
    }
    const now = this.clock.now;
    if (this.intro) this.drawIntroBase();
    else if (this.staticLayer) ctx.drawImage(this.staticLayer, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const doodleAlpha = this.intro ? span(this.intro.t, 150 * this.intro.f, 600 * this.intro.f) : 1;
    if (doodleAlpha > 0) {
      ctx.globalAlpha = doodleAlpha;
      drawDoodlesLive(ctx, this.plan, now, this.full);
      ctx.globalAlpha = 1;
    }
    if (this.mode !== 'game') return;

    const b = this.layout.board;
    const frame = { x: b.x, y: b.y, cell: b.cell };
    this.drawHomeDeepen();
    this.drawActiveYard(now);
    this.effects.drawUnder(ctx, frame);
    this.drawDie(now);
    this.drawPawns(now);
    this.drawSelectionMarks(now);
    this.drawThinking(now);
    this.effects.drawOver(ctx, frame);
    this.drawBannerOverlay(now);
    this.drawMascot(now);
  }

  protected drawBannerOverlay(now: number): void {
    if (!this.banner) return;
    const b = this.layout.board;
    const p = clamp01((now - this.banner.start) / 900);
    const width = Math.min(b.size * 0.92, this.layout.w * 0.92);
    const height = clamp(b.size * 0.2, 64, 150);
    drawBanner(this.ctx, b.x + b.size / 2, b.y + b.size * 0.3, width, height, p, this.banner.title, this.banner.sub, this.banner.color, now / 1000);
  }

  protected drawIntroBase(): void {
    const ctx = this.ctx;
    const intro = this.intro!;
    const T = intro.t;
    const f = intro.f;
    if (this.paperLayer) ctx.drawImage(this.paperLayer, 0, 0);
    const da = span(T, 150 * f, 600 * f);
    if (da > 0 && this.doodleLayer) {
      ctx.globalAlpha = da;
      ctx.drawImage(this.doodleLayer, 0, 0);
      ctx.globalAlpha = 1;
    }
    if (this.mode !== 'game' || !this.art) return;
    const b = this.layout.board;
    const dpr = this.dpr;
    const art = this.art;
    const quads: { r: Rect; o: Pt; d: Pt }[] = [
      { r: { x: 0, y: 0, w: 7.5, h: 7.5 }, o: [0, 0], d: [1, 1] },
      { r: { x: 7.5, y: 0, w: 7.5, h: 7.5 }, o: [15, 0], d: [-1, 1] },
      { r: { x: 7.5, y: 7.5, w: 7.5, h: 7.5 }, o: [15, 15], d: [-1, -1] },
      { r: { x: 0, y: 7.5, w: 7.5, h: 7.5 }, o: [0, 15], d: [1, -1] },
    ];
    ctx.save();
    ctx.setTransform(dpr * b.cell, 0, 0, dpr * b.cell, b.x * dpr, b.y * dpr);
    const cd = art.fills.width / 15;
    quads.forEach((q, i) => {
      const p = span(T, (280 + i * 150) * f, 480 * f);
      if (p <= 0) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(q.r.x, q.r.y, q.r.w, q.r.h);
      ctx.clip();
      if (p < 1) {
        const n = Math.SQRT1_2;
        const dx = q.d[0] * n;
        const dy = q.d[1] * n;
        const ex = -dy;
        const ey = dx;
        const L = 11;
        const s = p * (L + 0.8);
        ctx.beginPath();
        const steps = 22;
        for (let k = 0; k <= steps; k++) {
          const u = -L + (2 * L * k) / steps;
          const zig = (k % 2 ? 0.32 : -0.32) * (1 - p * 0.5);
          const px = q.o[0] + dx * (s + zig) + ex * u;
          const py = q.o[1] + dy * (s + zig) + ey * u;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.lineTo(q.o[0] - dx + ex * L, q.o[1] - dy + ey * L);
        ctx.lineTo(q.o[0] - dx - ex * L, q.o[1] - dy - ey * L);
        ctx.closePath();
        ctx.clip();
      }
      ctx.drawImage(art.fills, q.r.x * cd, q.r.y * cd, q.r.w * cd, q.r.h * cd, q.r.x, q.r.y, q.r.w, q.r.h);
      ctx.restore();
    });
    const lt = span(T, 0, 650 * f);
    for (const s of art.strokes) drawStroke(ctx, s, clamp01((lt - s.delay) / 0.35));
    ctx.restore();
  }

  protected drawHomeDeepen(): void {
    if (!this.art) return;
    const ctx = this.ctx;
    const b = this.layout.board;
    for (const p of this.seated) {
      const row = this.deepen[p];
      const tile = this.art.deepTiles[p];
      HOME_COLUMNS[p].forEach(([c, r], i) => {
        if (row[i] < 0.01) return;
        ctx.globalAlpha = row[i];
        ctx.drawImage(tile, b.x + c * b.cell, b.y + r * b.cell, b.cell, b.cell);
      });
    }
    ctx.globalAlpha = 1;
  }

  protected drawSelectionMarks(now: number): void {
    if (this.selectable.size === 0) return;
    const ctx = this.ctx;
    const cell = this.cell;
    const seen = new Set<string>();
    ctx.save();
    ctx.lineCap = 'round';
    for (const [id, m] of this.selectable) {
      const v = this.pawns.get(id);
      if (!v) continue;
      const dest = this.destination(m);
      const key = `${dest[0].toFixed(2)},${dest[1].toFixed(2)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const [x, y] = this.toScreen(dest[0], dest[1]);
      const strong = this.hover === id;
      ctx.globalAlpha = strong ? 0.95 : 0.5;
      ctx.strokeStyle = m.captures.length ? ACCENT : INK;
      ctx.lineWidth = Math.max(1.4, cell * 0.05);
      ctx.setLineDash([cell * 0.09, cell * 0.11]);
      ctx.lineDashOffset = -now * 0.01;
      ctx.beginPath();
      ctx.arc(x, y, cell * 0.3, 0, TAU);
      ctx.stroke();
      if (m.captures.length) {
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x - cell * 0.12, y - cell * 0.12);
        ctx.lineTo(x + cell * 0.12, y + cell * 0.12);
        ctx.moveTo(x + cell * 0.12, y - cell * 0.12);
        ctx.lineTo(x - cell * 0.12, y + cell * 0.12);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  protected drawDie(now: number): void {
    const d = this.die;
    if (!d.player || d.appear < 0.02) return;
    const ctx = this.ctx;
    const cell = this.cell;
    const intro = this.intro;
    if (intro && intro.t < 1500 * intro.f) return;
    const [sx, sy] = this.toScreen(d.x, d.y);
    const size = cell * 1.06 * d.appear;
    // Shadow.
    ctx.save();
    ctx.globalAlpha = Math.max(0.05, 0.16 - d.z * 0.05);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(sx + size * 0.06, sy + size * 0.5, size * 0.48 * (1 - Math.min(0.4, d.z * 0.2)), size * 0.12, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    if (d.trailAlpha > 0 && this.full) {
      const trail = d.trail.map(([x, y]) => this.toScreen(x, y));
      drawMotionLines(ctx, trail, size, d.trailAlpha);
    }
    ctx.save();
    let rot = d.rot;
    let bob = 0;
    let pulse = 1;
    if (d.waiting && !d.rolling) {
      rot += Math.sin(now * 0.005) * 0.09;
      bob = Math.abs(Math.sin(now * 0.004)) * cell * 0.08;
      pulse = 1 + Math.sin(now * 0.008) * 0.03;
    }
    const sinceLand = now - d.landAt;
    const squash = sinceLand < 180 ? Math.sin((sinceLand / 180) * Math.PI) * 0.12 : 0;
    ctx.translate(sx, sy - d.z * cell - bob);
    ctx.rotate(rot);
    ctx.scale(pulse * (1 + squash), pulse * (1 - squash));
    ctx.globalAlpha = d.rolled || d.rolling || d.waiting ? 1 : 0.72;
    drawDie(ctx, size, d.face, PLAYER_LIGHT[d.player]);
    ctx.restore();
    if (d.circle > 0) {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(cell, cell);
      drawResultCircle(ctx, d.circlePath, d.circle, 0.085);
      ctx.restore();
    }
  }

  protected drawPawns(now: number): void {
    const ctx = this.ctx;
    const b = this.layout.board;
    const cell = b.cell;
    const intro = this.intro;
    const list = [...this.pawns.values()].sort((a, c) => Number(a.controlled) - Number(c.controlled) || a.y - c.y);
    const items: { v: PawnVisual; sx: number; sy: number; z: number; size: number }[] = [];
    for (const v of list) {
      let z = v.z;
      if (intro) {
        const local = (intro.t - v.introAt) / (420 * intro.f);
        if (local < 0) continue;
        z += 2.4 * (1 - easeOutBounce(clamp01(local)));
      }
      if (this.celebrating === v.owner && this.full) z += Math.abs(Math.sin(now * 0.0062 + v.index * 0.8)) * 0.55;
      z += this.idleLift(v, now);
      const [sx, sy] = this.toScreen(v.x, v.y);
      items.push({ v, sx, sy, z, size: cell * v.scale });
    }
    // Shadows first.
    ctx.save();
    ctx.fillStyle = INK;
    for (const { sx, sy, z, size } of items) {
      ctx.globalAlpha = Math.max(0.04, 0.17 - z * 0.05);
      const shrink = 1 - Math.min(0.5, z * 0.15);
      ctx.beginPath();
      ctx.ellipse(sx, sy + size * 0.43, size * 0.34 * shrink, size * 0.1 * shrink, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    // Selection rings.
    for (const { v, sx, sy, size } of items) {
      if (!this.selectable.has(v.id)) continue;
      ctx.save();
      ctx.strokeStyle = ACCENT;
      ctx.globalAlpha = this.hover === v.id ? 1 : 0.8;
      ctx.lineWidth = Math.max(1.6, cell * 0.06);
      ctx.lineCap = 'round';
      ctx.setLineDash([size * 0.16, size * 0.12]);
      ctx.lineDashOffset = now * 0.02;
      ctx.beginPath();
      ctx.ellipse(sx, sy + size * 0.05, size * 0.6, size * 0.58, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    // Bodies.
    for (const { v, sx, sy, z, size } of items) {
      let s = size;
      if (this.full) s *= 1 + Math.sin(now * 0.0026 + v.phase) * 0.02;
      if (this.selectable.has(v.id)) s *= 1 + Math.sin(now * 0.008 + v.index) * 0.03;
      const sinceBlink = now - v.blinkStart;
      const blink = sinceBlink < 160 ? 1 - Math.abs((sinceBlink / 160) * 2 - 1) : 0;
      let mood: Mood = v.mood;
      if (this.celebrating === v.owner) mood = 'happy';
      const pose: Pose = { look: v.look, blink, mood, t: now / 1000 + v.phase, flap: v.flap };
      const sinceLand = now - v.landAt;
      let sqx = v.sx;
      let sqy = v.sy;
      if (this.full && sinceLand < 170) {
        const k = Math.sin((sinceLand / 170) * Math.PI);
        sqx *= 1 + k * 0.08;
        sqy *= 1 - k * 0.09;
      }
      ctx.save();
      ctx.translate(sx, sy - z * cell);
      if (v.spin) ctx.rotate(v.spin);
      const foot = s * 0.45;
      ctx.translate(0, foot);
      if (this.full) ctx.rotate(clamp(v.vx * 0.03, -0.18, 0.18));
      ctx.scale(sqx, sqy);
      ctx.translate(0, -foot);
      drawCreature(ctx, v.owner, s, pose);
      ctx.restore();
      if (v.crown > 0) drawCrown(ctx, sx, sy - z * cell - s * 0.47, s * 0.62, v.crown);
    }
  }

  protected drawMascot(now: number): void {
    const m = this.mascotState;
    const intro = this.intro;
    let appear = m.appear;
    if (intro) appear = easeOutBack(span(intro.t, 1300 * intro.f, 420 * intro.f));
    if (appear <= 0.01) return;
    const talking = now < m.talkUntil;
    const sinceHop = now - m.hopAt;
    let hop = sinceHop < 320 ? Math.sin((sinceHop / 320) * Math.PI) * 7 : 0;
    if (this.full) hop += Math.sin(now * 0.002) * 1.2 + 1.2;
    if (m.mood === 'cheer') hop = Math.abs(Math.sin(now * 0.009)) * 9;
    const sinceBlink = now - m.blinkStart;
    const blink = sinceBlink < 170 ? 1 - Math.abs((sinceBlink / 170) * 2 - 1) : 0;
    const L = this.layout.mascot;
    drawMascot(this.ctx, L.x, L.y, L.px, {
      t: now / 1000,
      blink,
      talk: talking ? Math.abs(Math.sin(now * 0.018)) : 0,
      mood: m.mood,
      hop,
      look: m.look,
      appear,
    });
  }

  /* -------------------------------------------------------- hit tests */

  protected drawThinking(now: number): void {
    const p = this.thinking;
    if (!p || this.intro) return;
    const [cx, cy] = yardCenter(p);
    const [sx, sy] = this.toScreen(cx, cy - 1.9);
    const c = this.cell;
    const k = easeOutBack(clamp01((now - this.thinkingAt) / 260));
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(k, k);
    ctx.fillStyle = '#FFFEF8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.2, c * 0.05);
    for (const [x, y, r] of [
      [-c * 0.62, c * 0.62, c * 0.07],
      [-c * 0.42, c * 0.42, c * 0.11],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, c * 0.78, c * 0.44, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc((i - 1) * c * 0.28, -Math.abs(Math.sin(now * 0.008 + i * 0.7)) * c * 0.12, c * 0.07, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Little hops: pawns you can pick bounce eagerly; your yard fidgets while the die waits. */
  protected idleLift(v: PawnVisual, now: number): number {
    if (!this.full || v.controlled) return 0;
    if (this.selectable.has(v.id)) {
      const s = Math.max(0, Math.sin(now * 0.0075 + v.index * 1.9));
      return s * s * 0.14;
    }
    if (this.die.waiting && this.die.player === v.owner && v.loc.kind === 'yard') {
      const s = Math.max(0, Math.sin(now * 0.005 + v.index * 1.6));
      return s * s * s * 0.06;
    }
    return 0;
  }

  /** A pencil loop in the player's colour draws itself around the yard whose turn it is. */
  protected drawActiveYard(now: number): void {
    const p = this.activePlayer;
    if (!p || this.intro || this.celebrating || this.mode !== 'game') return;
    const k = clamp01((now - this.activeAt) / 550);
    const [cx, cy] = yardCenter(p);
    const [sx, sy] = this.toScreen(cx, cy);
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(this.cell, this.cell);
    drawResultCircle(ctx, this.yardLoops[p], easeOutCubic(k), 0.1, PLAYER_DEEP[p]);
    ctx.restore();
  }

  hitPawn(x: number, y: number, candidates: Iterable<PawnId>): PawnId | null {
    const cell = this.cell;
    const radius = Math.max(cell * 0.62, 24);
    let best: PawnId | null = null;
    let bestD = Infinity;
    for (const id of candidates) {
      const v = this.pawns.get(id);
      if (!v) continue;
      const [sx, sy] = this.toScreen(v.x, v.y);
      const d = Math.hypot(x - sx, y - sy);
      if (d < radius && d < bestD) {
        best = id;
        bestD = d;
      }
    }
    return best;
  }

  hitDie(x: number, y: number): boolean {
    const d = this.die;
    if (!d.player) return false;
    const [sx, sy] = this.toScreen(d.x, d.y);
    return Math.hypot(x - sx, y - sy) < Math.max(this.cell * 0.9, 28);
  }

  /** Stable per-roll seed for the red result circle. */
  newCircle(seedText: string): void {
    this.die.circlePath = makeResultCircle(hashString(seedText), 0.84, 0.76);
  }
}
