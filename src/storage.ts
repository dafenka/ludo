import { isValidState } from './game/rules';
import { PLAYER_ORDER, type GameSetup, type GameState, type PlayerId } from './game/types';

export interface Settings {
  motion: 'full' | 'reduced';
  speed: 'relaxed' | 'fast';
  sound: boolean;
  /** 3D paper diorama or the flat 2D sheet. */
  view: '3d' | '2d';
  /** Move by itself when only one move is possible ("matic"). */
  autoMove: boolean;
}

export interface SavedGame {
  v: 1;
  setup: GameSetup;
  /** The creature picked as "kamu" on the start screen (null when nobody picked one). */
  you: PlayerId | null;
  state: GameState;
  elapsedMs: number;
  savedAt: number;
}

export interface Stats {
  gamesPlayed: number;
  /** Wins by human players, per creature. */
  wins: Record<PlayerId, number>;
}

const KEYS = {
  settings: 'ludo-kertas:settings',
  save: 'ludo-kertas:save',
  stats: 'ludo-kertas:stats',
} as const;

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or storage full: the game keeps working without saving.
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function defaultSettings(): Settings {
  let reduced = false;
  try {
    reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    reduced = false;
  }
  return { motion: reduced ? 'reduced' : 'full', speed: 'relaxed', sound: true, view: '3d', autoMove: true };
}

export function loadSettings(): Settings {
  const base = defaultSettings();
  const s = read<Partial<Settings>>(KEYS.settings);
  if (!s) return base;
  return {
    motion: s.motion === 'reduced' || s.motion === 'full' ? s.motion : base.motion,
    speed: s.speed === 'fast' || s.speed === 'relaxed' ? s.speed : base.speed,
    sound: typeof s.sound === 'boolean' ? s.sound : base.sound,
    view: s.view === '2d' || s.view === '3d' ? s.view : base.view,
    autoMove: typeof s.autoMove === 'boolean' ? s.autoMove : base.autoMove,
  };
}

export const saveSettings = (s: Settings): void => write(KEYS.settings, s);

export function loadGame(): SavedGame | null {
  const g = read<SavedGame>(KEYS.save);
  if (!g || g.v !== 1 || !g.setup || !Array.isArray(g.setup.seats)) return null;
  if (!isValidState(g.state) || g.state.phase === 'over') return null;
  if (g.you !== null && !PLAYER_ORDER.includes(g.you)) return null;
  return { ...g, elapsedMs: Number(g.elapsedMs) || 0 };
}

export const saveGame = (g: SavedGame): void => write(KEYS.save, g);
export const clearGame = (): void => remove(KEYS.save);

export function loadStats(): Stats {
  const s = read<Partial<Stats>>(KEYS.stats);
  const wins = { red: 0, green: 0, blue: 0, yellow: 0 };
  if (s?.wins) for (const p of PLAYER_ORDER) wins[p] = Number(s.wins[p]) || 0;
  return { gamesPlayed: Number(s?.gamesPlayed) || 0, wins };
}

export const saveStats = (s: Stats): void => write(KEYS.stats, s);
