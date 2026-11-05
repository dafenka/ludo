import * as THREE from 'three';
import { mulberry32 } from '../game/rng';
import type { BoardArt } from '../render/boardArt';
import { type DoodleKind, drawDoodles, drawSprinkle } from '../render/doodles';
import { INK, PAPER, PLAYER_COLOR } from '../render/palette';
import { type Pt, drawStroke } from '../render/pencil';
import { type Rect, clamp01, ctx2d, easeOutBack, makeCanvas, span } from '../render/util';
import { blankCardCanvas, canvasTex, paperTileCanvas, starCanvas, sticker, wingCanvas } from './textures';

export const BOARD_TOP = 0.08;
export const BOARD_PX = 1536;
const WORK_PX = 768;

interface Popper {
  outer: THREE.Object3D;
  pivot: THREE.Object3D;
  mesh: THREE.Mesh;
  billboard: boolean;
  flat: boolean;
}

const deg = (d: number) => (d * Math.PI) / 180;
const at = (d: number, r: number): [number, number] => [Math.cos(deg(d)) * r, Math.sin(deg(d)) * r];

function doodleCanvas(kind: DoodleKind, hPx: number, aspect: number, seed: number): HTMLCanvasElement {
  const w = Math.round(hPx * aspect);
  const pad = Math.round(hPx * 0.07);
  const c = makeCanvas(w + pad * 2, hPx + pad * 2);
  drawDoodles(ctx2d(c), { doodles: [{ kind, x: pad, y: pad, w, h: hPx, seed }], sprinkles: [] });
  return c;
}

/**
 * The whole sheet of paper the game lives on: an endless cream ground that fades into
 * the paper colour, the board card, and pop-up doodles standing around it.
 */
