import type { Layout } from '../render/layout';
import { bubbleOutline, h } from './dom';

/** The mascot's speech bubble. Lines last about 2.2 s; a weaker line never cuts off a stronger one. */
export class Bubble {
  readonly el: HTMLDivElement;
  private text: HTMLParagraphElement;
  private outline: SVGPathElement;
  private svgEl: SVGSVGElement;
  private until = 0;
  private priority = 0;
  private tail: 'left' | 'up' = 'up';
  private seed = 1;

  constructor() {
    this.text = h('p', { class: 'bubble-text' });
    this.svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svgEl.setAttribute('class', 'bubble-outline');
    this.svgEl.setAttribute('aria-hidden', 'true');
    this.outline = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    this.svgEl.append(this.outline);
    this.el = h('div', { class: 'bubble', role: 'status', 'aria-live': 'polite' });
    this.el.append(this.svgEl, this.text);
  }

  applyLayout(l: Layout): void {
    this.tail = l.bubble.tail;
    this.el.style.left = `${l.bubble.x}px`;
    this.el.style.top = `${l.bubble.y}px`;
    this.el.style.maxWidth = `${Math.min(l.bubble.maxW, 340)}px`;
    this.el.dataset.tail = this.tail;
    if (this.el.classList.contains('show')) this.redraw();
  }

  /** Show a line. Returns false when a more important line is still on screen. */
  say(text: string, priority: number, now: number, durationMs = 2200): boolean {
    if (now < this.until && priority < this.priority) return false;
    this.until = now + durationMs;
    this.priority = priority;
    this.text.textContent = text;
    this.seed++;
    this.el.classList.remove('show');
    void this.el.offsetWidth;
    this.el.classList.add('show');
    this.redraw();
    return true;
  }

  private redraw(): void {
    const w = this.el.offsetWidth;
    const hgt = this.el.offsetHeight;
    if (w < 10 || hgt < 10) return;
    const pad = 16;
    this.svgEl.setAttribute('viewBox', `${-pad} ${-pad} ${w + pad * 2} ${hgt + pad * 2}`);
    this.svgEl.style.left = `${-pad}px`;
    this.svgEl.style.top = `${-pad}px`;
    this.svgEl.style.width = `${w + pad * 2}px`;
    this.svgEl.style.height = `${hgt + pad * 2}px`;
    this.outline.setAttribute('d', bubbleOutline(w, hgt, this.tail, this.seed));
  }

  update(now: number): void {
    if (this.until && now >= this.until) {
      this.until = 0;
      this.priority = 0;
      this.el.classList.remove('show');
    }
  }

  hide(): void {
    this.until = 0;
    this.priority = 0;
    this.el.classList.remove('show');
  }
}
