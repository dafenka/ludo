import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { HOME_COLUMNS } from '../game/board';
import type { GameState, PawnId, PlayerId } from '../game/types';
import { buildBoardArt } from '../render/boardArt';
import type { Clock, Tween } from '../render/clock';
import { type Mood, SPECIES } from '../render/creatures';
import type { DottedPath, Particle } from '../render/effects';
import { computeLayout } from '../render/layout';
import { drawResultCircle } from '../render/dice';
import { yardCenter } from '../render/geometry';
import { ACCENT, INK, PLAYER_COLOR, PLAYER_DEEP } from '../render/palette';
import type { Pt } from '../render/pencil';
import { type CueKind, type PawnVisual, Renderer } from '../render/renderer';
import { TAU, approach, clamp01, ctx2d, easeInOutCubic, easeInOutSine, easeOutBack, easeOutBounce, easeOutCubic, lerp, makeCanvas, span } from '../render/util';
import * as X from './textures';
import { BOARD_PX, BOARD_TOP, World } from './world';

/** Where the camera sits for each player: their yard is near and to the left. */
const SEAT_AZ: Record<PlayerId, number> = { yellow: 0, blue: Math.PI / 2, green: Math.PI, red: -Math.PI / 2 };
const DIE = 0.84;
const COARSE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

/** Orientation that puts a given face on top. Faces: +X 2, -X 5, +Y 1, -Y 6, +Z 3, -Z 4. */
const FACE_UP: Record<number, THREE.Quaternion> = {
  1: new THREE.Quaternion(),
  6: new THREE.Quaternion().setFromAxisAngle(AXIS_X, Math.PI),
  2: new THREE.Quaternion().setFromAxisAngle(AXIS_Z, Math.PI / 2),
  5: new THREE.Quaternion().setFromAxisAngle(AXIS_Z, -Math.PI / 2),
  3: new THREE.Quaternion().setFromAxisAngle(AXIS_X, -Math.PI / 2),
  4: new THREE.Quaternion().setFromAxisAngle(AXIS_X, Math.PI / 2),
};

interface Shot {
  focus: THREE.Vector3;
  dist: number;
  el: number;
  azo: number;
  smooth: number;
}

/** Critically damped smoothing (eases in and out, never overshoots). */
function damp(cur: number, target: number, vel: { v: number }, time: number, dt: number): number {
  const omega = 2 / Math.max(0.0001, time);
  const x = omega * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * e;
  return target + (change + temp) * e;
}

const tmpVel = { v: 0 };
function dampVec(cur: THREE.Vector3, target: THREE.Vector3, vel: THREE.Vector3, time: number, dt: number): void {
  for (const k of ['x', 'y', 'z'] as const) {
    tmpVel.v = vel[k];
    cur[k] = damp(cur[k], target[k], tmpVel, time, dt);
    vel[k] = tmpVel.v;
  }
}

const wrap = (a: number): number => {
  let x = a;
  while (x > Math.PI) x -= TAU;
  while (x < -Math.PI) x += TAU;
  return x;
};

interface PawnObj {
  group: THREE.Group;
  standee: THREE.Mesh;
  skin: X.PawnSkin;
  base: THREE.Group;
  blob: THREE.Mesh;
  ring: THREE.Mesh;
  crown: THREE.Sprite;
  crownCanvas: HTMLCanvasElement;
  crownTex: THREE.CanvasTexture;
  crownDrawn: number;
  lastLand: number;
  vanish: number;
  vanishAt: number;
}

interface DieObj {
  group: THREE.Group;
  cube: THREE.Mesh;
  blob: THREE.Mesh;
  question: THREE.Sprite;
  circle: THREE.Mesh;
  circleCanvas: HTMLCanvasElement;
  circleTex: THREE.CanvasTexture;
  circleDrawn: number;
  rest: THREE.Quaternion;
  target: THREE.Quaternion;
  axis: THREE.Vector3;
  spin: number;
  seenRoll: number;
  vanish: number;
  vanishAt: number;
}

interface Bit {
  obj: THREE.Object3D;
  mat: THREE.Material & { opacity: number };
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
  life: number;
  delay: number;
  kind: 'confetti' | 'puff' | 'crumb';
  size: number;
}

interface Wipe3 {
  pts: Pt[];
  cum: number[];
  len: number;
  done: number;
  target: number;
  eraser: THREE.Group;
  lastCrumb: number;
}

/**
 * The paper diorama view. It shares the whole visual model (pawn positions, die, moods,
 * effects) with the 2D renderer, so the animator drives both the same way; this class only
 * decides how that model looks in 3D and where the camera goes.
 */
export class Renderer3D extends Renderer {
  override readonly is3D = true;
  override hopScale = 1.55;
  private gl: THREE.WebGLRenderer;
  private world: World;
  private camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
  private overlay = makeCanvas(1, 1);
  private octx: CanvasRenderingContext2D;
  private gameRoot = new THREE.Group();
  private objs = new Map<PawnId, PawnObj>();
  private outlines = new Map<PlayerId, HTMLCanvasElement>();
  private dieObj: DieObj;
  private fx = new Map<Particle, { obj: THREE.Object3D; mat: THREE.Material & { opacity: number } }>();
  private pathObjs = new Map<DottedPath, THREE.Points>();
  private bits: Bit[] = [];
  private destPool: THREE.Mesh[] = [];
  private deepQuads: Partial<Record<PlayerId, THREE.Mesh[]>> = {};
  private wipe3: Wipe3 | null = null;
  private boardBlank = true;
  private lastIntroPaint = -1e9;
  private vw = 1;
  private vh = 1;
  private seat: PlayerId = 'red';
  private az = SEAT_AZ.red;
  private snap = true;
  private fit = { el: 0.86, dist: 26, ox: 0, oz: 0 };
  private look = new THREE.Vector3();
  private cam = {
    focus: new THREE.Vector3(),
    fv: new THREE.Vector3(),
    dist: 1,
    dv: { v: 0 },
    el: 0.9,
    ev: { v: 0 },
    azo: 0,
    av: { v: 0 },
    init: false,
  };
  private rollAt = -1e9;
  private capAt = -1e9;
  private capPt: Pt = [7.5, 7.5];
  private finAt = -1e9;
  private finPt: Pt = [7.5, 7.5];
  private slowAt = -1e9;
  private azVel = { v: 0 };
  private turnHuman = true;
  private lastMoverAt = -1e9;
  private lastZoom = -1;
  private orbitOn = false;
  private orbit = 0;
  private menuSpin = 0;
  private par = { x: 0, y: 0, tx: 0, ty: 0 };
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();
  private standeeH = 1.4;
  private quality = 1;
  private slowFrames = 0;
  private activeMesh: THREE.Mesh | null = null;
  private activeTex = new Map<PlayerId, THREE.Texture>();

