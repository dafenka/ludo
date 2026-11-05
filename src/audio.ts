/**
 * Every sound is synthesized with WebAudio — no audio files.
 * Volumes are kept low; nothing plays when sound is off or before the first user gesture.
 */
export class Sound {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  /** Light vibration on phones (Android); silently ignored elsewhere. */
  haptics = false;

  haptic(pattern: number | number[]): void {
    if (!this.haptics) return;
    try {
      navigator.vibrate?.(pattern);
    } catch {
      // not supported
    }
  }

  /** Call from a user gesture (tap/click/key) so browsers allow audio. */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.6);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ready(): AudioContext | null {
    if (!this.enabled || !this.ctx || !this.master || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private env(gain: GainNode, t: number, peak: number, attack: number, decay: number): void {
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private burst(t: number, opts: { type: BiquadFilterType; freq: number; q: number; peak: number; decay: number }): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type;
    filter.frequency.value = opts.freq;
    filter.Q.value = opts.q;
    const g = ctx.createGain();
    this.env(g, t, opts.peak, 0.003, opts.decay);
    src.connect(filter).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.3, opts.decay + 0.05);
  }

  private tone(t: number, freq: number, dur: number, peak: number, type: OscillatorType = 'sine', glideFrom?: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(glideFrom ?? freq, t);
    if (glideFrom) osc.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.05, dur * 0.4));
    const g = ctx.createGain();
    this.env(g, t, peak, 0.006, dur);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** Dice rattle: short filtered noise bursts at uneven intervals. */
  dice(): void {
    const ctx = this.ready();
    if (!ctx) return;
    let t = ctx.currentTime + 0.01;
    for (let i = 0; i < 7; i++) {
      this.burst(t, { type: 'bandpass', freq: 1800 + Math.random() * 2200, q: 1.4, peak: 0.12 + Math.random() * 0.08, decay: 0.035 });
      t += 0.035 + Math.random() * 0.05;
    }
  }

  diceLand(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.burst(t, { type: 'lowpass', freq: 1400, q: 0.7, peak: 0.2, decay: 0.06 });
    this.tone(t, 150, 0.08, 0.12, 'sine', 210);
  }

  /** Soft sine blip that rises a little with every square. */
  hop(step: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const semis = scale[Math.min(scale.length - 1, Math.max(0, step - 1))];
    const f = 440 * Math.pow(2, semis / 12);
    this.tone(ctx.currentTime, f, 0.11, 0.09, 'sine', f * 0.82);
  }

  /** Soft paper thump when a pawn settles at the end of its walk. */
  land(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(t, 110, 0.09, 0.1, 'sine', 170);
    this.burst(t, { type: 'lowpass', freq: 900, q: 0.7, peak: 0.07, decay: 0.05 });
  }

  /** Spring "boing" for jumping out of the yard. */
  boing(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.12);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.24);
    const g = ctx.createGain();
    this.env(g, t, 0.09, 0.01, 0.26);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  /** A captured pawn plopping back into its yard. */
  plop(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(t, 85, 0.14, 0.16, 'sine', 260);
    this.burst(t, { type: 'lowpass', freq: 650, q: 0.7, peak: 0.1, decay: 0.08 });
  }

  /** Little "wah-wah" when your own pawn is sent home. */
  sad(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.15;
    [392, 369.99, 311.13].forEach((f, i) => this.tone(t + i * 0.22, f, i === 2 ? 0.5 : 0.2, 0.06, 'triangle', f * 1.04));
  }

  /** Bell for stepping into the home column. */
  chime(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    [1318.5, 1760].forEach((f, i) => this.tone(t + i * 0.07, f, 0.5, 0.045, 'sine'));
  }

  /** Airy sweep for a pawn flying home. */
  whoosh(): void {
    const ctx = this.ready();
    if (!ctx || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(420, t);
    bp.frequency.exponentialRampToValueAtTime(1800, t + 0.32);
    bp.frequency.exponentialRampToValueAtTime(700, t + 0.6);
    const g = ctx.createGain();
    this.env(g, t, 0.07, 0.08, 0.5);
    src.connect(bp).connect(g).connect(this.master!);
    src.start(t, 0, 0.6);
  }

  /** Descending slide followed by a pop. */
  capture(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.burst(t, { type: 'highpass', freq: 900, q: 0.6, peak: 0.22, decay: 0.05 });
    this.tone(t, 90, 0.09, 0.18, 'sine', 320);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(820, t + 0.05);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.45);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.11, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    osc.connect(lp).connect(g).connect(this.master!);
    osc.start(t + 0.05);
    osc.stop(t + 0.55);
  }

  /** Little major arpeggio. */
  finish(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(t + i * 0.09, f, 0.22, 0.08, 'triangle'));
  }

  /** Short fanfare. */
  win(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    [392, 523.25, 659.25, 783.99].forEach((f, i) => this.tone(t + i * 0.12, f, 0.2, 0.08, 'triangle'));
    this.tone(t + 0.5, 1046.5, 0.7, 0.09, 'triangle');
    this.tone(t + 0.5, 1318.5, 0.7, 0.05, 'sine');
    this.tone(t + 0.5, 783.99, 0.7, 0.05, 'sine');
  }

  /** High shimmer for a six. */
  sparkle(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    [1318.5, 1661.2, 1975.5].forEach((f, i) => this.tone(t + i * 0.05, f, 0.12, 0.035, 'sine'));
  }

  /** Paper tick for UI taps. */
  tap(): void {
    const ctx = this.ready();
    if (!ctx) return;
    this.burst(ctx.currentTime, { type: 'highpass', freq: 2600, q: 0.8, peak: 0.07, decay: 0.022 });
  }

  /** Rubbery scrub for the eraser wipe. */
  erase(durationS: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    let t = ctx.currentTime;
    const end = t + durationS;
    while (t < end) {
      this.burst(t, { type: 'bandpass', freq: 700 + Math.random() * 500, q: 1.2, peak: 0.05, decay: 0.07 });
      t += 0.06 + Math.random() * 0.03;
    }
  }
}
