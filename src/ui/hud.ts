import { FINISH } from '../game/board';
import type { GameState, PlayerId } from '../game/types';
import { CREATURE_NAME } from '../render/creatures';
import type { Layout } from '../render/layout';
import { ICONS, h, pencilLoop, svg } from './dom';
import { creatureImage } from './icons';
import { T } from './strings';

export interface HudHandlers {
  onRoll(): void;
  onPause(): void;
  onSound(): void;
  onSettings(): void;
}

interface Chip {
  el: HTMLDivElement;
  dotsEl: HTMLSpanElement;
  dots: HTMLSpanElement[];
}

export class Hud {
  readonly panel: HTMLDivElement;
  readonly toolbar: HTMLDivElement;
  readonly toastEl: HTMLDivElement;
  private chipsEl: HTMLDivElement;
  private rollBtn: HTMLButtonElement;
  private hintEl: HTMLParagraphElement;
  private srEl: HTMLParagraphElement;
  private soundBtn: HTMLButtonElement;
  private chips = new Map<PlayerId, Chip>();
  private active: PlayerId | null = null;

  constructor(private handlers: HudHandlers) {
    this.chipsEl = h('div', { class: 'chips', role: 'list', 'aria-label': 'Pemain' });
    this.rollBtn = h(
      'button',
      { class: 'roll-btn', type: 'button', 'aria-disabled': 'true', onclick: () => this.handlers.onRoll() },
      h('span', { class: 'roll-label' }, T.roll),
    );
    this.rollBtn.append(pencilLoop(31));
    this.hintEl = h('p', { class: 'hint', 'aria-live': 'polite' });
    this.srEl = h('p', { class: 'sr', role: 'status' });
    this.panel = h('div', { class: 'panel', hidden: true }, this.chipsEl, this.rollBtn, this.hintEl, this.srEl);
    this.toastEl = h('div', { class: 'turn-toast', 'aria-hidden': 'true' });

    const mini = (icon: string, label: string, onclick: () => void) =>
      h('button', { class: 'mini-btn', type: 'button', onclick }, svg(icon), h('span', {}, label));
    this.soundBtn = mini(ICONS.soundOn, T.sound, () => this.handlers.onSound());
    this.toolbar = h(
      'div',
      { class: 'toolbar', hidden: true },
      mini(ICONS.pause, T.pause, () => this.handlers.onPause()),
      this.soundBtn,
      mini(ICONS.pencil, T.settings, () => this.handlers.onSettings()),
    );
  }

  show(on: boolean): void {
    this.panel.hidden = !on;
    this.toolbar.hidden = !on;
  }

  applyLayout(l: Layout): void {
    const place = (el: HTMLElement, r: { x: number; y: number; w: number; h: number }) => {
      el.style.left = `${r.x}px`;
      el.style.top = `${r.y}px`;
      el.style.width = `${r.w}px`;
      el.style.height = `${r.h}px`;
    };
    place(this.panel, l.panel);
    place(this.toolbar, l.toolbar);
    this.panel.dataset.orient = l.portrait ? 'portrait' : 'landscape';
    this.toolbar.dataset.orient = l.portrait ? 'portrait' : 'landscape';
  }

  setPlayers(state: GameState, you: PlayerId | null): void {
    this.chipsEl.replaceChildren();
    this.chips.clear();
    const humans = state.players.filter((p) => p.controller === 'human').length;
    for (const p of state.players) {
      const role = p.controller === 'bot' ? T.bot : humans === 1 || (p.id === you && humans === 1) ? T.you : T.human;
      const dots = [0, 1, 2, 3].map(() => h('span', { class: 'dot' }));
      const dotsEl = h('span', { class: 'dots', role: 'img' }, ...dots);
      const el = h(
        'div',
        { class: 'chip', role: 'listitem', 'data-player': p.id },
        h('img', { src: creatureImage(p.id, 44), alt: '', width: 44, height: 44 }),
        h(
          'div',
          { class: 'chip-text' },
          h('b', {}, CREATURE_NAME[p.id]),
          h('small', {}, role),
          dotsEl,
        ),
      );
      el.append(pencilLoop(70 + this.chips.size * 13));
      this.chipsEl.append(el);
      this.chips.set(p.id, { el, dotsEl, dots });
    }
    this.active = null;
    this.updateFinished(state);
    this.setTurn(state.players[state.turn].id);
  }

  setTurn(player: PlayerId): void {
    if (this.active === player) return;
    this.active = player;
    for (const [id, chip] of this.chips) {
      const on = id === player;
      chip.el.classList.toggle('active', on);
      chip.el.setAttribute('aria-current', on ? 'true' : 'false');
      // Restart the draw-in of the red pencil loop.
      const loop = chip.el.querySelector('.pencil-loop');
      if (on && loop) {
        loop.classList.remove('draw');
        void (loop as SVGElement).getBoundingClientRect();
        loop.classList.add('draw');
      }
    }
  }

  updateFinished(state: GameState): void {
    for (const p of state.players) {
      const chip = this.chips.get(p.id);
      if (!chip) continue;
      const done = p.pawns.filter((pw) => pw.progress === FINISH).length;
      chip.dots.forEach((d, i) => d.classList.toggle('on', i < done));
      chip.dotsEl.setAttribute('aria-label', T.homeCount(done));
    }
  }

  /** Never `disabled`: that would drop the keyboard focus after every throw. The app ignores a press that comes too early. */
  setRollEnabled(on: boolean): void {
    this.rollBtn.setAttribute('aria-disabled', on ? 'false' : 'true');
    this.rollBtn.classList.toggle('ready', on);
  }

  focusRoll(): void {
    this.rollBtn.focus({ preventScroll: true });
  }

  /** For screen readers: what the board shows in pictures. `append` adds to the line before, which is then read again with it. */
  announce(text: string, append = false): void {
    this.srEl.textContent = append ? `${this.srEl.textContent} ${text}` : text;
  }

  /** Big "Giliran …!" card when the phone passes to the next friend. */
  toast(player: PlayerId): void {
    this.toastEl.replaceChildren(h('img', { src: creatureImage(player, 56), alt: '', width: 52, height: 52 }), h('span', {}, T.yourTurn(CREATURE_NAME[player])));
    this.toastEl.classList.remove('show');
    void this.toastEl.offsetWidth;
    this.toastEl.classList.add('show');
  }

  setHint(text: string): void {
    if (this.hintEl.textContent !== text) this.hintEl.textContent = text;
  }

  setSound(on: boolean): void {
    const icon = this.soundBtn.querySelector('svg');
    if (icon) icon.replaceWith(svg(on ? ICONS.soundOn : ICONS.soundOff));
    this.soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    this.soundBtn.title = on ? 'Suara nyala' : 'Suara mati';
  }
}
