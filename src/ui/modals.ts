import type { PlayerId } from '../game/types';
import { CREATURE_NAME } from '../render/creatures';
import type { Settings } from '../storage';
import { h, pencilLoop, radioKeys, setRadio, syncRadios } from './dom';
import { creatureImage } from './icons';
import { T } from './strings';

/** Shared modal shell: backdrop + dialog, Escape to close. Everything behind it is inert while it is open. */
abstract class Modal {
  readonly el: HTMLDivElement;
  protected dialog: HTMLDivElement;
  private lastFocus: Element | null = null;

  constructor(cls: string, label: string) {
    this.dialog = h('div', { class: `dialog ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': label });
    this.el = h('div', { class: `modal ${cls}-modal`, hidden: true }, this.dialog);
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  show(): void {
    if (this.open) return;
    this.lastFocus = document.activeElement;
    this.el.hidden = false;
    this.setBehind(true);
    this.firstFocus()?.focus({ preventScroll: true });
  }

  protected firstFocus(): HTMLElement | null {
    return this.dialog.querySelector<HTMLElement>('button:not([disabled]):not([tabindex="-1"])');
  }

  hide(): void {
    if (!this.open) return;
    this.el.hidden = true;
    this.setBehind(false);
    if (this.lastFocus instanceof HTMLElement) this.lastFocus.focus({ preventScroll: true });
  }

  /** The speech bubble stays readable: it is where the win is announced. */
  private setBehind(inert: boolean): void {
    for (const n of this.el.parentElement?.children ?? []) {
      if (n instanceof HTMLElement && n !== this.el && !n.classList.contains('bubble')) n.inert = inert;
    }
  }
}

export interface SettingsHandlers {
  onChange(s: Settings): void;
  onRestart(): void;
  onExit(): void;
  onClose(): void;
  onTap(): void;
  /** False when this device cannot draw the 3D view. */
  can3d(): boolean;
}

type Choice<K extends keyof Settings> = { key: K; label: string; options: { value: Settings[K]; label: string }[] };

export class SettingsModal extends Modal {
  private settings: Settings;
  private buttons: { key: keyof Settings; value: Settings[keyof Settings]; el: HTMLButtonElement }[] = [];
  private groups: HTMLElement[] = [];
  private restartBtn: HTMLButtonElement;
  private noteEl: HTMLParagraphElement;
  private confirmTimer = 0;
  private flat = false;

  constructor(initial: Settings, private handlers: SettingsHandlers) {
    super('notebook', T.settings);
    this.settings = { ...initial };
    const rows: Choice<keyof Settings>[] = [
      { key: 'motion', label: T.motion, options: [{ value: 'full', label: T.motionFull }, { value: 'reduced', label: T.motionReduced }] },
      { key: 'speed', label: T.speed, options: [{ value: 'relaxed', label: T.speedRelaxed }, { value: 'fast', label: T.speedFast }] },
      { key: 'sound', label: T.soundLabel, options: [{ value: true, label: T.soundOn }, { value: false, label: T.soundOff }] },
      { key: 'view', label: T.view, options: [{ value: '3d', label: '3D' }, { value: '2d', label: '2D' }] },
      { key: 'autoMove', label: T.autoMove, options: [{ value: true, label: T.soundOn }, { value: false, label: T.soundOff }] },
    ] as Choice<keyof Settings>[];

    const list = h('div', { class: 'opts' });
    rows.forEach((row, ri) => {
      // Switching 2D/3D reloads the page, so there the arrows only move and Space or Enter decides.
      const group = radioKeys(h('div', { class: 'choices', role: 'radiogroup', 'aria-label': row.label }), row.key !== 'view');
      this.groups.push(group);
      row.options.forEach((opt, oi) => {
        const b = h('button', { class: 'choice', type: 'button', role: 'radio', onclick: () => this.choose(row.key, opt.value) }, h('span', {}, opt.label));
        b.append(pencilLoop(300 + ri * 10 + oi));
        this.buttons.push({ key: row.key, value: opt.value, el: b });
        group.append(b);
      });
      list.append(h('div', { class: 'opt' }, h('span', { class: 'opt-label' }, `${row.label}:`), group));
    });

    this.restartBtn = h('button', { class: 'link-btn', type: 'button', onclick: () => this.restart() }, T.restart);
    const exitBtn = h('button', { class: 'link-btn', type: 'button', onclick: () => this.handlers.onExit() }, T.exit);
    const closeBtn = h('button', { class: 'close-btn', type: 'button', onclick: () => this.handlers.onClose() }, T.close);
    this.noteEl = h('p', { class: 'opt-note', hidden: true }, T.no3d);
    this.dialog.append(h('h2', {}, T.settings), list, this.noteEl, h('div', { class: 'links' }, this.restartBtn, exitBtn), closeBtn);
    this.refresh();
  }

  set(s: Settings): void {
    this.settings = { ...s };
    this.refresh();
  }

  override show(): void {
    this.resetConfirm();
    this.flat = !this.handlers.can3d();
    this.noteEl.hidden = !this.flat;
    this.refresh();
    super.show();
  }

  private choose<K extends keyof Settings>(key: K, value: Settings[K]): void {
    this.handlers.onTap();
    if (key === 'view' && value === '3d' && this.flat) return; // the note below the list says why
    this.settings = { ...this.settings, [key]: value };
    this.refresh();
    this.handlers.onChange(this.settings);
  }

  private restart(): void {
    this.handlers.onTap();
    if (this.restartBtn.dataset.confirm === '1') {
      this.resetConfirm();
      this.handlers.onRestart();
      return;
    }
    this.restartBtn.dataset.confirm = '1';
    this.restartBtn.textContent = T.restartConfirm;
    window.clearTimeout(this.confirmTimer);
    this.confirmTimer = window.setTimeout(() => this.resetConfirm(), 3500);
  }

  private resetConfirm(): void {
    window.clearTimeout(this.confirmTimer);
    delete this.restartBtn.dataset.confirm;
    this.restartBtn.textContent = T.restart;
  }

  private refresh(): void {
    for (const b of this.buttons) {
      setRadio(b.el, this.settings[b.key] === b.value);
      if (b.key === 'view' && b.value === '3d') b.el.setAttribute('aria-disabled', String(this.flat));
    }
    this.groups.forEach(syncRadios);
  }
}

export interface PauseHandlers {
  onResume(): void;
  onRestart(): void;
  onExit(): void;
  onHelp(): void;
}

export class PauseModal extends Modal {
  private restartBtn: HTMLButtonElement;
  private confirmTimer = 0;

  constructor(private handlers: PauseHandlers) {
    super('pause', T.paused);
    const btn = h('button', { class: 'big-btn primary', type: 'button', onclick: () => this.handlers.onResume() }, h('span', {}, T.continue));
    btn.append(pencilLoop(91));
    this.restartBtn = h('button', { class: 'link-btn', type: 'button', onclick: () => this.restart() }, T.restart);
    const exitBtn = h('button', { class: 'link-btn', type: 'button', onclick: () => this.handlers.onExit() }, T.exit);
    const helpBtn = h('button', { class: 'link-btn', type: 'button', onclick: () => this.handlers.onHelp() }, T.howTo);
    this.dialog.append(
      h('h2', {}, T.paused),
      h('p', { class: 'pause-note' }, T.pausedNote),
      btn,
      h('div', { class: 'links pause-links' }, this.restartBtn, exitBtn, helpBtn),
    );
  }

  override show(): void {
    this.resetConfirm();
    super.show();
  }

  /** Same two-tap confirm as the settings sheet, so a stray tap never wipes a game. */
  private restart(): void {
    if (this.restartBtn.dataset.confirm === '1') {
      this.resetConfirm();
      this.handlers.onRestart();
      return;
    }
    this.restartBtn.dataset.confirm = '1';
    this.restartBtn.textContent = T.restartConfirm;
    window.clearTimeout(this.confirmTimer);
    this.confirmTimer = window.setTimeout(() => this.resetConfirm(), 3500);
  }

  private resetConfirm(): void {
    window.clearTimeout(this.confirmTimer);
    delete this.restartBtn.dataset.confirm;
    this.restartBtn.textContent = T.restart;
  }
}

/** The rules, in the order a new player meets them. */
export class HelpModal extends Modal {
  constructor(onClose: () => void) {
    super('help', T.howTo);
    const close = h('button', { class: 'close-btn', type: 'button', onclick: onClose }, T.close);
    this.dialog.append(
      h('h2', {}, T.howTo),
      h('div', { class: 'rules', role: 'region', 'aria-label': T.howTo, tabindex: 0 }, h('ol', {}, ...T.rules.map((r) => h('li', {}, r))), h('p', {}, T.rulesKeys)),
      close,
    );
  }
}

export interface WinInfo {
  winner: PlayerId;
  human: boolean;
  rolls: number;
  captures: number;
  durationMs: number;
}

export class WinModal extends Modal {
  private img: HTMLImageElement;
  private nameEl: HTMLParagraphElement;
  private stats: HTMLDListElement;

  constructor(onAgain: () => void, onMenu: () => void) {
    super('win', T.result);
    this.dialog.tabIndex = -1;
    this.img = h('img', { class: 'win-creature', alt: '', width: 120, height: 120 });
    this.nameEl = h('p', { class: 'win-name' });
    this.stats = h('dl', { class: 'win-stats' });
    const again = h('button', { class: 'big-btn primary', type: 'button', onclick: onAgain }, h('span', {}, T.playAgain));
    again.append(pencilLoop(123));
    const menu = h('button', { class: 'big-btn', type: 'button', onclick: onMenu }, h('span', {}, T.menu));
    this.dialog.append(this.img, this.nameEl, this.stats, h('div', { class: 'win-actions' }, again, menu));
  }

  /** Not a button: whoever is still tapping Space through the last throw should get to see the result. */
  protected override firstFocus(): HTMLElement {
    return this.dialog;
  }

  showWin(info: WinInfo): void {
    this.img.src = creatureImage(info.winner, 120, 'happy');
    this.nameEl.textContent = T.champion(CREATURE_NAME[info.winner]) + (info.human ? '' : ' (bot)');
    this.dialog.setAttribute('aria-label', this.nameEl.textContent);
    const mins = Math.floor(info.durationMs / 60000);
    const secs = Math.floor((info.durationMs % 60000) / 1000);
    const rows: [string, string][] = [
      [T.statRolls, String(info.rolls)],
      [T.statCaptures, String(info.captures)],
      [T.statDuration, `${mins}:${String(secs).padStart(2, '0')}`],
    ];
    this.stats.replaceChildren(...rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));
    this.show();
  }
}