export class World {
  readonly scene = new THREE.Scene();
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.3);
  readonly boardCanvas = makeCanvas(BOARD_PX, BOARD_PX);
  readonly workCanvas = makeCanvas(WORK_PX, WORK_PX);
  readonly boardMesh: THREE.Mesh;
  private boardTex: THREE.CanvasTexture;
  private workTex: THREE.CanvasTexture;
  private topMat: THREE.MeshBasicMaterial;
  private blank = blankCardCanvas(WORK_PX);
  private poppers: Popper[] = [];
  private beam = new THREE.Group();
  private lighthouse!: Popper;
  private lamp = new THREE.Vector3();
  private plane = new THREE.Group();
  private balloon!: Popper;
  private kite!: Popper;
  private kiteLine: THREE.Line;
  private turtle!: Popper;
  private boat!: Popper;
  private compass!: Popper;
  private clouds: { p: Popper; a: number; r: number; y: number }[] = [];
  private butterflies: { g: THREE.Group; l: THREE.Mesh; r: THREE.Mesh; phase: number; speed: number }[] = [];

  constructor(
    private aniso: number,
    shadowSize = 2048,
  ) {
    const s = this.scene;
    s.background = new THREE.Color(PAPER);
    s.fog = new THREE.Fog(PAPER, 34, 115);

    s.add(new THREE.HemisphereLight(0xfffaf0, 0xd8caa8, 1.6));
    this.sun.position.set(-11, 24, 9);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -22;
    sc.right = 22;
    sc.top = 22;
    sc.bottom = -22;
    sc.near = 1;
    sc.far = 70;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    s.add(this.sun, this.sun.target);

    const tile = canvasTex(paperTileCanvas(), true);
    tile.repeat.set(36, 36);
    tile.anisotropy = aniso;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(360, 360), new THREE.MeshBasicMaterial({ map: tile }));
    ground.rotation.x = -Math.PI / 2;
    s.add(ground);

    // Transparent plane that only shows shadows, so the drawn colours stay exactly as drawn.
    const catcher = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70),
      new THREE.ShadowMaterial({ opacity: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.y = BOARD_TOP + 0.001;
    catcher.receiveShadow = true;
    catcher.renderOrder = 1;
    s.add(catcher);

    this.boardTex = canvasTex(this.boardCanvas);
    this.boardTex.anisotropy = aniso;
    this.workTex = canvasTex(this.workCanvas);
    this.workTex.anisotropy = aniso;
    this.topMat = new THREE.MeshBasicMaterial({ map: this.workTex });
    const side = new THREE.MeshBasicMaterial({ color: new THREE.Color('#E6DBBF') });
    this.boardMesh = new THREE.Mesh(new THREE.BoxGeometry(15, BOARD_TOP, 15), [side, side, this.topMat, side, side, side]);
    this.boardMesh.position.y = BOARD_TOP / 2;
    this.boardMesh.castShadow = true;
    s.add(this.boardMesh);

    this.kiteLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(Array.from({ length: 9 }, () => new THREE.Vector3())),
      new THREE.LineBasicMaterial({ color: new THREE.Color(INK), transparent: true, opacity: 0.7 }),
    );
    s.add(this.kiteLine);
    this.buildDoodles();
  }

  /* ---------------------------------------------------------- doodles */

  private popper(canvas: HTMLCanvasElement, height: number, opts: { flat?: boolean; billboard?: boolean; shadow?: boolean; sink?: number } = {}): Popper {
    const tex = canvasTex(canvas);
    tex.anisotropy = this.aniso;
    const aspect = canvas.width / canvas.height;
    const flat = opts.flat ?? false;
    const geo = new THREE.PlaneGeometry(height * aspect, height);
    if (flat) geo.rotateX(-Math.PI / 2);
    else geo.translate(0, height / 2 - (opts.sink ?? 0) * height, 0);
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    if (opts.shadow ?? !flat) {
      mesh.castShadow = true;
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.45 });
    }
    const pivot = new THREE.Group();
    pivot.add(mesh);
    const outer = new THREE.Group();
    outer.add(pivot);
    this.scene.add(outer);
    const p: Popper = { outer, pivot, mesh, billboard: opts.billboard ?? !flat, flat };
    this.poppers.push(p);
    return p;
  }

  private buildDoodles(): void {
    const stick = (kind: DoodleKind, px: number, aspect: number, seed: number) => sticker(doodleCanvas(kind, px, aspect, seed), Math.max(4, px * 0.02));

    this.lighthouse = this.popper(stick('lighthouse', 420, 0.6, 11), 5.8, { sink: 0.05 });
    this.lighthouse.outer.position.set(...xz(at(146, 12.6)));
    // Beam tilted a little upward so it sweeps over the sheet, not across the board.
    const beamGeo = new THREE.ConeGeometry(1.4, 8, 32, 1, true);
    beamGeo.translate(0, -4, 0);
    beamGeo.rotateZ(Math.PI / 2 + 0.2);
    const beam = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#F2D57C'), transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.beam.add(beam);
    this.scene.add(this.beam);

    this.boat = this.popper(stick('sailboat', 300, 1.15, 23), 2.8, { sink: 0.04 });
    this.boat.outer.position.set(...xz(at(32, 12.8)));
    const waveC = makeCanvas(512, 160);
    const wctx = ctx2d(waveC);
    wctx.strokeStyle = PLAYER_COLOR.blue;
    wctx.lineCap = 'round';
    for (let row = 0; row < 4; row++) {
      wctx.lineWidth = 9 - row;
      wctx.globalAlpha = 0.85 - row * 0.12;
      wctx.beginPath();
      for (let x = 20; x <= 492; x += 8) {
        const y = 30 + row * 34 + Math.sin(x / 26 + row) * 9;
        if (x === 20) wctx.moveTo(x, y);
        else wctx.lineTo(x, y);
      }
      wctx.stroke();
    }
    const waves = this.popper(waveC, 1.6, { flat: true, shadow: false });
    waves.outer.position.set(this.boat.outer.position.x, 0.01, this.boat.outer.position.z);
    waves.outer.rotation.y = -deg(32) - Math.PI / 2;

    const compassC = doodleCanvas('compass', 420, 1, 31);
    this.compass = this.popper(compassC, 4.8, { flat: true, shadow: false });
    this.compass.outer.position.set(at(-38, 11.8)[0], 0.012, at(-38, 11.8)[1]);
    this.compass.outer.rotation.y = deg(38) + Math.PI / 2;

    this.balloon = this.popper(stick('balloon', 360, 0.72, 41), 3.4, { shadow: true });
    this.kite = this.popper(stick('kite', 360, 0.6, 53), 3.6);
    this.turtle = this.popper(stick('turtle', 240, 1.4, 67), 1.9, { sink: 0.06 });

    // Clouds and a few stars in the sky.
    const rng = mulberry32(77);
    for (let i = 0; i < 7; i++) {
      const c = makeCanvas(260, 150);
      drawSprinkle(ctx2d(c), { kind: 'cloud', x: 130, y: 82, s: 48, seed: 300 + i, filled: false });
      const p = this.popper(sticker(c, 5), 2.4 + rng() * 1.4, { shadow: false });
      this.clouds.push({ p, a: i * 51 + 18 + rng() * 20, r: 18 + rng() * 8, y: 10 + rng() * 3.5 });
    }
    const starTex = canvasTex(starCanvas(PLAYER_COLOR.yellow));
    for (let i = 0; i < 12; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, transparent: true, depthWrite: false }));
      const [x, z] = at(i * 30 + rng() * 20, 16 + rng() * 14);
      sp.position.set(x, 11 + rng() * 6, z);
      sp.scale.setScalar(0.5 + rng() * 0.5);
      this.scene.add(sp);
    }

    // Paper plane: a real folded mesh with pencil edges.
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          0, 0, 0.95, -0.62, 0.08, -0.55, 0, 0.03, -0.5,
          0, 0, 0.95, 0, 0.03, -0.5, 0.62, 0.08, -0.55,
          0, 0, 0.95, 0, 0.03, -0.5, 0, -0.24, -0.46,
        ]),
        3,
      ),
    );
    geo.computeVertexNormals();
    const body = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
    body.castShadow = true;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: new THREE.Color(INK) }));
    this.plane.add(body, edges);
    this.plane.scale.setScalar(1.1);
    this.scene.add(this.plane);

    // Two colored pencils lying on the paper.
    this.pencil(PLAYER_COLOR.red, at(-148, 10.6), deg(20));
    this.pencil(PLAYER_COLOR.blue, at(-163, 11.6), deg(-8));
    this.pencil(PLAYER_COLOR.green, at(70, 11.4), deg(96));

    // Two paper butterflies flutter around the edge of the board.
    [PLAYER_COLOR.yellow, PLAYER_COLOR.red].forEach((color, i) => {
      const tex = canvasTex(wingCanvas(color, 700 + i));
      const geo = new THREE.PlaneGeometry(0.66, 0.53);
      geo.translate(0.33, 0, 0);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide });
      const l = new THREE.Mesh(geo, mat);
      const r = new THREE.Mesh(geo, mat);
      r.scale.x = -1;
      for (const m of [l, r]) {
        m.castShadow = true;
        m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.4 });
      }
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.38, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(INK) }));
      body.rotation.x = Math.PI / 2;
      const g = new THREE.Group();
      g.add(l, r, body);
      this.scene.add(g);
      this.butterflies.push({ g, l, r, phase: i * 2.4, speed: 0.14 + i * 0.03 });
    });
  }

  private pencil(color: string, [x, z]: [number, number], rotY: number): void {
    const g = new THREE.Group();
    const lam = (c: string) => new THREE.MeshLambertMaterial({ color: new THREE.Color(c) });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 6, 6), lam(color));
    body.rotation.z = Math.PI / 2;
    const wood = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.7, 6), lam('#E8C99A'));
    wood.rotation.z = -Math.PI / 2;
    wood.position.x = 3.35;
    const lead = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.26, 6), lam(color));
    lead.rotation.z = -Math.PI / 2;
    lead.position.x = 3.58;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.4, 12), lam('#F0A9A3'));
    cap.rotation.z = Math.PI / 2;
    cap.position.x = -3.2;
    for (const m of [body, wood, lead, cap]) m.castShadow = true;
    g.add(body, wood, lead, cap);
    g.position.set(x, 0.2, z);
    g.rotation.y = rotY;
    this.scene.add(g);
  }

  /* ------------------------------------------------------------ board */

  paintBoard(art: BoardArt): void {
    const ctx = ctx2d(this.boardCanvas);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, BOARD_PX, BOARD_PX);
    ctx.drawImage(art.fills, 0, 0, BOARD_PX, BOARD_PX);
    const k = BOARD_PX / 15;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    for (const s of art.strokes) drawStroke(ctx, s);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.boardTex.needsUpdate = true;
  }

  paintBlank(): void {
    ctx2d(this.workCanvas).drawImage(this.blank, 0, 0);
    this.workTex.needsUpdate = true;
  }

  copyBoardToWork(): void {
    ctx2d(this.workCanvas).drawImage(this.boardCanvas, 0, 0, WORK_PX, WORK_PX);
    this.workTex.needsUpdate = true;
  }

  /** The sketch-in intro, drawn at half resolution: lines first, then crayon sweeps per corner. */
  paintIntro(art: BoardArt, T: number, f: number): void {
    const ctx = ctx2d(this.workCanvas);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.blank, 0, 0);
    const k = WORK_PX / 15;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const cd = art.fills.width / 15;
    const quads: { r: Rect; o: Pt; d: Pt }[] = [
      { r: { x: 0, y: 0, w: 7.5, h: 7.5 }, o: [0, 0], d: [1, 1] },
      { r: { x: 7.5, y: 0, w: 7.5, h: 7.5 }, o: [15, 0], d: [-1, 1] },
      { r: { x: 7.5, y: 7.5, w: 7.5, h: 7.5 }, o: [15, 15], d: [-1, -1] },
      { r: { x: 0, y: 7.5, w: 7.5, h: 7.5 }, o: [0, 15], d: [1, -1] },
    ];
    quads.forEach((q, i) => {
      const p = span(T, (280 + i * 150) * f, 480 * f);
      if (p <= 0) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(q.r.x, q.r.y, q.r.w, q.r.h);
      ctx.clip();
      if (p < 1) {
        const dx = q.d[0] * Math.SQRT1_2;
        const dy = q.d[1] * Math.SQRT1_2;
        const ex = -dy;
        const ey = dx;
        const L = 11;
        const s = p * (L + 0.8);
        ctx.beginPath();
        for (let j = 0; j <= 22; j++) {
          const u = -L + (2 * L * j) / 22;
          const zig = (j % 2 ? 0.32 : -0.32) * (1 - p * 0.5);
          const px = q.o[0] + dx * (s + zig) + ex * u;
          const py = q.o[1] + dy * (s + zig) + ey * u;
          if (j === 0) ctx.moveTo(px, py);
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
    for (const st of art.strokes) drawStroke(ctx, st, clamp01((lt - st.delay) / 0.35));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.workTex.needsUpdate = true;
  }

  /** Rub out part of the board along a path (board units), revealing the blank card. */
  erase(path: Pt[], widthUnits: number): void {
    if (path.length < 2) return;
    const ctx = ctx2d(this.workCanvas);
    const k = WORK_PX / 15;
    const pat = ctx.createPattern(this.blank, 'no-repeat');
    if (!pat) return;
    ctx.save();
    ctx.strokeStyle = pat;
    ctx.lineWidth = widthUnits * k;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    path.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)));
    ctx.stroke();
    ctx.restore();
    this.workTex.needsUpdate = true;
  }

  useWork(on: boolean): void {
    const map = on ? this.workTex : this.boardTex;
    if (this.topMat.map !== map) {
      this.topMat.map = map;
      this.topMat.needsUpdate = true;
    }
  }

  /* ----------------------------------------------------------- update */

  update(t: number, cam: THREE.Vector3, full: boolean, intro: { t: number; f: number } | null): void {
    const tt = full ? t : 0;
    // Balloon drifts slowly around the sheet; kite sways; turtle strolls around the board.
    const ba = deg(-112) + tt * 0.02;
    // Far out and high: from the game camera the balloon must stay in the sky
    // around the sheet, never drift across a yard where pawns need counting.
    this.balloon.outer.position.set(Math.cos(ba) * 15, 8.8 + Math.sin(tt * 0.7) * 0.4, Math.sin(ba) * 15);
    const [kx, kz] = at(-8, 14.5);
    this.kite.outer.position.set(kx + Math.sin(tt * 0.8) * 0.4, 7.3 + Math.sin(tt * 1.1) * 0.35, kz);
    this.kite.mesh.rotation.z = Math.sin(tt * 1.3) * 0.12;
    const ta = deg(110) + tt * 0.035;
    this.turtle.outer.position.set(Math.cos(ta) * 11.2, Math.abs(Math.sin(tt * 5)) * 0.04, Math.sin(ta) * 11.2);
    for (const c of this.clouds) {
      const a = deg(c.a) + tt * 0.004;
      c.p.outer.position.set(Math.cos(a) * c.r, c.y + Math.sin(tt * 0.3 + c.a) * 0.2, Math.sin(a) * c.r);
    }

    this.poppers.forEach((p, i) => {
      if (p.billboard) p.outer.rotation.y = Math.atan2(cam.x - p.outer.position.x, cam.z - p.outer.position.z);
      const k = intro ? span(intro.t, (220 + i * 70) * intro.f, 560 * intro.f) : 1;
      if (p.flat) p.pivot.scale.setScalar(Math.max(0.001, easeOutBack(k)));
      else p.pivot.rotation.x = (-Math.PI / 2) * (1 - easeOutBack(k)) - 0.15 * k;
    });

    // The turtle's drawing faces right: flip it when it walks left on screen.
    const yaw = this.turtle.outer.rotation.y;
    const dirX = -Math.sin(ta);
    const dirZ = Math.cos(ta);
    const facing = dirX * Math.cos(yaw) - dirZ * Math.sin(yaw);
    this.turtle.mesh.scale.x = facing < 0 ? -1 : 1;

    // Lighthouse beam, attached at the lamp once the lighthouse has popped up.
    this.lighthouse.outer.updateMatrixWorld(true);
    this.lamp.set(0, 5.8 * 0.675, 0);
    this.lighthouse.mesh.localToWorld(this.lamp);
    this.beam.position.copy(this.lamp);
    this.beam.rotation.y = full ? t * 0.4 : 0.9;
    this.beam.visible = this.lighthouse.pivot.rotation.x > -0.3;

    // Kite string down to a stake in the ground.
    const pos = this.kiteLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    const top = this.kite.outer.position;
    const [ax, az] = at(-14, 11.6);
    for (let i = 0; i < 9; i++) {
      const f = i / 8;
      pos.setXYZ(i, top.x + (ax - top.x) * f, top.y * (1 - f) - Math.sin(f * Math.PI) * 1.2 + 0.05, top.z + (az - top.z) * f);
    }
    pos.needsUpdate = true;

    // Paper plane circles AROUND the board and banks into the turns. It used to fly a
    // figure-eight across the middle, passing over yards and covering pawns; the ring
    // path (radius 12.4 > the board's corner reach of ~10.6) can never cross the card.
    const pt = (u: number): THREE.Vector3 => {
      return new THREE.Vector3(Math.cos(u) * 12.4, 7.6 + Math.sin(u * 2) * 0.5, Math.sin(u) * 12.4);
    };
    const u = full ? t * 0.08 : 0.7;
    const p0 = pt(u);
    const p1 = pt(u + 0.03);
    const p2 = pt(u + 0.06);
    this.plane.position.copy(p0);
    this.plane.lookAt(p1);
    const turn = (p2.x - p1.x) * (p1.z - p0.z) - (p2.z - p1.z) * (p1.x - p0.x);
    this.plane.rotateZ(THREE.MathUtils.clamp(turn * 40, -0.7, 0.7));

    for (const b of this.butterflies) {
      const pos = (k: number) => {
        const r = 9.2 + Math.sin(k * 1.7) * 1.5;
        return new THREE.Vector3(Math.cos(k) * r, 1.9 + Math.sin(k * 3.1) * 0.5, Math.sin(k) * r * 0.85);
      };
      const k = (full ? t : 0) * b.speed + b.phase;
      b.g.position.copy(pos(k));
      b.g.lookAt(pos(k + 0.02));
      const flap = full ? Math.sin(t * 11 + b.phase) * 0.75 + 0.15 : 0.4;
      b.l.rotation.z = flap;
      b.r.rotation.z = -flap;
    }
  }

  /** Re-render text-bearing doodles once the handwriting font has loaded. */
  refreshFonts(): void {
    const mat = this.compass.mesh.material as THREE.MeshBasicMaterial;
    const tex = canvasTex(doodleCanvas('compass', 420, 1, 31));
    tex.anisotropy = this.aniso;
    mat.map?.dispose();
    mat.map = tex;
    mat.needsUpdate = true;
  }

}

function xz([x, z]: [number, number]): [number, number, number] {
  return [x, 0, z];
}
