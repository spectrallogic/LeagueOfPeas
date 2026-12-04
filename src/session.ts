import { Sim, type Cmd, type GameEvent, type OwnedCmd, type Snap } from './sim';
import type { PlayerId } from './world';

/** Commands apply this many ticks later. The window is also how long a lost heartbeat can be. */
export const INPUT_DELAY = 16;
const HB_MS = 200;
const HB_GROW = 4;

export type NetMsg =
  | { t: 'hello'; v: number; deck: string[]; avatar?: string }
  | { t: 'start'; v: number; seed: number; deck0: string[]; deck1: string[]; avatar0?: string; avatar1?: string }
  | { t: 'in'; tick: number; cmd: Cmd | null }
  | { t: 'hb'; through: number; ins?: { tick: number; cmd: Cmd }[]; hashTick?: number; h?: number }
  | { t: 'hash'; tick: number; h: number }
  | { t: 'snap'; state: Snap; inputs: { tick: number; owner: PlayerId; cmd: Cmd | null }[]; through: [number, number] }
  | { t: 'needSnap' }
  | { t: 'rematch' }
  | { t: 'rematchGo'; seed: number }
  | { t: 'bye' }
  | { t: 'ping' }
  | { t: 'started' };

/**
 * Delay-lockstep. Each heartbeat announces a window of inputs, not a single tick,
 * and repeats that window a few times a second. One dropped packet no longer freezes
 * the countdown, and a phone that backgrounds for a moment still has a buffer to play.
 */
export class Session {
  localIn: (Cmd | null)[] = [];
  remoteIn: (Cmd | null)[] = [];
  finalizedLocal = INPUT_DELAY - 1;
  remoteThrough = -1;
  hashes = new Map<number, number>();
  remoteHashes = new Map<number, number>();
  lastSnapAt = -999;
  ended = false;
  acc = 0;
  hbSends = 0;
  hbResends = 0;
  private announced = -1;
  private lastHbAt = 0;

  constructor(
    public sim: Sim,
    public me: PlayerId,
    private emit: (m: NetMsg) => void,
  ) {
    for (let t = 0; t < INPUT_DELAY; t++) this.localIn[t] = null;
    this.resendHb(true);
  }

  /**
   * Send the input window. Repeats the same `through` every HB_MS while the sim is
   * waiting, and sends sooner once the window has grown, so a fast catch-up still publishes.
   */
  resendHb(force = false) {
    const now = performance.now();
    const through = Math.max(this.finalizedLocal, this.sim.tick + INPUT_DELAY - 1);
    this.finalizedLocal = through;
    const grown = through - this.announced;
    const age = now - this.lastHbAt;
    if (!force && grown < HB_GROW && age < HB_MS) return;
    this.lastHbAt = now;
    if (through === this.announced) this.hbResends++;
    this.announced = through;
    this.hbSends++;
    const ins: { tick: number; cmd: Cmd }[] = [];
    for (let t = this.sim.tick; t <= through && ins.length < 32; t++) {
      const cmd = this.localIn[t];
      if (cmd) ins.push({ tick: t, cmd });
    }
    const hashTick = this.sim.tick;
    const h = this.sim.hash();
    this.hashes.set(hashTick, h);
    this.emit({ t: 'hb', through, ins, hashTick, h });
  }

  schedule(cmd: Cmd) {
    let tick = Math.max(this.sim.tick + INPUT_DELAY, this.announced + 1, this.finalizedLocal + 1);
    while (this.localIn[tick]) tick++;
    this.localIn[tick] = cmd;
    this.finalizedLocal = Math.max(this.finalizedLocal, tick);
    this.emit({ t: 'in', tick, cmd });
    this.resendHb(true);
  }

  pendingCost(): number {
    let cost = 0;
    for (let t = this.sim.tick; t < this.localIn.length; t++) {
      const cmd = this.localIn[t];
      if (!cmd || cmd.type !== 'deploy') continue;
      const card = this.sim.hands[this.me][cmd.hand];
      if (!card) continue;
      // Cost is advisory for the HUD; the sim still validates on apply.
      cost += 1;
    }
    return cost;
  }

  queued(): { tick: number; cmd: Cmd }[] {
    const out: { tick: number; cmd: Cmd }[] = [];
    for (let t = this.sim.tick; t < this.localIn.length; t++) {
      const cmd = this.localIn[t];
      if (cmd) out.push({ tick: t, cmd });
    }
    return out;
  }

