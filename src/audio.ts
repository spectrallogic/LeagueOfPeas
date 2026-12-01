type Line = 'start' | 'tower' | 'king' | 'ot' | 'victory' | 'defeat' | 'draw';

const FORM: Record<string, [number, number, number, number]> = {
  a: [730, 1090, 2440, 1],
  e: [530, 1840, 2480, 1],
  i: [270, 2290, 3010, 1],
  o: [570, 840, 2410, 1],
  u: [300, 870, 2240, 1],
  uh: [600, 1200, 2400, 1],
  m: [280, 900, 2200, 1],
  n: [280, 1500, 2500, 1],
  r: [490, 1350, 1690, 1],
  l: [400, 1200, 2600, 1],
  s: [400, 1800, 5200, 0],
  t: [400, 1600, 3800, 0],
  d: [300, 1400, 2600, 0],
  k: [350, 1600, 3400, 0],
  ch: [400, 1900, 3600, 0],
  v: [300, 1200, 2300, 1],
  f: [300, 1400, 3800, 0],
  w: [300, 700, 2200, 1],
};

const PHRASES: Record<Line, [string, number][]> = {
  start: [['m', 80], ['a', 150], ['t', 50], ['ch', 90], ['s', 80], ['t', 40], ['a', 180], ['r', 70], ['t', 80]],
  tower: [['t', 60], ['o', 160], ['uh', 80], ['r', 60], ['d', 50], ['o', 180], ['n', 120]],
  king: [['k', 70], ['i', 120], ['n', 80], ['d', 50], ['o', 160], ['n', 110]],
  ot: [['o', 150], ['v', 70], ['uh', 80], ['t', 50], ['e', 180], ['m', 90]],
  victory: [['v', 70], ['i', 130], ['k', 60], ['t', 40], ['o', 140], ['r', 60], ['i', 180]],
  defeat: [['d', 60], ['i', 150], ['f', 70], ['i', 140], ['t', 90]],
  draw: [['d', 70], ['r', 60], ['o', 200]],
};

const MELODY = [
  62, 62, 69, 69, 67, 65, 64, 62, 65, 67, 69, 67, 65, 64, 62, 0,
  62, 65, 69, 72, 69, 67, 65, 64, 62, 60, 62, 0, 64, 65, 62, 0,
  69, 69, 67, 65, 64, 62, 60, 62, 65, 69, 67, 65, 64, 62, 64, 65,
  72, 69, 67, 65, 69, 67, 64, 62, 60, 62, 65, 64, 62, 0, 0, 0,
];
const BASS = [38, 0, 38, 0, 41, 0, 41, 0, 36, 0, 36, 0, 38, 0, 43, 0];

function noiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let brown = 0;
  for (let i = 0; i < n; i++) {
    const white = Math.random() * 2 - 1;
    brown = (brown + 0.02 * white) / 1.02;
    data[i] = brown * 3.5;
  }
  return buf;
}

