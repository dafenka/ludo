import {
  BOARD_SIZE,
  HOME_COLUMNS,
  START_INDEX,
  STAR_INDICES,
  TRACK,
  TRACK_LENGTH,
  YARD_ORIGIN,
  trackIndexOf,
} from '../game/board';
import { mulberry32 } from '../game/rng';
import { PLAYER_ORDER, type PlayerId } from '../game/types';
import { YARD_SPOT_OFFSETS, cellCenter } from './geometry';
import { grainOut } from './grain';
import { INK, PLAYER_COLOR, PLAYER_DEEP, PLAYER_LIGHT, SHEET_WHITE, mix } from './palette';
import {
  type PencilStroke,
  type Pt,
  crayonFill,
  ellipsePts,
  makeTile,
  pencilStrokes,
  polyLength,
  starPts,
} from './pencil';
import { ctx2d, makeCanvas } from './util';

export interface BoardArt {
  /** Device pixels per board cell. */
  cellDev: number;
  /** Crayon fills for the whole 15×15 board, device pixels. */
  fills: HTMLCanvasElement;
  /** Pencil lines in board units (cell = 1), drawable progressively for the intro. */
  strokes: PencilStroke[];
  /** Deeper home-column tiles used live as a pawn climbs. */
  deepTiles: Record<PlayerId, HTMLCanvasElement>;
}

const BOARD_SEED = 20240611;

/** Direction of travel out of each start square (for the little start arrow). */
function travelDir(index: number): Pt {
  const [c1, r1] = TRACK[index];
  const [c2, r2] = TRACK[(index + 1) % TRACK_LENGTH];
  return [Math.sign(c2 - c1), Math.sign(r2 - r1)];
}

