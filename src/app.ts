import { Sound } from './audio';
import { browserRng } from './game/rng';
import { createGame } from './game/rules';
import type { GameSetup, GameState, PlayerId } from './game/types';
import { Animator, type LineKey } from './render/animator';
import { Clock } from './render/clock';
import { CREATURE_NAME } from './render/creatures';
import type { Insets } from './render/layout';
import { Renderer } from './render/renderer';
import { Renderer3D } from './render3d/renderer3d';
import { GameSession } from './session';
import {
  type SavedGame,
  type Settings,
  type Stats,
  clearGame,
  loadGame,
  loadSettings,
  loadStats,
  saveGame,
  saveSettings,
  saveStats,
} from './storage';
import { Bubble } from './ui/bubble';
import { h } from './ui/dom';
import { Hud } from './ui/hud';
import { HelpModal, PauseModal, SettingsModal, WinModal } from './ui/modals';
import { StartScreen } from './ui/startScreen';
import { LINES, LINE_PRIORITY, SIX_ALL_OUT, T, botWinLine } from './ui/strings';

export class App {
  private stage: HTMLDivElement;
  private clock = new Clock();
  private sound = new Sound();
  private renderer: Renderer;
  private animator: Animator;
  private hud: Hud;
  private bubble = new Bubble();
  private start: StartScreen;
  private settingsModal: SettingsModal;
  private pauseModal: PauseModal;
  private helpModal: HelpModal;
  private winModal: WinModal;
  private settings: Settings;
  private stats: Stats;
  private session: GameSession | null = null;
  private screen: 'menu' | 'game' = 'menu';
  private paused = false;
  private busy = false;
  private last = 0;
  /** Low-passed frame time, so motion glides evenly even when frames jitter. */
  private dtAvg = 16.7;
  private resizePending = true;
  private safeProbe: HTMLDivElement;
  private webglFailed = false;

  constructor(private root: HTMLElement) {
    this.settings = loadSettings();
    this.stats = loadStats();
    this.sound.enabled = this.settings.sound;
    this.sound.haptics = this.hapticsWanted();
    this.stage = h('div', { class: 'stage' });
    this.safeProbe = h('div', { class: 'safe-probe', 'aria-hidden': 'true' });

    this.hud = new Hud({
      onRoll: () => {
        if (this.paused || this.busy) return;
        if (this.renderer.introActive) {
          this.renderer.skipIntro();
          return;
        }
        if (!this.session?.acceptsRoll) return;
        this.sound.tap();
        this.session.roll();
      },
      onPause: () => {
        this.sound.tap();
        this.pause();
      },
      onSound: () => {
        this.sound.unlock();
        this.applySettings({ ...this.settings, sound: !this.settings.sound });
        this.sound.tap();
      },
      onSettings: () => {
        this.sound.tap();
        this.openSettings();
      },
    });
    this.hud.setSound(this.settings.sound);

    this.start = new StartScreen({
      onStart: (setup, you) => void this.startGame(setup, you),
      onResume: () => {
        const saved = loadGame();
        if (saved) void this.startGame(saved.setup, saved.you, saved);
        else this.start.show(false, this.stats);
      },
      onHelp: () => {
        this.sound.tap();
        this.helpModal.show();
      },
      onTap: () => {
        this.sound.unlock();
        this.sound.tap();
      },
    });

    this.renderer = this.makeRenderer(this.settings.view);
    if (this.webglFailed && this.settings.view === '3d') this.settings = { ...this.settings, view: '2d' };
    this.animator = this.makeAnimator();

    this.settingsModal = new SettingsModal(this.settings, {
      onChange: (s) => this.applySettings(s),
      onRestart: () => void this.restart(),
      onExit: () => void this.exitToMenu(),
      onClose: () => this.closeSettings(),
      onTap: () => this.sound.tap(),
      can3d: () => this.renderer.is3D || (!this.webglFailed && webglWorks()),
    });
    this.pauseModal = new PauseModal({
      onResume: () => this.resume(),
      onRestart: () => void this.restart(),
      onExit: () => void this.exitToMenu(),
      onHelp: () => {
        this.pauseModal.hide();
        this.helpModal.show();
      },
    });
    this.helpModal = new HelpModal(() => this.closeHelp());
    this.winModal = new WinModal(
      () => void this.restart(),
      () => void this.exitToMenu(),
    );

    this.renderer.mount(this.stage);
    root.append(
      this.stage,
      this.safeProbe,
      this.hud.panel,
      this.hud.toolbar,
      this.hud.toastEl,
      this.bubble.el,
      this.start.el,
      this.settingsModal.el,
      this.pauseModal.el,
      this.helpModal.el,
      this.winModal.el,
    );

    this.bindInput();
    window.addEventListener('resize', () => (this.resizePending = true));
    window.visualViewport?.addEventListener('resize', () => (this.resizePending = true));
    // The board has lettering of its own, so it is drawn again once the hand-lettered font is there.
    const fonts = document.fonts;
    if (fonts) {
      void Promise.allSettled(['400 20px Gaegu', '700 20px Gaegu'].map((f) => fonts.load(f))).then(() => {
        this.renderer.invalidate();
        this.resizePending = true;
      });
    }

    this.showMenu();
    // Coming back from a 2D/3D switch: continue the saved game right away.
    if (takeResumeFlag()) {
      const saved = loadGame();
      if (saved) void this.startGame(saved.setup, saved.you, saved);
    }
    requestAnimationFrame((t) => {
      this.last = t;
      requestAnimationFrame(this.tick);
    });
  }