  onMsg(m: NetMsg) {
    if (m.t === 'in') {
      if (m.tick >= this.sim.tick && m.cmd) this.remoteIn[m.tick] = m.cmd;
      return;
    }
    if (m.t === 'hb') {
      const ins = m.ins ?? [];
      for (const item of ins) {
        if (!item || item.tick < this.sim.tick || !item.cmd) continue;
        this.remoteIn[item.tick] = item.cmd;
      }
      let through = m.through | 0;
      if (through > this.sim.tick + 120) through = this.sim.tick + 120;
      for (let t = this.remoteThrough + 1; t <= through; t++) {
        if (this.remoteIn[t] === undefined) this.remoteIn[t] = null;
      }
      if (through > this.remoteThrough) this.remoteThrough = through;
      if (typeof m.hashTick === 'number' && typeof m.h === 'number') {
        this.remoteHashes.set(m.hashTick, m.h);
        this.compare(m.hashTick);
      }
      return;
    }
    if (m.t === 'hash') {
      this.remoteHashes.set(m.tick, m.h);
      this.compare(m.tick);
      return;
    }
    if (m.t === 'needSnap' && this.me === 0) {
      this.sendSnap();
      return;
    }
    if (m.t === 'snap' && this.me === 1) {
      this.applySnap(m);
    }
  }

  update(dt: number, maxSteps = 6): { events: GameEvent[]; waiting: boolean } {
    if (this.sim.phase === 'end') {
      if (!this.ended) {
        this.ended = true;
        const through = this.sim.tick + INPUT_DELAY + 40;
        this.finalizedLocal = Math.max(this.finalizedLocal, through);
        this.resendHb(true);
      }
      return { events: [], waiting: false };
    }
    this.acc += dt;
    const events: GameEvent[] = [];
    let steps = 0;
    let waiting = false;
    while (this.acc >= 0.05 && steps < maxSteps) {
      const n = this.sim.tick;
      if (n > this.remoteThrough) {
        waiting = true;
        break;
      }
      const cmds: OwnedCmd[] = [];
      const mine = this.localIn[n];
      const theirs = this.remoteIn[n];
      if (mine) cmds.push({ owner: this.me, cmd: mine });
      if (theirs) cmds.push({ owner: (1 - this.me) as PlayerId, cmd: theirs });
      events.push(...this.sim.step(cmds));
      this.acc -= 0.05;
      steps++;
      const fin = this.sim.tick + INPUT_DELAY - 1;
      if (fin > this.finalizedLocal) this.finalizedLocal = fin;
      this.hashes.set(this.sim.tick, this.sim.hash());
      this.compare(this.sim.tick);
    }
    if (this.sim.tick > this.remoteThrough) waiting = true;
    this.resendHb();
    return { events, waiting };
  }

  private compare(tick: number) {
    const mine = this.hashes.get(tick);
    const theirs = this.remoteHashes.get(tick);
    if (mine === undefined || theirs === undefined || mine === theirs) return;
    if (this.sim.tick - this.lastSnapAt < 30) return;
    this.lastSnapAt = this.sim.tick;
    if (this.me === 0) this.sendSnap();
    else this.emit({ t: 'needSnap' });
  }

  sendSnap() {
    const inputs: { tick: number; owner: PlayerId; cmd: Cmd | null }[] = [];
    const end = Math.max(this.finalizedLocal, this.remoteThrough, this.sim.tick);
    for (let tick = this.sim.tick; tick <= end; tick++) {
      inputs.push({ tick, owner: this.me, cmd: this.localIn[tick] ?? null });
      if (tick <= this.remoteThrough) inputs.push({ tick, owner: (1 - this.me) as PlayerId, cmd: this.remoteIn[tick] ?? null });
    }
    this.emit({
      t: 'snap',
      state: this.sim.toSnap(),
      inputs,
      through: this.me === 0 ? [this.finalizedLocal, this.remoteThrough] : [this.remoteThrough, this.finalizedLocal],
    });
  }

  private applySnap(m: Extract<NetMsg, { t: 'snap' }>) {
    this.sim.restore(m.state);
    this.localIn = [];
    this.remoteIn = [];
    for (const item of m.inputs) {
      if (item.owner === this.me) this.localIn[item.tick] = item.cmd;
      else this.remoteIn[item.tick] = item.cmd;
    }
    this.finalizedLocal = m.through[this.me];
    this.remoteThrough = m.through[1 - this.me];
    this.announced = this.finalizedLocal;
    this.acc = 0;
    this.hashes.clear();
  }
}