export function buildBoardArt(cellDev: number): BoardArt {
  const size = Math.max(16, Math.round(cellDev * BOARD_SIZE));
  const fills = makeCanvas(size, size);
  const ctx = ctx2d(fills);
  const k = size / BOARD_SIZE;
  ctx.scale(k, k);
  const rng = mulberry32(BOARD_SEED);

  // A slightly whiter card for the board, so it reads as drawn on the sheet.
  ctx.fillStyle = SHEET_WHITE;
  ctx.globalAlpha = 0.58;
  ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);
  ctx.globalAlpha = 1;

  // Tiles: pre-rendered once per color, reused for every square.
  const baseTiles = Object.fromEntries(
    PLAYER_ORDER.map((p, i) => [p, [makeTile(k, PLAYER_COLOR[p], 100 + i), makeTile(k, PLAYER_COLOR[p], 200 + i)]]),
  ) as Record<PlayerId, HTMLCanvasElement[]>;
  const lightTiles = Object.fromEntries(
    PLAYER_ORDER.map((p, i) => [p, [makeTile(k, PLAYER_LIGHT[p], 300 + i), makeTile(k, PLAYER_LIGHT[p], 400 + i)]]),
  ) as Record<PlayerId, HTMLCanvasElement[]>;
  const deepTiles = Object.fromEntries(
    PLAYER_ORDER.map((p, i) => [p, makeTile(k, PLAYER_DEEP[p], 500 + i, 0.95)]),
  ) as Record<PlayerId, HTMLCanvasElement>;

  for (const p of PLAYER_ORDER) {
    const [ox, oy] = YARD_ORIGIN[p];
    // Yard: big crayon scribble.
    crayonFill(ctx, (c) => c.rect(ox, oy, 6, 6), { x: ox, y: oy, w: 6, h: 6 }, PLAYER_COLOR[p], rng, 1, {
      base: 0.42,
      density: 0.15,
      angle: -0.72 + (rng() - 0.5) * 0.3,
    });
    // White inner square with a soft recessed edge.
    ctx.fillStyle = SHEET_WHITE;
    ctx.globalAlpha = 0.96;
    ctx.fillRect(ox + 1, oy + 1, 4, 4);
    ctx.globalAlpha = 1;
    const shade = ctx.createLinearGradient(ox + 1, oy + 1, ox + 1.35, oy + 1.35);
    shade.addColorStop(0, 'rgba(74, 63, 53, 0.08)');
    shade.addColorStop(1, 'rgba(74, 63, 53, 0)');
    ctx.fillStyle = shade;
    ctx.fillRect(ox + 1, oy + 1, 4, 4);
    // Pawn spots.
    for (const [dx, dy] of YARD_SPOT_OFFSETS) {
      const cx = ox + dx;
      const cy = oy + dy;
      crayonFill(
        ctx,
        (c) => c.ellipse(cx, cy, 0.62, 0.62, 0, 0, Math.PI * 2),
        { x: cx - 0.7, y: cy - 0.7, w: 1.4, h: 1.4 },
        PLAYER_LIGHT[p],
        rng,
        1,
        { base: 0.5, density: 0.1 },
      );
    }
  }

  for (const p of PLAYER_ORDER) {
    // Start square in the player's color.
    const [sc, sr] = TRACK[START_INDEX[p]];
    ctx.drawImage(baseTiles[p][0], sc, sr, 1, 1);
    // Home column in a lighter shade.
    HOME_COLUMNS[p].forEach(([c, r], i) => ctx.drawImage(lightTiles[p][i % 2], c, r, 1, 1));
  }

  // Center: four triangles pointing at the middle.
  const tri: Record<PlayerId, Pt[]> = {
    red: [[6, 6], [6, 9], [7.5, 7.5]],
    green: [[6, 6], [9, 6], [7.5, 7.5]],
    blue: [[9, 6], [9, 9], [7.5, 7.5]],
    yellow: [[6, 9], [9, 9], [7.5, 7.5]],
  };
  for (const p of PLAYER_ORDER) {
    const pts = tri[p];
    crayonFill(
      ctx,
      (c) => {
        c.moveTo(pts[0][0], pts[0][1]);
        c.lineTo(pts[1][0], pts[1][1]);
        c.lineTo(pts[2][0], pts[2][1]);
        c.closePath();
      },
      { x: 6, y: 6, w: 3, h: 3 },
      PLAYER_COLOR[p],
      rng,
      1,
      { base: 0.45, density: 0.12 },
    );
  }

  // Safe stars get a pale graphite wash.
  for (const idx of STAR_INDICES) {
    const [cx, cy] = cellCenter(TRACK[idx]);
    const pts = starPts(cx, cy, 0.31, 0.46);
    ctx.save();
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = mix(PLAYER_LIGHT.yellow, SHEET_WHITE, 0.25);
    ctx.globalAlpha = 0.9;
    ctx.fill();
    ctx.restore();
  }

  grainOut(ctx, size, size, 0.18);

  return { cellDev: k, fills, strokes: buildStrokes(), deepTiles };
}

