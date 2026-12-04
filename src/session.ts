import { Sim, type Cmd, type GameEvent, type OwnedCmd, type Snap } from './sim';
import type { PlayerId } from './world';

export const INPUT_DELAY = 8;

export type NetMsg =
  | { t: 'hello'; v: number; deck: string[]; avatar?: string }
  | { t: 'start'; v: number; seed: number; deck0: string[]; deck1: string[]; avatar0?: string; avatar1?: string }
  | { t: 'in'; tick: number; cmd: Cmd | null }
  | { t: 'hb'; through: number }
  | { t: 'hash'; tick: number; h: number }
  | { t: 'snap'; state: Snap; inputs: { tick: number; owner: PlayerId; cmd: Cmd | null }[]; through: [number, number] }
  | { t: 'needSnap' }
  | { t: 'rematch' }
  | { t: 'rematchGo'; seed: number }
  | { t: 'bye' }
  | { t: 'ping' }
  | { t: 'started' };

/**
 * Delay-lockstep. Each peer finalizes inputs INPUT_DELAY ticks ahead.
 * Heartbeats fill the gaps with null so the match never waits on silence.
 * The room host (player 0) sends a snapshot if hashes diverge.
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
  private lastHbAt = 0;

  constructor(
    public sim: Sim,
    public me: PlayerId,
    private emit: (m: NetMsg) => void,
  ) {
    for (let t = 0; t < INPUT_DELAY; t++) this.localIn[t] = null;
    this.resendHb(true);
  }

  /** Heartbeats are re-sent so one dropped packet cannot freeze the countdown. */
  resendHb(force = false) {
    const now = performance.now();
    if (!force && now - this.lastHbAt < 150) return;
    this.lastHbAt = now;
    this.emit({ t: 'hb', through: this.finalizedLocal });
  }

  schedule(cmd: Cmd) {
    let tick = Math.max(this.sim.tick + INPUT_DELAY, this.finalizedLocal + 1);
    while (this.localIn[tick]) tick++;
    this.localIn[tick] = cmd;
    this.emit({ t: 'in', tick, cmd });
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
      if (m.tick >= this.sim.tick) this.remoteIn[m.tick] = m.cmd;
      return;
    }
    if (m.t === 'hb') {
      for (let t = this.remoteThrough + 1; t <= m.through; t++) {
        if (this.remoteIn[t] === undefined) this.remoteIn[t] = null;
      }
      this.remoteThrough = Math.max(this.remoteThrough, m.through);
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

  update(dt: number): { events: GameEvent[]; waiting: boolean } {
    if (this.sim.phase === 'end') {
      if (!this.ended) {
        this.ended = true;
        const through = this.sim.tick + INPUT_DELAY + 40;
        this.finalizedLocal = Math.max(this.finalizedLocal, through);
        this.emit({ t: 'hb', through: this.finalizedLocal });
      }
      return { events: [], waiting: false };
    }
    this.acc += dt;
    const events: GameEvent[] = [];
    let steps = 0;
    let waiting = false;
    if (this.sim.tick > this.remoteThrough) {
      waiting = true;
      this.resendHb();
    }
    while (this.acc >= 0.05 && steps < 6) {
      const n = this.sim.tick;
      if (n > this.remoteThrough) {
        waiting = true;
        this.resendHb();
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
      if (fin > this.finalizedLocal) {
        this.finalizedLocal = fin;
        this.emit({ t: 'hb', through: fin });
      }
      this.hashes.set(this.sim.tick, this.sim.hash());
      if (this.sim.tick % 10 === 0) {
        this.emit({ t: 'hash', tick: this.sim.tick, h: this.hashes.get(this.sim.tick)! });
      }
      this.compare(this.sim.tick);
    }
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
    this.acc = 0;
    this.hashes.clear();
  }
}