  private readonly geo = {
    standee: new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0),
    flat: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    rim: new THREE.CylinderGeometry(0.36, 0.38, 0.06, 28),
    top: new THREE.CylinderGeometry(0.29, 0.31, 0.068, 28),
    confetti: new THREE.PlaneGeometry(0.34, 0.34),
    bit: new THREE.PlaneGeometry(1, 0.7),
  };
  private fxTex = {
    prints: new Map<string, THREE.Texture>(),
    ring: X.canvasTex(X.ringCanvas()),
    cloud: X.canvasTex(X.thoughtCanvas()),
  };
  private thinkObjs: THREE.Sprite[] | null = null;
  private readonly tex: {
    blob: THREE.Texture;
    ring: THREE.Texture;
    destInk: THREE.Texture;
    destRed: THREE.Texture;
    dot: THREE.Texture;
    dotInk: THREE.Texture;
    puff: THREE.Texture;
    question: THREE.Texture;
    stars: THREE.Texture[];
    twinkles: THREE.Texture[];
    confetti: THREE.Texture[];
    ringFx: THREE.Texture;
    text: Map<string, { tex: THREE.Texture; aspect: number }>;
  };
  private rimMats: Record<PlayerId, THREE.Material>;
  private topMat = new THREE.MeshLambertMaterial({ color: new THREE.Color('#FFFDF6') });

  constructor(canvas: HTMLCanvasElement, clock: Clock) {
    super(canvas, clock);
    const gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl = gl;
    this.world = new World(Math.min(8, gl.capabilities.getMaxAnisotropy()), COARSE ? 1024 : 2048);
    this.world.scene.add(this.gameRoot);
    this.overlay.className = 'overlay-canvas';
    this.octx = ctx2d(this.overlay);
    this.art = buildBoardArt(BOARD_PX / 15);
    this.world.paintBoard(this.art);
    this.world.paintBlank();

    const colors = [PLAYER_COLOR.red, PLAYER_COLOR.yellow, '#FFFFFF', PLAYER_COLOR.blue, PLAYER_COLOR.green];
    this.tex = {
      blob: X.canvasTex(X.blobCanvas()),
      ring: X.canvasTex(X.dashRingCanvas(ACCENT, false)),
      destInk: X.canvasTex(X.dashRingCanvas(INK, false)),
      destRed: X.canvasTex(X.dashRingCanvas(ACCENT, true)),
      dot: X.canvasTex(X.dotCanvas('#FFFFFF')),
      dotInk: X.canvasTex(X.dotCanvas(INK)),
      puff: X.canvasTex(X.puffCanvas()),
      question: X.canvasTex(X.questionCanvas()),
      stars: colors.map((c) => X.canvasTex(X.starCanvas(c))),
      twinkles: [ACCENT, PLAYER_COLOR.yellow, INK].map((c) => X.canvasTex(X.twinkleCanvas(c))),
      confetti: [PLAYER_COLOR.red, PLAYER_COLOR.green, PLAYER_COLOR.yellow, PLAYER_COLOR.blue, ACCENT].map((c, i) =>
        X.canvasTex(X.confettiCanvas(c, 900 + i)),
      ),
      ringFx: X.canvasTex(X.dashRingCanvas(ACCENT, false)),
      text: new Map(),
    };
    const rim = (p: PlayerId) => new THREE.MeshLambertMaterial({ color: new THREE.Color(PLAYER_COLOR[p]) });
    this.rimMats = { red: rim('red'), green: rim('green'), blue: rim('blue'), yellow: rim('yellow') };
    this.dieObj = this.makeDie();
  }

  /* -------------------------------------------------------- lifecycle */

  protected override get ctx(): CanvasRenderingContext2D {
    return this.octx;
  }

  override mount(stage: HTMLElement): void {
    stage.append(this.canvas, this.overlay);
  }

  override unmount(): void {
    this.canvas.remove();
    this.overlay.remove();
  }

  override dispose(): void {
    this.unmount();
    this.gl.dispose();
  }

  override resize(w: number, h: number): void {
    let dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, COARSE ? 1.5 : 2) * this.quality);
    if (w * h * dpr * dpr > 4_200_000) dpr = Math.max(1, Math.sqrt(4_200_000 / (w * h)));
    this.dpr = dpr;
    this.vw = w;
    this.vh = h;
    this.gl.setPixelRatio(dpr);
    this.gl.setSize(w, h, false);
    this.overlay.width = Math.round(w * dpr);
    this.overlay.height = Math.round(h * dpr);
    this.layout = computeLayout(w, h, this.safe);
    this.standeeH = this.layout.portrait ? 1.52 : 1.4;
    this.camera.aspect = w / h;
    this.fitCamera();
    this.onLayout?.(this.layout);
  }

  override invalidate(): void {
    this.world.refreshFonts();
    this.tex.question = X.canvasTex(X.questionCanvas());
    (this.dieObj.question.material as THREE.SpriteMaterial).map = this.tex.question;
    this.tex.text.clear();
  }

  override setGame(state: GameState): void {
    super.setGame(state);
    for (const o of this.objs.values()) {
      o.group.removeFromParent();
      o.skin.dispose();
      o.crownTex.dispose();
    }
    this.objs.clear();
    for (const v of this.pawns.values()) this.objs.set(v.id, this.makePawn(v.owner));
    for (const quads of Object.values(this.deepQuads)) quads?.forEach((q) => q.removeFromParent());
    this.deepQuads = {};
    if (this.art) {
      for (const p of this.seated) {
        const tex = X.canvasTex(this.art.deepTiles[p]);
        this.deepQuads[p] = HOME_COLUMNS[p].map(([c, r]) => {
          const m = new THREE.Mesh(this.geo.flat, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false }));
          m.position.set(c + 0.5 - 7.5, BOARD_TOP + 0.002, r + 0.5 - 7.5);
          m.renderOrder = 2;
          this.gameRoot.add(m);
          return m;
        });
      }
    }
    this.dieObj.vanish = 0;
    this.dieObj.vanishAt = 0;
    this.clearFx();
  }

  override setCelebrating(p: PlayerId | null): void {
    super.setCelebrating(p);
    if (!p) {
      this.orbitOn = false;
      this.orbit = 0;
    }
  }

  override focusPlayer(player: PlayerId, human: boolean, instant = false): void {
    this.turnHuman = human;
    if (!human) return;
    this.seat = player;
    if (instant) {
      this.az = SEAT_AZ[player];
      this.snap = true;
    }
  }

  override cue(kind: CueKind, pt?: Pt): void {
    if (!this.full) return;
    const now = this.clock.now;
    if (kind === 'roll') this.rollAt = now;
    else if (kind === 'capture') {
      this.capAt = now;
      if (pt) this.capPt = pt;
      this.slowAt = performance.now();
    } else if (kind === 'finish') {
      this.finAt = now;
      if (pt) this.finPt = pt;
    } else if (kind === 'win') this.orbitOn = true;
  }

  override pointerAt(nx: number, ny: number): void {
    this.par.tx = nx;
    this.par.ty = ny;
  }

  override confetti(): void {
    const n = this.full ? 110 : 32;
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.tex.confetti[i % this.tex.confetti.length],
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const m = new THREE.Mesh(this.geo.confetti, mat);
      m.position.set((Math.random() - 0.5) * 22, 9 + Math.random() * 7, (Math.random() - 0.5) * 22);
      m.rotation.set(Math.random() * TAU, Math.random() * TAU, Math.random() * TAU);
      m.visible = false;
      this.gameRoot.add(m);
      this.bits.push({
        obj: m,
        mat,
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.6, -1.3 - Math.random() * 1.1, (Math.random() - 0.5) * 0.6),
        spin: new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3),
        age: 0,
        life: 6000 + Math.random() * 2000,
        delay: Math.random() * 1600,
        kind: 'confetti',
        size: 1,
      });
    }
  }

  /* ------------------------------------------------------------ build */

  private makePawn(player: PlayerId): PawnObj {
    let outline = this.outlines.get(player);
    if (!outline) {
      outline = X.creatureOutline(player);
      this.outlines.set(player, outline);
    }
    const skin = new X.PawnSkin(player, outline);
    const standee = new THREE.Mesh(this.geo.standee, new THREE.MeshBasicMaterial({ map: skin.tex, alphaTest: 0.5 }));
    standee.rotation.order = 'YXZ';
    standee.castShadow = true;
    standee.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: skin.tex, alphaTest: 0.5 });
    const base = new THREE.Group();
    const rim = new THREE.Mesh(this.geo.rim, this.rimMats[player]);
    rim.position.y = 0.03;
    rim.castShadow = true;
    const top = new THREE.Mesh(this.geo.top, this.topMat);
    top.position.y = 0.034;
    base.add(rim, top);
    const blob = new THREE.Mesh(this.geo.flat, new THREE.MeshBasicMaterial({ map: this.tex.blob, transparent: true, depthWrite: false }));
    blob.position.y = 0.004;
    blob.renderOrder = 3;
    const ring = new THREE.Mesh(this.geo.flat, new THREE.MeshBasicMaterial({ map: this.tex.ring, transparent: true, depthWrite: false }));
    ring.position.y = 0.006;
    ring.renderOrder = 4;
    ring.visible = false;
    const crownCanvas = makeCanvas(128, 128);
    const crownTex = X.canvasTex(crownCanvas);
    const crown = new THREE.Sprite(new THREE.SpriteMaterial({ map: crownTex, transparent: true, depthWrite: false }));
    crown.visible = false;
    const group = new THREE.Group();
    group.add(blob, ring, base, standee);
    standee.add(crown);
    this.gameRoot.add(group);
    return { group, standee, skin, base, blob, ring, crown, crownCanvas, crownTex, crownDrawn: -1, lastLand: -1e9, vanish: 0, vanishAt: 0 };
  }

  private makeDie(): DieObj {
    const faceOrder = [2, 5, 1, 6, 3, 4];
    const mats = faceOrder.map((f) => new THREE.MeshLambertMaterial({ map: X.canvasTex(X.dieFaceCanvas(f)) }));
    const cube = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 4, 0.14), mats);
    cube.castShadow = true;
    const blob = new THREE.Mesh(this.geo.flat, new THREE.MeshBasicMaterial({ map: this.tex.blob, transparent: true, depthWrite: false }));
    blob.position.y = 0.004;
    blob.renderOrder = 3;
    const question = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.question, transparent: true, depthWrite: false }));
    question.scale.setScalar(0.62);
    const circleCanvas = makeCanvas(256, 256);
    const circleTex = X.canvasTex(circleCanvas);
    const circle = new THREE.Mesh(this.geo.flat, new THREE.MeshBasicMaterial({ map: circleTex, transparent: true, depthWrite: false }));
    circle.scale.setScalar(2.3);
    circle.position.y = 0.007;
    circle.renderOrder = 4;
    const group = new THREE.Group();
    group.add(blob, circle, cube, question);
    this.gameRoot.add(group);
    const rest = new THREE.Quaternion().setFromAxisAngle(AXIS_Y, 0.4).multiply(FACE_UP[5]);
    return {
      group,
      cube,
      blob,
      question,
      circle,
      circleCanvas,
      circleTex,
      circleDrawn: -1,
      rest,
      target: rest.clone(),
      axis: new THREE.Vector3(1, 0, 0),
      spin: 0,
      seenRoll: -1,
      vanish: 0,
      vanishAt: 0,
    };
  }

  /* ----------------------------------------------------------- camera */

  /** Find distance and aim so the whole board (and standing pawns) fits the layout's board box. */
  private fitCamera(): void {
    const L = this.layout;
    const b = L.board;
    const el = L.portrait ? 1.0 : 0.88;
    this.camera.fov = L.portrait ? 32 : 30;
    this.camera.updateProjectionMatrix();
    const pts: THREE.Vector3[] = [];
    for (const [x, z] of [
      [-7.5, -7.5],
      [7.5, -7.5],
      [7.5, 7.5],
      [-7.5, 7.5],
    ])
      for (const y of [BOARD_TOP, 1.3]) pts.push(new THREE.Vector3(x, y, z));
    let dist = 28;
    let ox = 0;
    let oz = 0;
    // Phones: use the whole band between the mascot and the panel, not just the 2D square.
    const rect = L.portrait
      ? { x: 6, y: L.mascot.y + 4, w: L.w - 12, h: Math.max(160, L.panel.y - L.mascot.y - 12) }
      : { x: b.x, y: b.y, w: b.size, h: b.size };
    // Put the optical centre in the middle of that area, so every close-up lands there too.
    this.camera.setViewOffset(this.vw, this.vh, this.vw / 2 - (rect.x + rect.w / 2), this.vh / 2 - (rect.y + rect.h / 2), this.vw, this.vh);
    for (let i = 0; i < 12; i++) {
      this.placeCamera(0, el, dist, new THREE.Vector3(ox, 0, oz));
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const p of pts) {
        const v = p.clone().project(this.camera);
        const sx = ((v.x + 1) / 2) * this.vw;
        const sy = ((1 - v.y) / 2) * this.vh;
        x0 = Math.min(x0, sx);
        x1 = Math.max(x1, sx);
        y0 = Math.min(y0, sy);
        y1 = Math.max(y1, sy);
      }
      const s = Math.max((x1 - x0) / rect.w, (y1 - y0) / rect.h);
      dist *= Math.pow(s, 0.85);
      const perPx = (2 * dist * Math.tan((this.camera.fov * Math.PI) / 360)) / this.vh;
      ox += ((x0 + x1) / 2 - (rect.x + rect.w / 2)) * perPx;
      oz += (((y0 + y1) / 2 - (rect.y + rect.h / 2)) * perPx) / Math.sin(el);
    }
    this.fit = { el, dist, ox, oz };
    this.snap = true;
  }

  private placeCamera(az: number, el: number, dist: number, look: THREE.Vector3): void {
    this.camera.position.set(
      look.x + Math.sin(az) * Math.cos(el) * dist,
      look.y + Math.sin(el) * dist,
      look.z + Math.cos(az) * Math.cos(el) * dist,
    );
    this.camera.lookAt(look);
    this.camera.updateMatrixWorld();
  }

  private aimFor(az: number): THREE.Vector3 {
    const { ox, oz } = this.fit;
    return new THREE.Vector3(ox * Math.cos(az) + oz * Math.sin(az), 0, -ox * Math.sin(az) + oz * Math.cos(az));
  }

  private updateCamera(dt: number, now: number): void {
    const full = this.full;
    const sec = Math.min(0.05, Math.max(0, dt) / 1000);
    const cs = this.cam;
    // Seat: the camera walks around the table to whoever's turn it is — slowly, eased both ends.
    let azGoal = SEAT_AZ[this.seat];
    if (this.mode === 'menu') {
      this.menuSpin += dt * 0.00004;
      azGoal = SEAT_AZ.yellow + this.menuSpin;
    }
    if (this.snap) {
      this.az = azGoal;
      this.azVel.v = 0;
    } else if (sec > 0) {
      const left = damp(wrap(azGoal - this.az), 0, this.azVel, full ? 0.85 : 0.25, sec);
      this.az = azGoal - left;
    }
    if (this.orbitOn && full) this.orbit += dt * 0.00005;

    // Director: pick the shot for this moment, then glide there (critically damped, no overshoot).
    const shot = this.pickShot(now);
    if (this.snap || !cs.init) {
      cs.focus.copy(shot.focus);
      cs.fv.set(0, 0, 0);
      cs.dist = shot.dist;
      cs.el = shot.el;
      cs.azo = shot.azo;
      cs.dv.v = 0;
      cs.ev.v = 0;
      cs.av.v = 0;
      cs.init = true;
    } else if (sec > 0) {
      dampVec(cs.focus, shot.focus, cs.fv, shot.smooth, sec);
      cs.dist = damp(cs.dist, shot.dist, cs.dv, shot.smooth, sec);
      cs.el = damp(cs.el, shot.el, cs.ev, shot.smooth * 1.2, sec);
      cs.azo = damp(cs.azo, shot.azo, cs.av, shot.smooth * 1.6, sec);
    }
    this.snap = false;

    let az = this.az + this.orbit + cs.azo;
    let el = cs.el;
    let dist = this.fit.dist * cs.dist;
    if (this.mode === 'menu') {
      el = 0.6;
      dist = this.fit.dist * 1.08;
    }
    const intro = this.intro;
    if (intro) {
      // A calm settle onto the table rather than a spinning swoop.
      const c = easeInOutCubic(span(intro.t, 0, 2100 * intro.f));
      el = lerp(1.25, el, c);
      dist *= lerp(1.45, 1, c);
      az += (1 - c) * 0.45;
    }
    if (full) {
      // Mouse parallax only (user-driven); no idle sway, shake or head-bob.
      this.par.x += (this.par.tx - this.par.x) * approach(dt, 2);
      this.par.y += (this.par.ty - this.par.y) * approach(dt, 2);
      az += this.par.x * 0.03;
      el += this.par.y * 0.02;
    }
    this.look.copy(cs.focus);
    this.placeCamera(az, el, dist, this.look);
    const zoom = clamp01((1 - cs.dist) / 0.35);
    if (Math.abs(zoom - this.lastZoom) > 0.02) {
      this.lastZoom = zoom;
      this.canvas.parentElement?.style.setProperty('--zoom', zoom.toFixed(2));
    }
  }

  /** The pawn the camera should follow: whoever is "in hand" right now, newest first. */
  private followTarget(): PawnVisual | null {
    let best: PawnVisual | null = null;
    for (const v of this.pawns.values()) if (v.controlled && (!best || v.arrived > best.arrived)) best = v;
    return best;
  }

  /**
   * What the camera should look at right now. The camera only leans part of the way toward the
   * action and zooms gently; the whole board is shown whenever the player has to decide.
   */
  private pickShot(now: number): Shot {
    const base = this.fit.el;
    const overview: Shot = {
      focus: this.mode === 'game' ? this.aimFor(this.az) : new THREE.Vector3(),
      dist: 1,
      el: base,
      azo: 0,
      smooth: this.selectable.size > 0 ? 0.5 : 0.75,
    };
    if (!this.full || this.mode !== 'game' || this.intro || this.wipe3) return overview;
    const at = (x: number, y: number) => new THREE.Vector3(x - 7.5, 0, y - 7.5);
    const toward = (x: number, y: number, k: number) => overview.focus.clone().lerp(at(x, y), k);
    // Bots play often, so their shots stay wide; your own moments come a little closer.
    const human = this.turnHuman;
    if (this.celebrating) return { focus: new THREE.Vector3(), dist: 0.8, el: base - 0.1, azo: 0, smooth: 1.1 };
    if (now - this.capAt < 650) return { focus: toward(this.capPt[0], this.capPt[1], 0.7), dist: 0.72, el: base - 0.06, azo: 0, smooth: 0.5 };
    const mover = this.followTarget();
    if (mover) {
      this.lastMoverAt = now;
      const flying = mover.mood === 'dizzy';
      const sp = Math.hypot(mover.vx, mover.vy);
      const lead = sp > 0.5 ? 0.4 / sp : 0;
      return {
        focus: toward(mover.x + mover.vx * lead, mover.y + mover.vy * lead, flying ? 0.5 : human ? 0.75 : 0.5),
        dist: flying ? 0.9 : human ? 0.78 : 0.9,
        el: base - (flying ? 0.03 : 0.07),
        azo: 0,
        smooth: 0.62,
      };
    }
    if (now - this.finAt < 1300) return { focus: toward(this.finPt[0], this.finPt[1], 0.7), dist: 0.78, el: base - 0.05, azo: 0, smooth: 0.65 };
    const d = this.die;
    if (d.player) {
      const holding = d.rolled && this.selectable.size === 0 && this.rollAt > this.lastMoverAt && now - this.rollAt < 2800;
      if (d.rolling || holding) return { focus: toward(d.x, d.y, human ? 0.6 : 0.4), dist: human ? 0.82 : 0.92, el: base - 0.04, azo: 0, smooth: 0.7 };
      if (d.waiting) {
        const [cx, cy] = yardCenter(d.player);
        return { focus: toward(cx, cy, 0.25), dist: 0.93, el: base, azo: 0, smooth: 0.9 };
      }
    }
    return overview;
  }

  /** Slow motion for the capture moment (real-time based). */
  override timeScale(): number {
    if (!this.full) return 1;
    const e = performance.now() - this.slowAt;
    if (e < 0 || e > 700) return 1;
    if (e < 140) return lerp(1, 0.55, easeInOutSine(e / 140));
    if (e < 400) return 0.55;
    return lerp(0.55, 1, easeInOutSine((e - 400) / 300));
  }

  /* ------------------------------------------------------------- frame */

  override update(dt: number): void {
    super.update(dt);
    for (const [, o] of this.objs) if (o.vanishAt) o.vanish = clamp01((this.clock.now - o.vanishAt) / 220);
    if (this.dieObj.vanishAt) this.dieObj.vanish = clamp01((this.clock.now - this.dieObj.vanishAt) / 220);
  }

  override draw(dt: number): void {
    const now = this.clock.now;
    this.watchFrameRate(dt);
    this.gameRoot.visible = this.mode === 'game';
    this.updateCamera(dt, now);
    this.world.update(now / 1000, this.camera.position, this.full, this.intro ? { t: this.intro.t, f: this.intro.f } : null);
    this.syncBoard(now);
    if (this.mode === 'game') {
      this.syncPawns(now);
      this.syncDie(now);
      this.syncDecals(now);
      this.syncFx(now);
    }
    this.syncBits(dt);
    this.syncWipe(now);
    this.syncActive(now);
    this.syncThinking(now);
    this.gl.render(this.world.scene, this.camera);

    const o = this.octx;
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.clearRect(0, 0, this.overlay.width, this.overlay.height);
    if (this.mode === 'game') {
      o.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.drawBannerOverlay(now);
      this.drawMascot(now);
    }
  }

  private syncBoard(now: number): void {
    if (this.intro && this.art) {
      if (now - this.lastIntroPaint > 32) {
        this.lastIntroPaint = now;
        this.world.paintIntro(this.art, this.intro.t, this.intro.f);
      }
      this.world.useWork(true);
      this.boardBlank = false;
      return;
    }
    if (this.lastIntroPaint > 0 && !this.wipe3) {
      this.lastIntroPaint = -1e9;
    }
    this.world.useWork(this.wipe3 !== null || this.boardBlank || this.mode !== 'game');
  }

  private syncPawns(now: number): void {
    const intro = this.intro;
    const cam = this.camera.position;
    const right = this.tmpV.setFromMatrixColumn(this.camera.matrixWorld, 0);
    const rx = right.x;
    const rz = right.z;
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    const fl = Math.hypot(fwd.x, fwd.z) || 1;
    const fx = fwd.x / fl;
    const fz = fwd.z / fl;
    for (const v of this.pawns.values()) {
      const o = this.objs.get(v.id);
      if (!o) continue;
      let z = v.z;
      let visible = o.vanish < 1;
      if (intro) {
        const local = (intro.t - v.introAt) / (420 * intro.f);
        if (local < 0) visible = false;
        else z += 5.5 * (1 - easeOutBounce(clamp01(local)));
      }
      if (this.celebrating === v.owner && this.full) z += Math.abs(Math.sin(now * 0.0062 + v.index * 0.8)) * 0.9;
      z += this.idleLift(v, now) * 1.2;
      o.group.visible = visible;
      if (!visible) continue;
      const wx = v.x - 7.5;
      const wz = v.y - 7.5;
      o.group.position.set(wx, BOARD_TOP, wz);
      let s = v.scale * (1 - o.vanish);
      if (this.full) s *= 1 + Math.sin(now * 0.0026 + v.phase) * 0.02;
      const selected = this.selectable.has(v.id);
      if (selected) s *= 1 + Math.sin(now * 0.008 + v.index) * 0.03;
      const H = this.standeeH * s;
      let sx = v.sx;
      let sy = v.sy;
      const sinceLand = now - v.landAt;
      if (this.full && sinceLand < 170) {
        const k = Math.sin((sinceLand / 170) * Math.PI);
        sx *= 1 + k * 0.08;
        sy *= 1 - k * 0.09;
      }
      o.standee.scale.set(H * sx, H * sy, 1);
      o.standee.position.y = z + 0.065 * s - X.FEET_FROM_BOTTOM * H * sy;
      let yaw = Math.atan2(cam.x - wx, cam.z - wz);
      if (v.mood === 'dizzy' && z > 0.05 && this.full) yaw += Math.sin(now * 0.008) * 0.45;
      // Lean back toward the camera so cut-outs stay readable from above; tilt into hops.
      const lean = this.full ? THREE.MathUtils.clamp((v.vx * rx + v.vy * rz) * 0.03, -0.18, 0.18) : 0;
      o.standee.rotation.set(-this.cam.el * 0.5, yaw, v.spin - lean);
      o.base.position.y = z;
      o.base.scale.setScalar(s);
      const lift = Math.min(0.7, z * 0.16);
      o.blob.scale.setScalar(s * 1.05 * (1 - lift * 0.6));
      (o.blob.material as THREE.MeshBasicMaterial).opacity = 0.38 * (1 - lift);

      // Pupils glance in screen space, toward where the pawn will go next.
      const lx = v.look[0];
      const ly = v.look[1];
      const sxl = lx * rx + ly * rz;
      const syl = -(lx * fx + ly * fz) * 0.85;
      let mood: Mood = v.mood;
      if (this.celebrating === v.owner) mood = 'happy';
      const sinceBlink = now - v.blinkStart;
      const blink = sinceBlink < 160 ? 1 : 0;
      const animated = SPECIES[v.owner] === 'octopus' || mood === 'dizzy' || mood === 'sad';
      const frame = animated && this.full ? Math.floor((now / 1000 + v.phase) * 8) : 0;
      const key = `${mood}|${blink}|${Math.round(sxl * 3)}|${Math.round(syl * 3)}|${frame}|${v.flap > 0.4 ? 1 : 0}`;
      o.skin.draw({ look: [sxl, syl], blink, mood, t: now / 1000 + v.phase, flap: v.flap }, key);

      o.ring.visible = selected;
      if (selected) {
        o.ring.rotation.y = now * 0.0012;
        o.ring.scale.setScalar(1.25 * s + Math.sin(now * 0.008) * 0.05);
        (o.ring.material as THREE.MeshBasicMaterial).opacity = this.hover === v.id ? 1 : 0.85;
      }
      o.crown.visible = v.crown > 0;
      if (v.crown > 0) {
        if (Math.abs(v.crown - o.crownDrawn) > 0.02 || (v.crown >= 1 && o.crownDrawn < 1)) {
          X.drawCrownInto(o.crownCanvas, v.crown);
          o.crownTex.needsUpdate = true;
          o.crownDrawn = v.crown;
        }
        o.crown.position.set(0, 1.0, 0.02);
        o.crown.scale.setScalar(0.5);
      }
      if (v.landAt !== o.lastLand) {
        o.lastLand = v.landAt;
        if (this.full && !intro && now - v.landAt < 60) this.puff(wx, wz, s);
      }
    }
  }

  private syncDie(now: number): void {
    const d = this.die;
    const o = this.dieObj;
    const intro = this.intro;
    const show = !!d.player && d.appear > 0.02 && o.vanish < 1 && !(intro && intro.t < 1500 * intro.f);
    o.group.visible = show;
    if (!show) return;
    o.group.position.set(d.x - 7.5, BOARD_TOP, d.y - 7.5);
    const size = DIE * d.appear * (1 - o.vanish);
    let lift = 0;
    if (d.rolling) {
      if (o.seenRoll !== d.rollStart) {
        o.seenRoll = d.rollStart;
        const yaw = new THREE.Quaternion().setFromAxisAngle(AXIS_Y, Math.random() * TAU);
        o.target.copy(yaw).multiply(FACE_UP[d.result] ?? FACE_UP[1]);
        o.axis.set(Math.random() - 0.5, Math.random() * 0.5, Math.random() - 0.5).normalize();
        o.spin = (2.2 + Math.random() * 1.2) * Math.PI;
      }
      const t = clamp01((now - d.rollStart) / Math.max(1, d.rollDur));
      const e = easeOutCubic(t);
      o.cube.quaternion.copy(o.target).multiply(this.tmpQ.setFromAxisAngle(o.axis, (1 - e) * o.spin));
      lift = d.z * 1.5;
      o.rest.copy(o.target);
    } else {
      o.cube.quaternion.copy(o.rest);
      if (d.waiting) {
        o.cube.quaternion.multiply(this.tmpQ.setFromAxisAngle(AXIS_Z, Math.sin(now * 0.005) * 0.1));
        lift = Math.abs(Math.sin(now * 0.004)) * 0.14;
      }
    }
    const sinceLand = now - d.landAt;
    const squash = sinceLand < 180 ? Math.sin((sinceLand / 180) * Math.PI) * 0.1 : 0;
    o.cube.scale.set(size * (1 + squash), size * (1 - squash), size * (1 + squash));
    o.cube.position.y = (size * (1 - squash)) / 2 + lift;
    const k = Math.min(0.7, lift * 0.4);
    o.blob.scale.setScalar(size * 1.5 * (1 - k * 0.5));
    (o.blob.material as THREE.MeshBasicMaterial).opacity = 0.42 * (1 - k);
    o.question.visible = d.waiting && !d.rolling;
    o.question.position.y = size + 0.75 + Math.sin(now * 0.004) * 0.1;
    if (Math.abs(d.circle - o.circleDrawn) > 0.02 || (d.circle >= 1 && o.circleDrawn < 1) || (d.circle <= 0 && o.circleDrawn > 0)) {
      X.drawCircleInto(o.circleCanvas, d.circlePath, d.circle);
      o.circleTex.needsUpdate = true;
      o.circleDrawn = d.circle;
    }
    o.circle.visible = d.circle > 0.01;
  }

  private syncDecals(now: number): void {
    let i = 0;
    const seen = new Set<string>();
    for (const [id, m] of this.selectable) {
      const dest = this.destination(m);
      const key = `${dest[0].toFixed(2)},${dest[1].toFixed(2)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let mesh = this.destPool[i];
      if (!mesh) {
        mesh = new THREE.Mesh(this.geo.flat, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
        mesh.renderOrder = 4;
        this.destPool.push(mesh);
        this.gameRoot.add(mesh);
      }
      const mat = mesh.material as THREE.MeshBasicMaterial;
      const tex = m.captures.length ? this.tex.destRed : this.tex.destInk;
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
      mat.opacity = this.hover === id ? 0.95 : 0.55;
      mesh.visible = true;
      mesh.position.set(dest[0] - 7.5, BOARD_TOP + 0.008, dest[1] - 7.5);
      mesh.rotation.y = now * 0.0009;
      mesh.scale.setScalar(0.72);
      i++;
    }
    for (; i < this.destPool.length; i++) this.destPool[i].visible = false;
    for (const p of this.seated) {
      const quads = this.deepQuads[p];
      if (!quads) continue;
      quads.forEach((q, j) => ((q.material as THREE.MeshBasicMaterial).opacity = this.deepen[p][j]));
    }
  }

  /* ----------------------------------------------------------- effects */

  private textTex(text: string, color: string): { tex: THREE.Texture; aspect: number } {
    const key = `${text}|${color}`;
    let t = this.tex.text.get(key);
    if (!t) {
      const c = X.textCanvas(text, color);
      t = { tex: X.canvasTex(c), aspect: c.width / c.height };
      this.tex.text.set(key, t);
    }
    return t;
  }

  private makeFx(p: Particle): { obj: THREE.Object3D; mat: THREE.Material & { opacity: number } } | null {
    const sprite = (map: THREE.Texture) => {
      const mat = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false });
      return { obj: new THREE.Sprite(mat), mat };
    };
    const flat = (map: THREE.Texture) => {
      const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
      const obj = new THREE.Mesh(this.geo.flat, mat);
      obj.renderOrder = 5;
      return { obj, mat };
    };
    switch (p.kind) {
      case 'star': {
        const idx = [PLAYER_COLOR.red, PLAYER_COLOR.yellow, '#FFFFFF', PLAYER_COLOR.blue, PLAYER_COLOR.green].indexOf(p.color);
        return sprite(this.tex.stars[Math.max(0, idx)]);
      }
      case 'sparkle':
        return sprite(this.tex.twinkles[p.color === ACCENT ? 0 : p.color === PLAYER_COLOR.yellow ? 1 : 2]);
      case 'dot':
        return flat(this.tex.dotInk);
      case 'ring':
        return flat(this.tex.ringFx);
      case 'note': {
        const t = this.textTex(p.text ?? '', p.color);
        const s = sprite(t.tex);
        s.obj.userData.aspect = t.aspect;
        return s;
      }
      case 'print':
        return flat(this.footTex(p.tag ?? 'fox'));
      case 'bit': {
        const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color), side: THREE.DoubleSide, transparent: true, depthWrite: false });
        return { obj: new THREE.Mesh(this.geo.bit, mat), mat };
      }
      case 'shock': {
        const ring = flat(this.fxTex.ring);
        ring.mat.color = new THREE.Color(p.color);
        return ring;
      }
      case 'stamp': {
        const t = this.textTex(p.text ?? '', p.color);
        const st = sprite(t.tex);
        st.obj.userData.aspect = t.aspect;
        st.obj.renderOrder = 12;
        return st;
      }
      case 'smoke': {
        const sm = sprite(this.tex.puff);
        sm.mat.color = new THREE.Color(p.color);
        return sm;
      }
      default:
        return null;
    }
  }

  private syncFx(now: number): void {
    const live = new Set<Particle>();
    for (const p of this.effects.parts) {
      let entry = this.fx.get(p);
      if (!entry) {
        const made = this.makeFx(p);
        if (!made) continue;
        entry = made;
        this.fx.set(p, entry);
        this.gameRoot.add(entry.obj);
      }
      live.add(p);
      const { obj, mat } = entry;
      obj.visible = p.delay <= 0;
      const life = clamp01(p.age / p.life);
      const wx = p.x - 7.5;
      const wz = p.y - 7.5;
      switch (p.kind) {
        case 'star':
          obj.position.set(wx, BOARD_TOP + 0.5 + (p.alt ?? 0) + Math.sin(life * Math.PI) * 1.4, wz);
          obj.scale.setScalar(p.size * 2.3 * (1 - life * 0.4));
          mat.opacity = 1 - life * life;
          (mat as THREE.SpriteMaterial).rotation = p.rot;
          break;
        case 'sparkle': {
          const pulse = Math.sin(life * Math.PI);
          obj.position.set(wx, BOARD_TOP + 1.1 + life * 0.6, wz);
          obj.scale.setScalar(p.size * 2.6 * (0.6 + pulse * 0.6));
          mat.opacity = pulse;
          break;
        }
        case 'dot':
          obj.position.set(wx, BOARD_TOP + 0.009, wz);
          obj.scale.setScalar(p.size * 2.4);
          mat.opacity = 0.75 * (1 - life * life);
          break;
        case 'ring':
          obj.position.set(wx, BOARD_TOP + 0.01, wz);
          obj.scale.setScalar(p.size * (0.7 + life * 1.9));
          mat.opacity = 0.85 * (1 - life);
          break;
        case 'note': {
          const aspect = (obj.userData.aspect as number) ?? 2;
          obj.position.set(wx, BOARD_TOP + 2.1 + p.age * 0.0011, wz);
          obj.scale.set(0.62 * aspect, 0.62, 1);
          mat.opacity = life < 0.15 ? life / 0.15 : 1 - Math.max(0, (life - 0.6) / 0.4);
          break;
        }
        case 'print':
          obj.position.set(wx, BOARD_TOP + 0.008, wz);
          obj.rotation.y = -p.rot;
          obj.scale.setScalar(p.size * 2.6);
          mat.opacity = 0.55 * (1 - life * life);
          break;
        case 'bit': {
          const l1 = Math.min(1, life * 1.45);
          obj.position.set(wx, BOARD_TOP + 0.03 + (p.alt ?? 0) + 3.4 * l1 * (1 - l1), wz);
          if (l1 < 1) obj.rotation.set(p.rot * 2, p.rot * 1.3, p.rot);
          else obj.rotation.set(-Math.PI / 2, 0, p.rot);
          obj.scale.setScalar(p.size * 2.3);
          mat.opacity = life > 0.82 ? (1 - life) / 0.18 : 1;
          break;
        }
        case 'shock':
          obj.position.set(wx, BOARD_TOP + 0.012, wz);
          obj.scale.setScalar(p.size * (0.4 + life * 1.7));
          mat.opacity = 0.85 * Math.pow(1 - life, 1.2);
          break;
        case 'stamp': {
          const aspect = (obj.userData.aspect as number) ?? 2;
          const k = life < 0.16 ? easeOutBack(life / 0.16) : 1;
          obj.position.set(wx, BOARD_TOP + 2.0 + life * 0.5, wz);
          obj.scale.set(0.95 * aspect * k, 0.95 * k, 1);
          (mat as THREE.SpriteMaterial).rotation = p.rot;
          mat.opacity = life > 0.75 ? (1 - life) / 0.25 : 1;
          break;
        }
        case 'smoke':
          obj.position.set(wx, BOARD_TOP + 0.5 + life * 1.4, wz);
          obj.scale.setScalar(p.size * 3 * (0.5 + life * 0.9));
          mat.opacity = 0.5 * (1 - life);
          break;
      }
    }
    for (const [p, entry] of this.fx) {
      if (live.has(p)) continue;
      entry.obj.removeFromParent();
      entry.mat.dispose();
      this.fx.delete(p);
    }
    const livePaths = new Set<DottedPath>();
    for (const path of this.effects.paths) {
      livePaths.add(path);
      let pts = this.pathObjs.get(path);
      if (!pts) {
        const arr = new Float32Array(path.pts.length * 3);
        path.pts.forEach(([x, y], i) => {
          arr[i * 3] = x - 7.5;
          arr[i * 3 + 1] = BOARD_TOP + (path.h?.[i] ?? 0.05);
          arr[i * 3 + 2] = y - 7.5;
        });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        pts = new THREE.Points(
          g,
          new THREE.PointsMaterial({ map: this.tex.dot, color: new THREE.Color(INK), size: 0.2, transparent: true, depthWrite: false }),
        );
        this.pathObjs.set(path, pts);
        this.gameRoot.add(pts);
      }
      pts.geometry.setDrawRange(0, Math.floor(path.reveal * path.pts.length));
      (pts.material as THREE.PointsMaterial).opacity = path.fade < 0 ? 0.85 : 0.85 * (1 - path.fade / 900);
    }
    for (const [path, pts] of this.pathObjs) {
      if (livePaths.has(path)) continue;
      pts.removeFromParent();
      pts.geometry.dispose();
      (pts.material as THREE.Material).dispose();
      this.pathObjs.delete(path);
    }
    void now;
  }

  private puff(wx: number, wz: number, s: number): void {
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.tex.puff, transparent: true, depthWrite: false });
      const sp = new THREE.Sprite(mat);
      const a = (i / 3) * TAU + Math.random();
      sp.position.set(wx + Math.cos(a) * 0.25 * s, BOARD_TOP + 0.12, wz + Math.sin(a) * 0.25 * s);
      this.gameRoot.add(sp);
      this.bits.push({
        obj: sp,
        mat,
        vel: new THREE.Vector3(Math.cos(a) * 0.9, 0.5, Math.sin(a) * 0.9),
        spin: new THREE.Vector3(),
        age: 0,
        life: 420,
        delay: 0,
        kind: 'puff',
        size: 0.32 * s,
      });
    }
  }

  private syncBits(dt: number): void {
    const sec = dt / 1000;
    for (const b of this.bits) {
      if (b.delay > 0) {
        b.delay -= dt;
        continue;
      }
      b.obj.visible = true;
      b.age += dt;
      const life = b.age / b.life;
      if (b.kind === 'confetti') {
        const grounded = b.obj.position.y <= BOARD_TOP + 0.03;
        if (!grounded) {
          b.vel.y = Math.max(-2.3, b.vel.y - 0.5 * sec);
          b.obj.position.x += (b.vel.x + Math.sin(b.age * 0.003 + b.spin.x) * 0.7) * sec;
          b.obj.position.y += b.vel.y * sec;
          b.obj.position.z += b.vel.z * sec;
          b.obj.rotation.x += b.spin.x * sec;
          b.obj.rotation.y += b.spin.y * sec;
          b.obj.rotation.z += b.spin.z * sec;
        } else {
          b.obj.position.y = BOARD_TOP + 0.02;
          b.obj.rotation.x = -Math.PI / 2;
        }
        b.mat.opacity = life > 0.85 ? (1 - life) / 0.15 : 1;
      } else if (b.kind === 'puff') {
        b.obj.position.addScaledVector(b.vel, sec);
        b.obj.scale.setScalar(b.size * (0.6 + life * 1.1));
        b.mat.opacity = 0.9 * (1 - life);
      } else {
        b.vel.y -= 9 * sec;
        b.obj.position.addScaledVector(b.vel, sec);
        if (b.obj.position.y < BOARD_TOP + 0.03) {
          b.obj.position.y = BOARD_TOP + 0.03;
          b.vel.set(0, 0, 0);
        }
        b.mat.opacity = 1 - Math.max(0, (life - 0.6) / 0.4);
      }
    }
    const keep: Bit[] = [];
    for (const b of this.bits) {
      if (b.age < b.life) keep.push(b);
      else {
        b.obj.removeFromParent();
        b.mat.dispose();
      }
    }
    this.bits = keep;
  }

  private clearFx(): void {
    for (const entry of this.fx.values()) {
      entry.obj.removeFromParent();
      entry.mat.dispose();
    }
    this.fx.clear();
    for (const pts of this.pathObjs.values()) pts.removeFromParent();
    this.pathObjs.clear();
    for (const b of this.bits) {
      b.obj.removeFromParent();
      b.mat.dispose();
    }
    this.bits = [];
  }

  /* -------------------------------------------------------------- wipe */

  /** A big pink eraser scrubs the board clean, knocking the pieces away. */
  override playWipe(speed: number): Tween {
    this.world.copyBoardToWork();
    this.world.useWork(true);
    const pts: Pt[] = [];
    const rows = 7;
    for (let r = 0; r < rows; r++) {
      const y = 1 + (r * 13) / (rows - 1);
      const ltr = r % 2 === 0;
      for (let i = 0; i <= 8; i++) {
        const f = i / 8;
        pts.push([ltr ? -1.6 + f * 18.2 : 16.6 - f * 18.2, y + Math.sin(i * 1.3 + r) * 0.25]);
      }
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const eraser = new THREE.Group();
    const pink = new THREE.Mesh(new RoundedBoxGeometry(2.4, 0.8, 1.15, 3, 0.14), new THREE.MeshLambertMaterial({ color: new THREE.Color('#F0A9A3') }));
    const sleeve = new THREE.Mesh(new RoundedBoxGeometry(1, 0.86, 1.2, 2, 0.06), new THREE.MeshLambertMaterial({ color: new THREE.Color(PLAYER_COLOR.blue) }));
    sleeve.position.x = 0.75;
    pink.castShadow = true;
    sleeve.castShadow = true;
    eraser.add(pink, sleeve);
    this.world.scene.add(eraser);
    this.wipe3 = { pts, cum, len: cum[cum.length - 1], done: 0, target: 0, eraser, lastCrumb: 0 };
    const tween = this.clock.tween((this.full ? 1100 : 650) * speed, (p) => {
      if (this.wipe3) this.wipe3.target = p * this.wipe3.len;
    });
    void tween.then(() => {
      if (!this.wipe3) return;
      this.wipe3.eraser.removeFromParent();
      this.wipe3 = null;
      this.world.paintBlank();
      this.boardBlank = true;
      for (const o of this.objs.values()) o.group.visible = false;
    });
    return tween;
  }

  private wipePoint(w: Wipe3, at: number): { p: Pt; a: number } {
    let i = 1;
    while (i < w.cum.length - 1 && w.cum[i] < at) i++;
    const seg = w.cum[i] - w.cum[i - 1] || 1;
    const f = clamp01((at - w.cum[i - 1]) / seg);
    const a = w.pts[i - 1];
    const b = w.pts[i];
    return { p: [lerp(a[0], b[0], f), lerp(a[1], b[1], f)], a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  }

  private syncWipe(now: number): void {
    const w = this.wipe3;
    if (!w) return;
    if (w.target > w.done) {
      const seg: Pt[] = [this.wipePoint(w, w.done).p];
      for (let i = 0; i < w.pts.length; i++) if (w.cum[i] > w.done && w.cum[i] < w.target) seg.push(w.pts[i]);
      seg.push(this.wipePoint(w, w.target).p);
      this.world.erase(seg, 2.3);
      w.done = w.target;
    }
    const head = this.wipePoint(w, w.done);
    w.eraser.position.set(head.p[0] - 7.5, BOARD_TOP + 0.42 + Math.abs(Math.sin(now * 0.03)) * 0.05, head.p[1] - 7.5);
    w.eraser.rotation.set(0, -head.a, Math.sin(now * 0.025) * 0.07);
    for (const [id, o] of this.objs) {
      const v = this.pawns.get(id);
      if (!v || o.vanishAt) continue;
      if (Math.hypot(v.x - head.p[0], v.y - head.p[1]) < 1.5) {
        o.vanishAt = now;
        this.puff(v.x - 7.5, v.y - 7.5, v.scale);
      }
    }
    const d = this.die;
    if (d.player && !this.dieObj.vanishAt && Math.hypot(d.x - head.p[0], d.y - head.p[1]) < 1.5) this.dieObj.vanishAt = now;
    if (now - w.lastCrumb > 45 && this.full) {
      w.lastCrumb = now;
      const mat = new THREE.SpriteMaterial({ map: this.tex.dot, color: new THREE.Color(Math.random() < 0.5 ? '#E7A39D' : '#B9AE9E'), transparent: true, depthWrite: false });
      const sp = new THREE.Sprite(mat);
      sp.position.set(head.p[0] - 7.5 + (Math.random() - 0.5) * 1.6, BOARD_TOP + 0.3, head.p[1] - 7.5 + (Math.random() - 0.5) * 1.2);
      sp.scale.setScalar(0.12 + Math.random() * 0.08);
      this.world.scene.add(sp);
      this.bits.push({
        obj: sp,
        mat,
        vel: new THREE.Vector3((Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, (Math.random() - 0.5) * 2),
        spin: new THREE.Vector3(),
        age: 0,
        life: 900,
        delay: 0,
        kind: 'crumb',
        size: 1,
      });
    }
  }

  /* --------------------------------------------------------- hit tests */

  private footTex(species: string): THREE.Texture {
    let t = this.fxTex.prints.get(species);
    if (!t) {
      t = X.canvasTex(X.footprintCanvas(species));
      this.fxTex.prints.set(species, t);
    }
    return t;
  }

  /** Thought cloud with bouncing dots over a bot's yard while it decides. */
  private syncThinking(now: number): void {
    if (!this.thinkObjs) {
      const cloud = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fxTex.cloud, transparent: true, depthWrite: false }));
      cloud.renderOrder = 9;
      const dots = [0, 1, 2].map(() => {
        const d = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.dotInk, transparent: true, depthWrite: false, depthTest: false }));
        d.renderOrder = 10;
        return d;
      });
      this.thinkObjs = [cloud, ...dots];
      for (const o of this.thinkObjs) this.gameRoot.add(o);
    }
    const p = this.thinking;
    const show = this.mode === 'game' && !!p && !this.intro;
    for (const o of this.thinkObjs) o.visible = show;
    if (!show || !p) return;
    const [cx, cy] = yardCenter(p);
    const k = easeOutBack(clamp01((now - this.thinkingAt) / 260));
    const base = new THREE.Vector3(cx - 7.5, BOARD_TOP + 2.6 + Math.sin(now * 0.004) * 0.08, cy - 7.5);
    const [cloud, ...dots] = this.thinkObjs;
    cloud.position.copy(base);
    cloud.scale.set(1.7 * k, 1.12 * k, 1);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    dots.forEach((d, i) => {
      d.position.copy(base).addScaledVector(right, (i - 1) * 0.36 * k);
      d.position.y += 0.08 + Math.abs(Math.sin(now * 0.008 + i * 0.7)) * 0.14;
      d.scale.setScalar(0.24 * k);
    });
  }

  /** In 3D the die is thrown from your side of the table into the yard. */
  override dieLaunch(player: PlayerId): Pt {
    const [cx, cy] = yardCenter(player);
    return [cx + Math.sin(this.az) * 3.3, cy + Math.cos(this.az) * 3.3];
  }

  /** If the phone struggles, render at a lower resolution (never raises it back mid-game). */
  private watchFrameRate(dt: number): void {
    if (dt <= 0) return;
    this.slowFrames = dt > 30 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 2);
    if (this.slowFrames > 90 && this.quality > 0.62) {
      this.slowFrames = 0;
      this.quality -= 0.13;
      this.resize(this.vw, this.vh);
    }
  }

  private syncActive(now: number): void {
    const p = this.activePlayer;
    if (!this.activeMesh) {
      this.activeMesh = new THREE.Mesh(this.geo.flat, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      this.activeMesh.renderOrder = 4;
      this.gameRoot.add(this.activeMesh);
    }
    const m = this.activeMesh;
    m.visible = this.mode === 'game' && !!p && !this.intro && !this.celebrating && !this.wipe3;
    if (!m.visible || !p) return;
    let tex = this.activeTex.get(p);
    if (!tex) {
      const c = makeCanvas(512, 512);
      const ctx = ctx2d(c);
      ctx.translate(256, 256);
      ctx.scale(512 / 6.6, 512 / 6.6);
      drawResultCircle(ctx, this.yardLoops[p], 1, 0.11, PLAYER_DEEP[p]);
      tex = X.canvasTex(c);
      this.activeTex.set(p, tex);
    }
    const mat = m.material as THREE.MeshBasicMaterial;
    if (mat.map !== tex) {
      mat.map = tex;
      mat.needsUpdate = true;
    }
    const [cx, cy] = yardCenter(p);
    const k = clamp01((now - this.activeAt) / 450);
    m.position.set(cx - 7.5, BOARD_TOP + 0.006, cy - 7.5);
    m.scale.setScalar(6.6 * (1.12 - 0.12 * easeOutCubic(k)));
    mat.opacity = k * (this.full ? 0.78 + Math.sin(now * 0.003) * 0.14 : 0.85);
  }

  private project(x: number, y: number, h: number): Pt {
    const v = new THREE.Vector3(x - 7.5, BOARD_TOP + h, y - 7.5).project(this.camera);
    return [((v.x + 1) / 2) * this.vw, ((1 - v.y) / 2) * this.vh];
  }

  override toScreen(u: number, v: number): Pt {
    return this.project(u, v, 0);
  }

  override hitPawn(x: number, y: number, candidates: Iterable<PawnId>): PawnId | null {
    let best: PawnId | null = null;
    let bestD = Infinity;
    for (const id of candidates) {
      const v = this.pawns.get(id);
      if (!v) continue;
      const H = this.standeeH * v.scale;
      const [sx, sy] = this.project(v.x, v.y, v.z + H * 0.42);
      const [tx, ty] = this.project(v.x, v.y, v.z + H * 0.9);
      const radius = Math.max(26, Math.hypot(sx - tx, sy - ty) * 1.25);
      const d = Math.hypot(x - sx, y - sy);
      if (d < radius && d < bestD) {
        best = id;
        bestD = d;
      }
    }
    return best;
  }

  override hitDie(x: number, y: number): boolean {
    const d = this.die;
    if (!d.player) return false;
    const [sx, sy] = this.project(d.x, d.y, DIE * 0.5);
    const [tx, ty] = this.project(d.x, d.y, DIE * 1.4);
    return Math.hypot(x - sx, y - sy) < Math.max(32, Math.hypot(sx - tx, sy - ty) * 1.3);
  }
}