/** All pencil lines of the board, in board units, with intro delays. */
function buildStrokes(): PencilStroke[] {
  const rng = mulberry32(BOARD_SEED + 1);
  const out: PencilStroke[] = [];
  const add = (pts: Pt[], delay: number, o: { width?: number; color?: string; alpha?: number; closed?: boolean } = {}) =>
    out.push(
      ...pencilStrokes(pts, rng, {
        width: o.width ?? 0.045,
        amp: 0.028,
        step: 0.55,
        color: o.color ?? INK,
        alpha: o.alpha ?? 0.92,
        closed: o.closed,
        overshoot: o.closed ? 0 : 0.08,
        delay,
      }),
    );

  // Outer border.
  add([[0, 0], [15, 0]], 0, { width: 0.075 });
  add([[15, 0], [15, 15]], 0.03, { width: 0.075 });
  add([[15, 15], [0, 15]], 0.06, { width: 0.075 });
  add([[0, 15], [0, 0]], 0.09, { width: 0.075 });

  // The cross: four long lines.
  add([[6, 0], [6, 15]], 0.1, { width: 0.055 });
  add([[9, 0], [9, 15]], 0.13, { width: 0.055 });
  add([[0, 6], [15, 6]], 0.16, { width: 0.055 });
  add([[0, 9], [15, 9]], 0.19, { width: 0.055 });

  // Lane lines inside each arm.
  add([[7, 0], [7, 6]], 0.22);
  add([[8, 0], [8, 6]], 0.24);
  add([[7, 9], [7, 15]], 0.26);
  add([[8, 9], [8, 15]], 0.28);
  add([[0, 7], [6, 7]], 0.3);
  add([[0, 8], [6, 8]], 0.32);
  add([[9, 7], [15, 7]], 0.34);
  add([[9, 8], [15, 8]], 0.36);

  // Cross lines (square dividers).
  for (let i = 1; i <= 5; i++) add([[6, i], [9, i]], 0.3 + i * 0.03);
  for (let i = 10; i <= 14; i++) add([[6, i], [9, i]], 0.3 + (i - 9) * 0.03);
  for (let i = 1; i <= 5; i++) add([[i, 6], [i, 9]], 0.33 + i * 0.03);
  for (let i = 10; i <= 14; i++) add([[i, 6], [i, 9]], 0.33 + (i - 9) * 0.03);

  // Center triangles.
  add([[6, 6], [9, 9]], 0.42);
  add([[9, 6], [6, 9]], 0.44);

  // Yards: white inner squares and the four pawn spots.
  PLAYER_ORDER.forEach((p, i) => {
    const [ox, oy] = YARD_ORIGIN[p];
    add(
      [
        [ox + 1, oy + 1],
        [ox + 5, oy + 1],
        [ox + 5, oy + 5],
        [ox + 1, oy + 5],
      ],
      0.42 + i * 0.03,
      { closed: true },
    );
    YARD_SPOT_OFFSETS.forEach(([dx, dy], j) => {
      const pts = ellipsePts(ox + dx, oy + dy, 0.62, 0.62, rng, Math.PI * 2 + 0.5, 26);
      out.push({ pts, width: 0.04, alpha: 0.72, color: INK, len: polyLength(pts), delay: 0.5 + i * 0.02 + j * 0.01 });
    });
  });

  // Stars on the non-start safe squares.
  STAR_INDICES.forEach((idx, i) => {
    const [cx, cy] = cellCenter(TRACK[idx]);
    add(starPts(cx, cy, 0.31, 0.46), 0.56 + i * 0.02, { closed: true, width: 0.035 });
  });

  // Start arrows (direction of travel) and home-entry arrows in the player's color.
  PLAYER_ORDER.forEach((p, i) => {
    const start = START_INDEX[p];
    const [cx, cy] = cellCenter(TRACK[start]);
    const [dx, dy] = travelDir(start);
    arrow(add, cx, cy, dx, dy, 0.22, 0.6 + i * 0.01, INK, 0.55);

    const last = trackIndexOf(p, 50)!;
    const [lx, ly] = cellCenter(TRACK[last]);
    const [hx, hy] = cellCenter(HOME_COLUMNS[p][0]);
    arrow(add, lx, ly, Math.sign(hx - lx), Math.sign(hy - ly), 0.24, 0.62 + i * 0.01, PLAYER_DEEP[p], 0.95);
  });

  return out;
}

function arrow(
  add: (pts: Pt[], delay: number, o?: { width?: number; color?: string; alpha?: number }) => void,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  len: number,
  delay: number,
  color: string,
  alpha: number,
) {
  const tip: Pt = [cx + dx * len, cy + dy * len];
  const tail: Pt = [cx - dx * len, cy - dy * len];
  const px = -dy;
  const py = dx;
  add([tail, tip], delay, { width: 0.05, color, alpha });
  add(
    [
      [tip[0] - dx * 0.16 + px * 0.13, tip[1] - dy * 0.16 + py * 0.13],
      tip,
      [tip[0] - dx * 0.16 - px * 0.13, tip[1] - dy * 0.16 - py * 0.13],
    ],
    delay + 0.01,
    { width: 0.05, color, alpha },
  );
}
