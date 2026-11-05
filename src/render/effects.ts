import { mulberry32 } from '../game/rng';
import { ACCENT, INK, PLAYER_COLOR } from './palette';
import type { Pt } from './pencil';
import { TAU, easeOutBack, font } from './util';

type Kind = 'star' | 'sparkle' | 'confetti' | 'dot' | 'ring' | 'note' | 'puff' | 'print' | 'bit' | 'shock' | 'stamp' | 'smoke';

export interface Particle {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  age: number;
  life: number;
  delay: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
  text?: string;
  shape?: Pt[];
  /** Species for footprints. */
  tag?: string;
  /** Extra height (fireworks in the sky). */
  alt?: number;
}

/** A dotted pencil path that appears as something travels along it, then fades. */
export interface DottedPath {
  pts: Pt[];
  /** 0..1 how much of the path has been drawn. */
  reveal: number;
  /** ms since fading started, or -1 while still visible. */
  fade: number;
  color: string;
  /** Optional heights above the board (3D view). */
  h?: number[];
}

export interface BoardFrame {
  x: number;
  y: number;
  cell: number;
}

/**
 * All effects live in board units (cell = 1) so they scale with the board;
 * they are drawn in CSS pixels using the current board frame.
 */
export class Effects {
  parts: Particle[] = [];
  paths: DottedPath[] = [];
  private rng = mulberry32(99);
  /** 1 = full motion, lower = fewer particles. */
  density = 1;

  clear(): void {
    this.parts = [];
    this.paths = [];
  }

  get active(): boolean {
    return this.parts.length > 0 || this.paths.length > 0;
  }

  private add(p: Partial<Particle> & Pick<Particle, 'kind' | 'x' | 'y' | 'life'>): void {
    this.parts.push({
      vx: 0,
      vy: 0,
      rot: 0,
      vr: 0,
      age: 0,
      delay: 0,
      size: 0.2,
      color: INK,
      gravity: 0,
      drag: 0,
      ...p,
    });
  }

  private n(count: number): number {
    return Math.max(1, Math.round(count * this.density));
  }

