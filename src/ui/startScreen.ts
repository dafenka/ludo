import { PLAYER_ORDER, type GameSetup, type PlayerId, type SeatKind } from '../game/types';
import { CREATURE_NAME } from '../render/creatures';
import type { Rect } from '../render/util';
import type { Stats } from '../storage';
import { h, pencilLoop, pencilUnderline, radioKeys, setRadio, syncRadios } from './dom';
import { creatureImage } from './icons';
import { T } from './strings';

export interface StartHandlers {
  onStart(setup: GameSetup, you: PlayerId | null): void;
  onResume(): void;
  onHelp(): void;
  onTap(): void;
}

const SEAT_KINDS: { kind: SeatKind; label: string }[] = [
  { kind: 'bot', label: T.seatBot },
  { kind: 'human', label: T.seatHuman },
  { kind: 'empty', label: T.seatEmpty },
];

export class StartScreen {
  readonly el: HTMLDivElement;
  private card: HTMLDivElement;
  private seats: Record<PlayerId, SeatKind> = { red: 'human', green: 'bot', blue: 'bot', yellow: 'bot' };
  private you: PlayerId | null = 'red';
  private pickButtons = new Map<PlayerId, HTMLButtonElement>();
  private modeButtons = new Map<number, HTMLButtonElement>();
  private seatButtons = new Map<string, HTMLButtonElement>();
  private errorEl: HTMLParagraphElement;
  private startBtn: HTMLButtonElement;
  private resumeBtn: HTMLButtonElement;
  private startLabel: HTMLSpanElement;
  private confirmTimer = 0;
  private groups: HTMLElement[] = [];
  private notesEl: HTMLParagraphElement;

  constructor(private handlers: StartHandlers) {
    const title = h('h1', { class: 'title' }, T.title);
    const help = h('button', { class: 'link-btn how-btn', type: 'button', onclick: () => this.handlers.onHelp() }, T.howTo);
    const titleBlock = h('header', { class: 'title-block' }, title, pencilUnderline(5), h('p', { class: 'subtitle' }, T.subtitle), help);

    const radios = (el: HTMLElement): HTMLElement => {
      this.groups.push(el);
      return radioKeys(el);
    };
    const modes = radios(h('div', { class: 'modes', role: 'radiogroup', 'aria-label': T.whoPlays }));
    [1, 2, 3, 4].forEach((n) => {
      const b = h('button', { class: 'seg-btn mode-btn', type: 'button', role: 'radio', onclick: () => this.preset(n) }, h('span', {}, n === 1 ? T.modeBot : T.modePlayers(n)));
      b.append(pencilLoop(500 + n));
      this.modeButtons.set(n, b);
      modes.append(b);
    });

    const picker = radios(h('div', { class: 'picker', role: 'radiogroup', 'aria-label': T.pickCreature }));
    for (const p of PLAYER_ORDER) {
      const btn = h(
        'button',
        {
          class: 'pick',
          type: 'button',
          role: 'radio',
          'data-player': p,
          onclick: () => this.pick(p),
        },
        h('img', { src: creatureImage(p, 72), alt: '', width: 72, height: 72 }),
        h('span', {}, CREATURE_NAME[p]),
      );
      btn.append(pencilLoop(11 + PLAYER_ORDER.indexOf(p) * 5));
      this.pickButtons.set(p, btn);
      picker.append(btn);
    }

    const seatList = h('div', { class: 'seat-list' });
    for (const p of PLAYER_ORDER) {
      const group = radios(h('div', { class: 'seg', role: 'radiogroup', 'aria-label': `Kursi ${CREATURE_NAME[p]}` }));
      SEAT_KINDS.forEach(({ kind, label }, i) => {
        const b = h(
          'button',
          { class: 'seg-btn', type: 'button', role: 'radio', onclick: () => this.setSeat(p, kind) },
          h('span', {}, label),
        );
        b.append(pencilLoop(200 + PLAYER_ORDER.indexOf(p) * 10 + i));
        this.seatButtons.set(`${p}:${kind}`, b);
        group.append(b);
      });
      seatList.append(
        h(
          'div',
          { class: 'seat', 'data-player': p },
          h('img', { src: creatureImage(p, 40), alt: '', width: 40, height: 40 }),
          h('span', { class: 'seat-name' }, CREATURE_NAME[p]),
          group,
        ),
      );
    }

    this.errorEl = h('p', { class: 'start-error', 'aria-live': 'polite' });
    this.startLabel = h('span', {}, T.start);
    this.startBtn = h('button', { class: 'big-btn primary', type: 'button', onclick: () => this.start() }, this.startLabel);
    this.startBtn.append(pencilLoop(77));
    this.resumeBtn = h('button', { class: 'big-btn', type: 'button', hidden: true, onclick: () => this.handlers.onResume() }, h('span', {}, T.resume));
    this.resumeBtn.append(pencilLoop(83));
    this.notesEl = h('p', { class: 'notes' });

    this.card = h(
      'div',
      { class: 'start-card' },
      titleBlock,
      h('section', { class: 'start-section' }, h('h2', {}, T.whoPlays), modes, h('p', { class: 'mode-note' }, T.modeNote)),
      h('section', { class: 'start-section' }, h('h2', {}, T.pickCreature), picker),
      h('section', { class: 'start-section' }, h('h2', {}, T.seats), seatList),
      h('div', { class: 'start-actions' }, this.errorEl, h('div', { class: 'start-buttons' }, this.startBtn, this.resumeBtn)),
      this.notesEl,
    );
    this.el = h('div', { class: 'screen start-screen', hidden: true }, this.card);
    this.refresh();
  }