  /* ------------------------------------------------------------ views */

  /** 3D paper diorama when WebGL is available, otherwise the flat 2D sheet. */
  private makeRenderer(kind: '3d' | '2d'): Renderer {
    let r: Renderer | null = null;
    if (kind === '3d' && !this.webglFailed) {
      try {
        r = new Renderer3D(h('canvas', { class: 'board-canvas', role: 'img', 'aria-label': 'Papan ludo kertas 3D' }), this.clock);
      } catch (err) {
        console.warn('WebGL tidak tersedia, pakai tampilan 2D.', err);
        this.webglFailed = true;
      }
    }
    if (!r) r = new Renderer(h('canvas', { class: 'board-canvas', role: 'img', 'aria-label': 'Papan ludo kertas' }), this.clock);
    r.full = this.settings.motion === 'full';
    document.body.classList.toggle('calm', !r.full);
    r.onLayout = (l) => {
      this.hud.applyLayout(l);
      this.bubble.applyLayout(l);
    };
    document.body.classList.toggle('three', r.is3D);
    return r;
  }

  private makeAnimator(): Animator {
    return new Animator(this.renderer, this.clock, this.sound, {
      say: (key, player) => this.say(key, player),
      isHuman: (p) => this.session?.isHuman(p) ?? false,
      speed: () => this.speed(),
      onTurn: (p) => {
        this.hud.setTurn(p);
        if (this.session) this.hud.setHint(this.session.turnHint(p));
      },
      onDice: (p, value) => this.hud.announce(T.heardDice(CREATURE_NAME[p], value)),
      onBoardChanged: () => this.session && this.hud.updateFinished(this.session.state),
    });
  }

  /* ------------------------------------------------------------ loop */

  private tick = (t: number): void => {
    const raw = Math.min(50, Math.max(0, t - this.last));
    this.last = t;
    this.dtAvg += (raw - this.dtAvg) * 0.2;
    const dt = this.dtAvg;
    let resized = false;
    if (this.resizePending) {
      this.resizePending = false;
      this.doResize();
      resized = true;
    }
    if (!this.paused) {
      const sdt = dt * this.renderer.timeScale();
      this.clock.advance(sdt);
      this.renderer.update(sdt);
      this.session?.update(sdt);
      this.bubble.update(this.clock.now);
      this.renderer.draw(sdt);
    } else if (resized) {
      this.renderer.draw(0);
    }
    requestAnimationFrame(this.tick);
  };

  private readSafe(): Insets {
    const cs = getComputedStyle(this.safeProbe);
    return {
      top: parseFloat(cs.paddingTop) || 0,
      right: parseFloat(cs.paddingRight) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0,
      left: parseFloat(cs.paddingLeft) || 0,
    };
  }

  private doResize(): void {
    const w = this.root.clientWidth || window.innerWidth;
    const hgt = this.root.clientHeight || window.innerHeight;
    this.renderer.setSafeInsets(this.readSafe());
    this.renderer.resize(w, hgt);
    if (this.screen === 'menu') this.renderer.setMenuCard(this.start.cardRect());
  }

  private hapticsWanted(): boolean {
    try {
      return this.settings.motion === 'full' && matchMedia('(pointer: coarse)').matches;
    } catch {
      return false;
    }
  }

  /** A quick pencil ripple where the finger touched, so every tap feels answered. */
  private ripple(x: number, y: number): void {
    if (!this.renderer.full) return;
    const r = h('span', { class: 'tap-ripple', 'aria-hidden': 'true' });
    r.style.left = `${x}px`;
    r.style.top = `${y}px`;
    r.addEventListener('animationend', () => r.remove());
    this.stage.append(r);
  }