export class AudioBus {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  muted = false;
  private musicTimer = 0;
  private step = 0;
  private nextNote = 0;
  private started = false;
  private lastFart = 0;
  private noise: AudioBuffer | null = null;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
      this.noise = noiseBuffer(this.ctx, 1.2);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (!this.started) {
      this.started = true;
      this.nextNote = this.ctx.currentTime + 0.05;
      this.musicTimer = window.setInterval(() => this.pumpMusic(), 80);
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03);
    }
  }

  blip() {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(180, t + 0.08);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.1);
  }

  fart(kind: 'toot' | 'wet' | 'boom' | 'sad' | 'fanfare' = 'toot') {
    if (!this.ctx || !this.master || !this.noise) return;
    const now = this.ctx.currentTime;
    if (kind !== 'boom' && kind !== 'fanfare' && now - this.lastFart < 0.07) return;
    this.lastFart = now;
    const spec = {
      toot: [0.12, 180, 55, 0.22],
      wet: [0.22, 140, 40, 0.28],
      boom: [0.55, 90, 28, 0.55],
      sad: [0.4, 110, 32, 0.3],
      fanfare: [0.18, 200, 70, 0.2],
    }[kind];
    const dur = spec[0];
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(spec[1] * 4, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, spec[2] * 3), now + dur);
    filter.Q.value = 6;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(spec[1], now);
    osc.frequency.exponentialRampToValueAtTime(spec[2], now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(spec[3], now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter);
    filter.connect(g);
    osc.connect(g);
    g.connect(this.master);
    src.start(now);
    osc.start(now);
    src.stop(now + dur);
    osc.stop(now + dur);
    if (kind === 'fanfare') {
      for (let i = 1; i <= 3; i++) {
        window.setTimeout(() => this.fart('toot'), i * 140);
      }
    }
  }

  speak(line: Line) {
    if (!this.ctx || !this.master) return;
    const seq = PHRASES[line];
    let t = this.ctx.currentTime + 0.02;
    const base = line === 'defeat' || line === 'draw' ? 82 : line === 'victory' ? 120 : 98;
    for (const [ph, ms] of seq) {
      this.phoneme(ph, t, ms / 1000, base);
      t += (ms / 1000) * 0.9;
    }
  }

  private phoneme(ph: string, time: number, dur: number, base: number) {
    if (!this.ctx || !this.master || !this.noise) return;
    const f = FORM[ph] ?? FORM.uh;
    const voiced = f[3] === 1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(voiced ? 0.16 : 0.1, time + 0.015);
    g.gain.linearRampToValueAtTime(0.0001, time + dur);
    if (voiced) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      const wob = base * (0.92 + Math.random() * 0.2);
      o.frequency.setValueAtTime(wob * 1.15, time);
      o.frequency.linearRampToValueAtTime(wob * 0.82, time + dur * 0.55);
      o.frequency.linearRampToValueAtTime(wob, time + dur);
      const mix = this.ctx.createGain();
      mix.gain.value = 0.35;
      o.connect(mix);
      for (const freq of [f[0], f[1], f[2]]) {
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = freq;
        bp.Q.value = 7;
        const fg = this.ctx.createGain();
        fg.gain.value = freq === f[0] ? 0.8 : 0.45;
        mix.connect(bp);
        bp.connect(fg);
        fg.connect(g);
      }
      o.start(time);
      o.stop(time + dur + 0.02);
    }
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter();
    hp.type = voiced ? 'lowpass' : 'highpass';
    hp.frequency.value = voiced ? 240 : 1800;
    const ng = this.ctx.createGain();
    ng.gain.value = voiced ? 0.35 : 0.7;
    n.connect(hp);
    hp.connect(ng);
    ng.connect(g);
    n.start(time);
    n.stop(time + dur + 0.02);
    g.connect(this.master);
  }

  private pumpMusic() {
    if (!this.ctx || !this.master || this.muted) return;
    const beat = 0.214;
    while (this.nextNote < this.ctx.currentTime + 0.25) {
      this.note(this.step, this.nextNote);
      this.step = (this.step + 1) % MELODY.length;
      this.nextNote += beat;
    }
  }

  private note(step: number, time: number) {
    if (!this.ctx || !this.master) return;
    const m = MELODY[step];
    if (m) this.tone(time, 440 * 2 ** ((m - 69) / 12), 0.18, 'square', 0.035);
    const b = BASS[step % BASS.length];
    if (b) this.tone(time, 440 * 2 ** ((b - 69) / 12), 0.22, 'triangle', 0.05);
    if (step % 2 === 1 && this.noise) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 4000;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.03, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.04);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.master);
      src.start(time);
      src.stop(time + 0.05);
    }
  }

  private tone(time: number, freq: number, dur: number, type: OscillatorType, vol: number) {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, time);
    g.gain.setValueAtTime(vol, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(time);
    o.stop(time + dur + 0.02);
  }
}