  show(hasSave: boolean, stats: Stats): void {
    this.resumeBtn.hidden = !hasSave;
    // With a game waiting, going on with it is the likely wish.
    this.resumeBtn.classList.toggle('primary', hasSave);
    this.startBtn.classList.toggle('primary', !hasSave);
    const wins = PLAYER_ORDER.filter((p) => stats.wins[p] > 0)
      .map((p) => `${CREATURE_NAME[p]} ${stats.wins[p]}`)
      .join(', ');
    this.notesEl.textContent = T.notes(stats.gamesPlayed, wins);
    this.clearMessage();
    this.el.hidden = false;
    this.el.scrollTop = 0;
  }

  hide(): void {
    this.el.hidden = true;
  }

  /** Back from a game: put the keyboard on the button people most likely want next. */
  focus(): void {
    (this.resumeBtn.hidden ? this.startBtn : this.resumeBtn).focus({ preventScroll: true });
  }

  get visible(): boolean {
    return !this.el.hidden;
  }

  /** The card's box, so the canvas can doodle around it. */
  cardRect(): Rect {
    const r = this.card.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: Math.min(r.height, window.innerHeight - r.top) };
  }

  private pick(p: PlayerId): void {
    this.handlers.onTap();
    // Trade places with the seat you picked, so the number of friends and bots stays as chosen above.
    if (this.seats[p] !== 'human') {
      if (this.you && this.seats[this.you] === 'human') this.seats[this.you] = this.seats[p];
      this.seats[p] = 'human';
    }
    this.you = p;
    this.clearMessage();
    this.refresh();
  }

  private setSeat(p: PlayerId, kind: SeatKind): void {
    this.handlers.onTap();
    this.seats[p] = kind;
    if (this.you === p && kind !== 'human') this.you = null;
    if (!this.you && kind === 'human') this.you = p;
    this.clearMessage();
    this.refresh();
  }

  /** 1 = you against bots; 2–4 = friends taking turns on this device, other seats empty. */
  private preset(n: number): void {
    this.handlers.onTap();
    const you = this.you ?? 'red';
    this.you = you;
    const start = PLAYER_ORDER.indexOf(you);
    const order = [0, 1, 2, 3].map((i) => PLAYER_ORDER[(start + i) % 4]);
    order.forEach((p, i) => {
      if (n === 1) this.seats[p] = i === 0 ? 'human' : 'bot';
      else this.seats[p] = i < n ? 'human' : 'empty';
    });
    this.clearMessage();
    this.refresh();
  }

  private clearMessage(): void {
    window.clearTimeout(this.confirmTimer);
    delete this.startBtn.dataset.confirm;
    this.startLabel.textContent = T.start;
    this.errorEl.textContent = '';
  }

  private refresh(): void {
    const humans = PLAYER_ORDER.filter((p) => this.seats[p] === 'human').length;
    const bots = PLAYER_ORDER.filter((p) => this.seats[p] === 'bot').length;
    for (const [n, b] of this.modeButtons) {
      setRadio(b, n === 1 ? humans === 1 && bots === 3 : humans === n && bots === 0);
    }
    for (const [p, btn] of this.pickButtons) setRadio(btn, this.you === p);
    for (const p of PLAYER_ORDER) {
      for (const { kind } of SEAT_KINDS) setRadio(this.seatButtons.get(`${p}:${kind}`)!, this.seats[p] === kind);
    }
    this.groups.forEach(syncRadios);
  }

  private start(): void {
    this.handlers.onTap();
    const seated = PLAYER_ORDER.filter((p) => this.seats[p] !== 'empty');
    if (seated.length < 2) {
      this.errorEl.textContent = T.needTwo;
      return;
    }
    // A new game overwrites the saved one, so that takes a second tap.
    if (!this.resumeBtn.hidden && this.startBtn.dataset.confirm !== '1') {
      this.startBtn.dataset.confirm = '1';
      this.startLabel.textContent = T.startConfirm;
      this.errorEl.textContent = T.startOver;
      window.clearTimeout(this.confirmTimer);
      this.confirmTimer = window.setTimeout(() => this.clearMessage(), 6000);
      return;
    }
    this.clearMessage();
    const you = this.you && this.seats[this.you] === 'human' ? this.you : null;
    this.handlers.onStart({ seats: PLAYER_ORDER.map((p) => ({ player: p, kind: this.seats[p] })) }, you);
  }
}