  /** Capture pop: pencil stars flying outwards plus a quick ring. */
  burst(x: number, y: number, colors: string[]): void {
    const count = this.n(10);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + this.rng() * 0.4;
      const sp = 3 + this.rng() * 3.5;
      this.add({
        kind: 'star',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 1,
        rot: this.rng() * TAU,
        vr: (this.rng() - 0.5) * 10,
        life: 650 + this.rng() * 350,
        size: 0.13 + this.rng() * 0.13,
        color: colors[i % colors.length],
        gravity: 4,
        drag: 2.2,
      });
    }
    this.ring(x, y, ACCENT);
  }

  ring(x: number, y: number, color: string): void {
    this.add({ kind: 'ring', x, y, life: 420, size: 0.9, color });
  }

  /** Sparkle scribbles around the die after a 6 (or a finished pawn). */
  sparkle(x: number, y: number, radius = 0.95): void {
    const count = this.n(7);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + this.rng() * 0.5;
      const r = radius * (0.75 + this.rng() * 0.45);
      this.add({
        kind: 'sparkle',
        x: x + Math.cos(a) * r,
        y: y + Math.sin(a) * r,
        vx: Math.cos(a) * 0.4,
        vy: Math.sin(a) * 0.4 - 0.3,
        rot: this.rng() * 0.6,
        life: 700 + this.rng() * 300,
        delay: i * 35,
        size: 0.14 + this.rng() * 0.12,
        color: i % 3 === 0 ? ACCENT : i % 3 === 1 ? PLAYER_COLOR.yellow : INK,
      });
    }
  }

  /** Confetti made of little pencil scribbles, falling across the board area. */
  confetti(x0: number, x1: number, y0: number, count: number): void {
    const colors = [PLAYER_COLOR.red, PLAYER_COLOR.green, PLAYER_COLOR.yellow, PLAYER_COLOR.blue, ACCENT];
    for (let i = 0; i < this.n(count); i++) {
      const shape: Pt[] = [];
      const pts = 3 + Math.floor(this.rng() * 3);
      for (let k = 0; k < pts; k++) shape.push([(k / (pts - 1) - 0.5) * 1.2, (k % 2 ? 0.35 : -0.35) * (0.6 + this.rng() * 0.6)]);
      this.add({
        kind: 'confetti',
        x: x0 + this.rng() * (x1 - x0),
        y: y0 - this.rng() * 6,
        vx: (this.rng() - 0.5) * 1.5,
        vy: 1.8 + this.rng() * 2.2,
        rot: this.rng() * TAU,
        vr: (this.rng() - 0.5) * 6,
        life: 3600 + this.rng() * 1600,
        delay: this.rng() * 1400,
        size: 0.2 + this.rng() * 0.16,
        color: colors[i % colors.length],
        gravity: 0.6,
        drag: 0.4,
        shape,
      });
    }
  }

  /** One pencil dot of a movement trail. */
  dot(x: number, y: number): void {
    this.add({ kind: 'dot', x, y, life: 1300, size: 0.05 + this.rng() * 0.02, rot: this.rng() * TAU });
  }

  /** A creature's footprint, pointing along `angle` (board radians). */
  footprint(x: number, y: number, angle: number, species: string): void {
    this.add({ kind: 'print', x, y, rot: angle, life: 2600, size: 0.16, tag: species });
  }

  /** Torn paper scraps bursting from a point (they arc up and settle). */
  bits(x: number, y: number, colors: string[], count = 12, alt = 0): void {
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + this.rng() * 0.6;
      const sp = 1.4 + this.rng() * 2.2;
      this.add({
        kind: 'bit',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        rot: this.rng() * TAU,
        vr: (this.rng() - 0.5) * 14,
        life: 800 + this.rng() * 500,
        size: 0.07 + this.rng() * 0.07,
        color: colors[i % colors.length],
        drag: 3.2,
        alt,
      });
    }
  }

  /** A shockwave ring. */
  shock(x: number, y: number, color: string, size = 1.4): void {
    this.add({ kind: 'shock', x, y, life: 560, size, color });
  }

  /** A big handwritten word that pops in, like a comic stamp. */
  stamp(x: number, y: number, text: string, color = ACCENT): void {
    this.add({ kind: 'stamp', x, y, life: 1150, size: 0.72, color, text, rot: (this.rng() - 0.5) * 0.3 });
  }

  smoke(x: number, y: number, count = 5): void {
    for (let i = 0; i < this.n(count); i++) {
      this.add({ kind: 'smoke', x: x + (this.rng() - 0.5) * 0.6, y: y + (this.rng() - 0.5) * 0.3, life: 900 + this.rng() * 400, size: 0.22 + this.rng() * 0.12, color: '#9A8F80', delay: i * 70 });
    }
  }

  /** Paper firework: a ring of stars, optionally up in the sky (`alt`). */
  firework(x: number, y: number, alt: number, colors: string[], delay = 0): void {
    const n = this.n(16);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + this.rng() * 0.2;
      const sp = 2.4 + this.rng() * 1.3;
      this.add({
        kind: 'star',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        rot: this.rng() * TAU,
        vr: (this.rng() - 0.5) * 8,
        life: 950 + this.rng() * 300,
        size: 0.11 + this.rng() * 0.08,
        color: colors[i % colors.length],
        drag: 2.6,
        delay,
        alt,
      });
    }
  }

  /** Little paper dust puffs when a pawn lands (2D view; 3D draws its own). */
  puff(x: number, y: number): void {
    for (let i = 0; i < 3; i++) {
      this.add({ kind: 'puff', x: x + (i - 1) * 0.12, y, vx: (i - 1) * 0.9, vy: -0.3 - this.rng() * 0.25, life: 380, size: 0.11, color: '#FFFEF8', drag: 3 });
    }
  }

  note(x: number, y: number, text: string, color = ACCENT): void {
    this.add({ kind: 'note', x, y, vy: -0.9, life: 1100, size: 0.5, color, text, rot: (this.rng() - 0.5) * 0.25 });
  }

  addPath(pts: Pt[], color = INK, h?: number[]): DottedPath {
    const p: DottedPath = { pts, reveal: 0, fade: -1, color, h };
    this.paths.push(p);
    return p;
  }

  update(dtMs: number): void {
    const dt = dtMs / 1000;
    for (const p of this.parts) {
      if (p.delay > 0) {
        p.delay -= dtMs;
        continue;
      }
      p.age += dtMs;
      p.vy += p.gravity * dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy *= k;
      if (p.kind === 'confetti') p.x += Math.sin((p.age / 1000) * 3 + p.rot) * 0.6 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    this.parts = this.parts.filter((p) => p.age < p.life);
    for (const path of this.paths) if (path.fade >= 0) path.fade += dtMs;
    this.paths = this.paths.filter((p) => p.fade < 900);
  }

  /** Under pawns: dotted paths and trail dots. */
  drawUnder(ctx: CanvasRenderingContext2D, f: BoardFrame): void {
    ctx.save();
    for (const path of this.paths) {
      const alpha = path.fade < 0 ? 0.75 : 0.75 * (1 - path.fade / 900);
      const n = path.pts.length;
      const upto = Math.floor(path.reveal * (n - 1));
      ctx.fillStyle = path.color;
      for (let i = 0; i <= upto; i += 1) {
        const [x, y] = path.pts[i];
        ctx.globalAlpha = alpha * (0.55 + 0.45 * (i / Math.max(1, upto)));
        ctx.beginPath();
        ctx.arc(f.x + x * f.cell, f.y + y * f.cell, Math.max(1.1, f.cell * 0.055), 0, TAU);
        ctx.fill();
      }
    }
    for (const p of this.parts) {
      if (p.kind === 'print' && p.delay <= 0) {
        const life = p.age / p.life;
        ctx.save();
        ctx.globalAlpha = 0.5 * (1 - life * life);
        ctx.translate(f.x + p.x * f.cell, f.y + p.y * f.cell);
        ctx.rotate(p.rot);
        drawFootprint(ctx, p.tag ?? 'fox', p.size * f.cell * 2.2, INK);
        ctx.restore();
        continue;
      }
      if (p.kind !== 'dot' || p.delay > 0) continue;
      const life = p.age / p.life;
      ctx.globalAlpha = 0.7 * (1 - life * life);
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(f.x + p.x * f.cell, f.y + p.y * f.cell, p.size * f.cell, p.size * f.cell * 0.8, p.rot, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Over pawns: stars, sparkles, rings, confetti and notes. */
  drawOver(ctx: CanvasRenderingContext2D, f: BoardFrame): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const p of this.parts) {
      if (p.kind === 'dot' || p.kind === 'print' || p.delay > 0) continue;
      const life = p.age / p.life;
      const sx = f.x + p.x * f.cell;
      // Vertical motion that 3D shows as height is faked on the flat sheet.
      const fall =
        p.kind === 'bit'
          ? (life * life * 1.4 - Math.sin(life * Math.PI) * 0.7) * f.cell
          : p.kind === 'smoke'
            ? -life * 0.9 * f.cell
            : p.kind === 'stamp'
              ? (-1.25 - life * 0.35) * f.cell
              : 0;
      const sy = f.y + (p.y - (p.alt ?? 0) * 0.6) * f.cell + fall;
      const s = p.size * f.cell;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(p.rot);
      switch (p.kind) {
        case 'star': {
          ctx.globalAlpha = 1 - life * life;
          starPath(ctx, s * (1 - life * 0.4));
          ctx.fillStyle = p.color;
          ctx.fill();
          ctx.strokeStyle = INK;
          ctx.lineWidth = Math.max(1, s * 0.16);
          ctx.stroke();
          break;
        }
        case 'sparkle': {
          const pulse = Math.sin(life * Math.PI);
          ctx.globalAlpha = pulse;
          ctx.scale(0.6 + pulse * 0.6, 0.6 + pulse * 0.6);
          twinklePath(ctx, s);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.2, s * 0.22);
          ctx.stroke();
          break;
        }
        case 'ring': {
          ctx.globalAlpha = 0.8 * (1 - life);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.5, f.cell * 0.06 * (1 - life));
          ctx.beginPath();
          ctx.arc(0, 0, s * (0.3 + life * 0.9), 0, TAU);
          ctx.stroke();
          break;
        }
        case 'confetti': {
          ctx.globalAlpha = life > 0.8 ? (1 - life) / 0.2 : 1;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.4, s * 0.32);
          ctx.beginPath();
          p.shape!.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)));
          ctx.stroke();
          break;
        }
        case 'puff': {
          ctx.globalAlpha = 0.9 * (1 - life);
          ctx.fillStyle = p.color;
          ctx.strokeStyle = INK;
          ctx.lineWidth = Math.max(1, s * 0.14);
          ctx.beginPath();
          ctx.arc(0, 0, s * (0.6 + life * 0.9), 0, TAU);
          ctx.fill();
          ctx.globalAlpha *= 0.45;
          ctx.stroke();
          break;
        }
        case 'bit': {
          ctx.globalAlpha = life > 0.8 ? (1 - life) / 0.2 : 1;
          ctx.fillStyle = p.color;
          ctx.fillRect(-s, -s * 0.7, s * 2, s * 1.4);
          ctx.globalAlpha *= 0.5;
          ctx.strokeStyle = INK;
          ctx.lineWidth = Math.max(0.8, s * 0.2);
          ctx.strokeRect(-s, -s * 0.7, s * 2, s * 1.4);
          break;
        }
        case 'shock': {
          ctx.globalAlpha = 0.85 * Math.pow(1 - life, 1.2);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.5, f.cell * 0.13 * (1 - life));
          ctx.beginPath();
          ctx.arc(0, 0, s * (0.25 + life * 0.9), 0, TAU);
          ctx.stroke();
          break;
        }
        case 'stamp': {
          const k = life < 0.16 ? easeOutBack(life / 0.16) : 1;
          ctx.globalAlpha = life > 0.75 ? (1 - life) / 0.25 : 1;
          ctx.scale(k, k);
          ctx.font = font(Math.max(18, s * 1.3));
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = '#FFFEF8';
          ctx.lineWidth = Math.max(4, s * 0.32);
          ctx.strokeText(p.text ?? '', 0, 0);
          ctx.fillStyle = p.color;
          ctx.fillText(p.text ?? '', 0, 0);
          break;
        }
        case 'smoke': {
          ctx.globalAlpha = 0.45 * (1 - life);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(0, 0, s * (0.5 + life * 0.9), 0, TAU);
          ctx.fill();
          break;
        }
        case 'note': {
          ctx.globalAlpha = life < 0.15 ? life / 0.15 : 1 - Math.max(0, (life - 0.6) / 0.4);
          ctx.font = font(Math.max(13, s * 1.1));
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = p.color;
          ctx.fillText(p.text ?? '', 0, 0);
          break;
        }
      }
      ctx.restore();
    }
    ctx.restore();
  }
}