  private speed(): number {
    return this.settings.speed === 'fast' ? 0.55 : 1;
  }

  /* ----------------------------------------------------------- input */

  private bindInput(): void {
    const unlock = () => this.sound.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });

    const local = (e: PointerEvent): [number, number] => {
      const r = this.stage.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };

    this.stage.addEventListener('pointerdown', (e) => {
      if (this.screen !== 'game' || this.paused || this.busy) return;
      if (this.renderer.introActive) {
        this.renderer.skipIntro();
        return;
      }
      const s = this.session;
      if (!s) return;
      const [x, y] = local(e);
      this.ripple(x, y);
      if (s.choosing) {
        const id = this.renderer.hitPawn(x, y, s.legalIds);
        if (id && s.choose(id)) {
          this.sound.tap();
          this.sound.haptic(8);
        }
      } else if (s.acceptsRoll && this.renderer.hitDie(x, y)) {
        s.roll();
      }
    });

    this.stage.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const [x, y] = local(e);
      this.renderer.pointerAt((x / Math.max(1, this.stage.clientWidth)) * 2 - 1, (y / Math.max(1, this.stage.clientHeight)) * 2 - 1);
      if (this.screen !== 'game') return;
      const s = this.session;
      let pointer = false;
      if (s?.choosing) {
        const id = this.renderer.hitPawn(x, y, s.legalIds);
        this.renderer.hover = id;
        pointer = id !== null;
      } else {
        this.renderer.hover = null;
        pointer = !!s?.acceptsRoll && this.renderer.hitDie(x, y);
      }
      if (this.renderer.introActive) pointer = true;
      this.stage.style.cursor = pointer ? 'pointer' : '';
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.settingsModal.open) this.closeSettings();
        else if (this.helpModal.open) this.closeHelp();
        else if (this.pauseModal.open) this.resume();
        else if (this.screen === 'game' && !this.winModal.open) this.pause();
        return;
      }
      if (this.screen !== 'game' || this.paused || this.busy || this.winModal.open) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return; // the browser's own shortcuts, such as Ctrl+1 for the first tab
      const s = this.session;
      if (!s) return;
      const onButton = document.activeElement instanceof HTMLButtonElement;
      if ((e.key === ' ' || e.key === 'Enter') && !onButton) {
        if (this.renderer.introActive) {
          e.preventDefault();
          this.renderer.skipIntro();
        } else if (s.acceptsRoll) {
          e.preventDefault();
          s.roll();
        }
      } else if (/^[1-4]$/.test(e.key) && s.choosing) {
        if (s.chooseIndex(Number(e.key) - 1)) this.sound.tap();
      }
    });
  }

  /* ------------------------------------------------------- commentary */

  private say(key: LineKey, player?: PlayerId): void {
    if (this.screen !== 'game') return;
    if (key === 'homeColumn' && (!player || !this.session?.isHuman(player))) return;
    const allOut = key === 'six' && !!player && !this.session?.hasPawnInYard(player);
    const text = key === 'botWin' ? botWinLine(player ? CREATURE_NAME[player] : 'Bot') : allOut ? SIX_ALL_OUT : LINES[key];
    if (this.bubble.say(text, LINE_PRIORITY[key], this.clock.now)) this.renderer.mascotSay(2200);
  }

  /* --------------------------------------------------------- screens */

  private showMenu(): void {
    this.screen = 'menu';
    this.renderer.setMode('menu');
    this.hud.show(false);
    this.bubble.hide();
    this.start.show(loadGame() !== null, this.stats);
    this.resizePending = true;
  }

  private async startGame(setup: GameSetup, you: PlayerId | null, saved?: SavedGame): Promise<void> {
    if (this.busy) return;
    this.sound.unlock();
    this.start.hide();
    this.winModal.hide();
    this.screen = 'game';
    this.paused = false;
    this.renderer.setMode('game');
    this.renderer.mascotMood('idle', 0);
    this.session?.stop();
    const state = saved ? saved.state : createGame(setup);
    await this.runSession(setup, you, state, saved?.elapsedMs ?? 0, !!saved);
  }

  private async runSession(setup: GameSetup, you: PlayerId | null, state: GameState, elapsedMs: number, resumed: boolean): Promise<void> {
    this.hud.show(true);
    this.hud.focusRoll(); // the button that started the game is gone now
    const session = new GameSession(
      {
        renderer: this.renderer,
        animator: this.animator,
        clock: this.clock,
        hud: this.hud,
        rng: browserRng,
        speed: () => this.speed(),
        autoMove: () => this.settings.autoMove,
        say: (k, p) => this.say(k, p),
        save: (s) => this.persist(s),
        gameOver: (s) => this.gameOver(s),
      },
      setup,
      you,
      state,
      elapsedMs,
    );
    this.session = session;
    if (!resumed) this.persist(session);
    await session.begin(resumed);
  }

  private persist(s: GameSession): void {
    if (s.state.phase === 'over') {
      clearGame();
      return;
    }
    saveGame({ v: 1, setup: s.setup, you: s.you, state: s.state, elapsedMs: Math.round(s.elapsedMs), savedAt: Date.now() });
  }

  private gameOver(s: GameSession): void {
    clearGame();
    const winner = s.state.winner;
    if (!winner) return;
    const human = s.isHuman(winner);
    this.stats.gamesPlayed += 1;
    if (human) this.stats.wins[winner] += 1;
    saveStats(this.stats);
    this.winModal.showWin({
      winner,
      human,
      rolls: s.state.stats.rolls[winner],
      captures: s.state.stats.captures[winner],
      durationMs: s.elapsedMs,
    });
  }

  /** Eraser wipe, then a fresh game with the same seats. */
  private async restart(): Promise<void> {
    const s = this.session;
    if (!s || this.busy) return;
    this.busy = true;
    await this.wipe();
    this.busy = false;
    await this.startGame(s.setup, s.you);
  }

  private async exitToMenu(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    await this.wipe();
    this.busy = false;
    this.session = null;
    this.showMenu();
    this.start.focus();
  }

  private async wipe(): Promise<void> {
    this.settingsModal.hide();
    this.pauseModal.hide();
    this.winModal.hide();
    this.paused = false;
    this.session?.stop();
    this.clock.reset();
    this.bubble.hide();
    this.hud.setRollEnabled(false);
    this.hud.show(false);
    this.renderer.setCelebrating(null);
    const dur = this.renderer.full ? 1.05 : 0.6;
    this.sound.erase(dur * this.speed());
    await this.renderer.playWipe(this.speed());
    this.renderer.hideBanner();
    this.renderer.effects.clear();
  }

  /* ---------------------------------------------------- pause/settings */

  private pause(): void {
    if (this.screen !== 'game' || this.paused || this.busy) return;
    this.paused = true;
    this.pauseModal.show();
  }

  private resume(): void {
    this.pauseModal.hide();
    this.paused = false;
  }

  /** The rules open from the menu or from the pause sheet, and lead back to where they came from. */
  private closeHelp(): void {
    this.helpModal.hide();
    if (this.screen === 'game') this.pauseModal.show();
  }

  private openSettings(): void {
    if (this.busy || this.paused) return;
    this.settingsModal.set(this.settings);
    this.paused = true;
    this.settingsModal.show();
  }

  private closeSettings(): void {
    this.settingsModal.hide();
    this.paused = false;
  }

  private applySettings(next: Settings): void {
    let s = next;
    if (s.view === '3d' && this.webglFailed) s = { ...s, view: '2d' };
    const viewChanged = s.view !== (this.renderer.is3D ? '3d' : '2d');
    this.settings = s;
    saveSettings(s);
    if (viewChanged) {
      // One kind of view per page: save, reload, and pick the game up where it was.
      if (this.screen === 'game' && this.session && this.session.state.phase !== 'over') {
        this.persist(this.session);
        setResumeFlag();
      }
      window.location.reload();
      return;
    }
    this.sound.enabled = s.sound;
    this.sound.haptics = this.hapticsWanted();
    this.renderer.full = s.motion === 'full';
    document.body.classList.toggle('calm', !this.renderer.full);
    this.hud.setSound(s.sound);
    this.settingsModal.set(s);
  }
}

/** Whether this device can draw the 3D view at all, tried once on a throwaway canvas. */
let webglAnswer: boolean | null = null;
function webglWorks(): boolean {
  if (webglAnswer === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      webglAnswer = gl !== null;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      webglAnswer = false;
    }
  }
  return webglAnswer;
}

const RESUME_KEY = 'ludo-kertas:resume';

function setResumeFlag(): void {
  try {
    window.sessionStorage.setItem(RESUME_KEY, '1');
  } catch {
    // ignore: the player can still press LANJUTKAN
  }
}

function takeResumeFlag(): boolean {
  try {
    const on = window.sessionStorage.getItem(RESUME_KEY) === '1';
    window.sessionStorage.removeItem(RESUME_KEY);
    return on;
  } catch {
    return false;
  }
}