function starPath(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
}

function twinklePath(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(r * 0.12, -r * 0.12, r, 0);
  ctx.quadraticCurveTo(r * 0.12, r * 0.12, 0, r);
  ctx.quadraticCurveTo(-r * 0.12, r * 0.12, -r, 0);
  ctx.quadraticCurveTo(-r * 0.12, -r * 0.12, 0, -r);
  ctx.closePath();
}

/** Tracks left by each creature, drawn pointing along +x and centred on (0,0). */
export function drawFootprint(ctx: CanvasRenderingContext2D, species: string, size: number, color: string): void {
  const s = size / 2;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  const dot = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x * s, y * s, r * s, 0, TAU);
    ctx.fill();
  };
  if (species === 'fox') {
    ctx.beginPath();
    ctx.ellipse(-0.12 * s, 0, 0.3 * s, 0.34 * s, 0, 0, TAU);
    ctx.fill();
    dot(0.3, -0.36, 0.12);
    dot(0.44, -0.12, 0.12);
    dot(0.44, 0.12, 0.12);
    dot(0.3, 0.36, 0.12);
  } else if (species === 'frog') {
    ctx.lineWidth = 0.1 * s;
    dot(-0.2, 0, 0.16);
    for (const a of [-0.75, -0.25, 0.25, 0.75]) {
      const x = Math.cos(a) * 0.62 - 0.2;
      const y = Math.sin(a) * 0.62;
      ctx.beginPath();
      ctx.moveTo(-0.2 * s, 0);
      ctx.lineTo(x * s, y * s);
      ctx.stroke();
      dot(x, y, 0.09);
    }
  } else if (species === 'chick') {
    ctx.lineWidth = 0.11 * s;
    ctx.beginPath();
    ctx.moveTo(-0.45 * s, 0);
    ctx.lineTo(0.5 * s, 0);
    ctx.moveTo(-0.1 * s, 0);
    ctx.lineTo(0.38 * s, -0.36 * s);
    ctx.moveTo(-0.1 * s, 0);
    ctx.lineTo(0.38 * s, 0.36 * s);
    ctx.stroke();
  } else {
    ctx.lineWidth = 0.07 * s;
    for (const [x, y] of [
      [0.1, -0.32],
      [0.28, 0],
      [0.1, 0.32],
    ] as const) {
      ctx.beginPath();
      ctx.arc(x * s, y * s, 0.13 * s, 0, TAU);
      ctx.stroke();
      dot(x, y, 0.045);
    }
  }
  ctx.restore();
}
