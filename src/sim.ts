import { CARDS, MERGE_RADIUS, playCost, statFor, towerGift, type CardId } from './cards';
import {
  ARENA_H,
  ARENA_W,
  KING_DMG,
  KING_HP,
  KING_PERIOD,
  KING_RANGE,
  L_OFFSETS,
  LANE_X,
  PRINCESS_DMG,
  PRINCESS_HP,
  PRINCESS_PERIOD,
  PRINCESS_RANGE,
  RIVER_Y0,
  RIVER_Y1,
  TOWER_SPOTS,
  cellCenter,
  cellOf,
  clamp,
  inArena,
  isLegalDrop,
  ownHalf,
  type PlayerId,
  type TowerKind,
} from './world';

export const DT = 0.05;
export const ELIXIR_MAX = 10;
export const ELIXIR_START = 6;
export const ELIXIR_REGEN = 1 / 2.1;
export const REG_TIME = 180;
export const OT_TIME = 120;
export const MATCH_COUNTDOWN = 3;

export interface CardInst {
  card: CardId;
  tier: 1 | 2;
  uid: number;
}

export interface Unit {
  uid: number;
  owner: PlayerId;
  card: CardId;
  tier: 1 | 2;
  x: number;
  y: number;
  px: number;
  py: number;
  hp: number;
  maxHp: number;
  dmg: number;
  range: number;
  speed: number;
  radius: number;
  period: number;
  cd: number;
  stun: number;
  hitFlash: number;
  alive: boolean;
  deadT: number;
  hopT: number;
  hopSx: number;
  hopSy: number;
  hopTx: number;
  hopTy: number;
  hopCd: number;
  charging: boolean;
  chargeDist: number;
  chargeHit: number[];
  combo: number;
  comboWait: number;
  special: number;
  attackAnim: number;
  facing: number;
  aimX: number;
  aimY: number;
  yoink: number;
  haste: number;
  slow: number;
}

export interface Tower {
  uid: number;
  owner: PlayerId;
  kind: TowerKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  dmg: number;
  range: number;
  period: number;
  cd: number;
  awake: boolean;
  alive: boolean;
  hitFlash: number;
  garrison: CardId | '';
  garrisonLeft: number;
  enchant: CardId | '';
  enchantLeft: number;
}

export interface Proj {
  uid: number;
  owner: PlayerId;
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  dmg: number;
  kind: 'arrow' | 'bolt' | 'case';
  target: number;
  tx: number;
  ty: number;
  age: number;
  land: number;
  gravity: number;
  splash: number;
  alive: boolean;
  slow: number;
  stun: number;
  heal: number;
  haste: number;
}

export interface Spell {
  uid: number;
  owner: PlayerId;
  x: number;
  y: number;
  r: number;
  dmg: number;
  delay: number;
  age: number;
  done: boolean;
  tier: 1 | 2;
  refund: number;
  card: CardId;
}

export type Cmd =
  | { type: 'deploy'; hand: number; x: number; y: number }
  | { type: 'mergeHand'; from: number; to: number };

export interface OwnedCmd {
  owner: PlayerId;
  cmd: Cmd;
}

export type GameEvent =
  | { t: 'deploy'; owner: PlayerId; card: CardId; x: number; y: number; tier: 1 | 2 }
  | { t: 'death'; owner: PlayerId; card: CardId; x: number; y: number }
  | { t: 'tower'; owner: PlayerId; kind: TowerKind; x: number; y: number }
  | { t: 'meteor'; x: number; y: number; tier: 1 | 2; card: CardId }
  | { t: 'merge'; x: number; y: number }
  | { t: 'stun'; x: number; y: number; text: string }
  | { t: 'quip'; x: number; y: number; text: string }
  | { t: 'phase'; phase: 'start' | 'ot' | 'end' }
  | { t: 'towerHit'; x: number; y: number; owner: PlayerId }
  | { t: 'yoink'; x: number; y: number };

export type Phase = 'countdown' | 'reg' | 'ot' | 'end';

type Decide = (sim: Sim, player: PlayerId) => Cmd | null;

function q(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export class Sim {
  static decide: Decide = () => null;

  tick = 0;
  rng: number;
  phase: Phase;
  countdown: number;
  timeLeft: number;
  winner: PlayerId | null = null;
  draw = false;
  elixir: [number, number];
  hands: [CardInst[], CardInst[]];
  queues: [CardInst[], CardInst[]];
  units: Unit[] = [];
  towers: Tower[] = [];
  projectiles: Proj[] = [];
  spells: Spell[] = [];
  aiPlayers: PlayerId[];
  aiCd: [number, number] = [0.35, 0.7];
  favLane: [0 | 1, 0 | 1];
  nextUid = 1;
  events: GameEvent[] = [];

  constructor(
    seed: number,
    deck0: CardId[],
    deck1: CardId[],
    aiPlayers: PlayerId[] = [],
    countdown = MATCH_COUNTDOWN,
  ) {
    this.rng = seed >>> 0 || 1;
    this.aiPlayers = aiPlayers;
    this.favLane = [(seed & 1) === 0 ? 0 : 1, (seed & 2) === 0 ? 0 : 1];
    this.countdown = countdown;
    this.phase = countdown <= 0 ? 'reg' : 'countdown';
    this.timeLeft = REG_TIME;
    this.elixir = [ELIXIR_START, ELIXIR_START];
    this.hands = [
      [null, null, null, null],
      [null, null, null, null],
    ] as unknown as [CardInst[], CardInst[]];
    this.queues = [[], []];
    this.deal(0, deck0);
    this.deal(1, deck1);
    this.towers = TOWER_SPOTS.map((s) => {
      const king = s.kind === 'king';
      const hp = king ? KING_HP : PRINCESS_HP;
      return {
        uid: this.alloc(),
        owner: s.owner,
        kind: s.kind,
        x: s.x,
        y: s.y,
        hp,
        maxHp: hp,
        dmg: king ? KING_DMG : PRINCESS_DMG,
        range: king ? KING_RANGE : PRINCESS_RANGE,
        period: king ? KING_PERIOD : PRINCESS_PERIOD,
        cd: 0.4,
        awake: !king,
        alive: true,
        hitFlash: 0,
        garrison: '',
        garrisonLeft: 0,
        enchant: '',
        enchantLeft: 0,
      };
    });
  }

  alloc(): number {
    return this.nextUid++;
  }

  rand(): number {
    let a = this.rng | 0;
    a = (a + 0x6d2b79f5) | 0;
    this.rng = a >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private deal(owner: PlayerId, deck: CardId[]) {
    const bag: CardInst[] = deck.map((card) => ({ card, tier: 1 as const, uid: this.alloc() }));
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      const tmp = bag[i];
      bag[i] = bag[j];
      bag[j] = tmp;
    }
    this.hands[owner] = [bag[0], bag[1], bag[2], bag[3]];
    this.queues[owner] = bag.slice(4);
  }

  handIndex(owner: PlayerId, card: CardId): number {
    return this.hands[owner].findIndex((c) => c.card === card);
  }

  crowns(owner: PlayerId): number {
    let n = 0;
    for (const t of this.towers) {
      if (t.owner !== owner && t.kind === 'princess' && !t.alive) n++;
    }
    return n;
  }

  step(cmds: OwnedCmd[]): GameEvent[] {
    this.events = [];
    const ordered = cmds.slice().sort((a, b) => a.owner - b.owner);
    for (const c of ordered) this.apply(c.owner, c.cmd);

    if (this.phase === 'countdown' || this.phase === 'reg' || this.phase === 'ot') {
      for (const p of this.aiPlayers) {
        this.aiCd[p] -= DT;
        if (this.aiCd[p] <= 0) {
          this.aiCd[p] = 0.7;
          const cmd = Sim.decide(this, p);
          if (cmd) this.apply(p, cmd);
        }
      }
    }

    if (this.phase === 'countdown') {
      this.countdown = q(this.countdown - DT);
      if (this.countdown <= 0) {
        this.countdown = 0;
        this.phase = 'reg';
        this.events.push({ t: 'phase', phase: 'start' });
      }
    } else if (this.phase === 'reg' || this.phase === 'ot') {
      const regen = this.phase === 'ot' ? ELIXIR_REGEN * 2 : ELIXIR_REGEN;
      this.elixir[0] = q(Math.min(ELIXIR_MAX, this.elixir[0] + regen * DT));
      this.elixir[1] = q(Math.min(ELIXIR_MAX, this.elixir[1] + regen * DT));
      this.timeLeft = q(this.timeLeft - DT);
      this.updateSpells();
      this.updateUnits();
      this.updateProjectiles();
      this.updateTowers();
      this.separate();
      this.cleanup();
      if (this.phase === 'reg' && this.timeLeft <= 0) this.onRegulationEnd();
      else if (this.phase === 'ot' && this.timeLeft <= 0) this.onOvertimeEnd();
    } else {
      this.decayCorpses();
    }

    this.tick++;
    return this.events;
  }

  private apply(owner: PlayerId, cmd: Cmd) {
    if (this.phase === 'countdown' || this.phase === 'end') return;
    if (cmd.type === 'mergeHand') {
      this.mergeHand(owner, cmd.from, cmd.to);
      return;
    }
    const hand = this.hands[owner];
    if (cmd.hand < 0 || cmd.hand > 3) return;
    const inst = hand[cmd.hand];
    if (!inst) return;
    const def = CARDS[inst.card];
    const spell = spellOf(inst.card);
    const home = this.ownTowerAt(owner, cmd.x, cmd.y);
    if (home) {
      this.empower(owner, inst, cmd.hand, home);
      return;
    }
    const merge = spell ? null : this.findMerge(owner, inst, cmd.x, cmd.y);
    const cost = playCost(inst.card, !!merge);
    if (this.elixir[owner] < cost) return;

    if (spell) {
      if (!inArena(cmd.x, cmd.y, 14)) return;
      this.elixir[owner] = q(this.elixir[owner] - cost);
      const tier = inst.tier;
      this.cycle(owner, cmd.hand);
      const scale = tier === 2 ? 1.28 : 1;
      this.spells.push({
        uid: this.alloc(),
        owner,
        x: q(cmd.x),
        y: q(cmd.y),
        r: spell.radius * scale,
        dmg: Math.round(def.dmg * (tier === 2 ? 1.45 : 1)),
        delay: spell.delay,
        age: 0,
        done: false,
        tier,
        refund: spell.refund,
        card: inst.card,
      });
      this.events.push({ t: 'deploy', owner, card: inst.card, x: cmd.x, y: cmd.y, tier });
      this.events.push({
        t: 'quip',
        x: cmd.x,
        y: cmd.y,
        text: def.quips[Math.floor(this.rand() * def.quips.length)],
      });
      return;
    }

    if (merge) {
      this.elixir[owner] = q(this.elixir[owner] - cost);
      this.cycle(owner, cmd.hand);
      this.upgrade(merge);
      this.events.push({ t: 'merge', x: merge.x, y: merge.y });
      this.events.push({ t: 'quip', x: merge.x, y: merge.y - 20, text: 'Double pea!' });
      return;
    }

    if (!isLegalDrop(owner, inst.card, cmd.x, cmd.y)) return;
    if (this.countUnits(owner) >= 16) return;
    this.elixir[owner] = q(this.elixir[owner] - cost);
    const played = inst;
    this.cycle(owner, cmd.hand);
    this.spawn(owner, played, cmd.x, cmd.y);
    this.events.push({
      t: 'deploy',
      owner,
      card: played.card,
      x: cmd.x,
      y: cmd.y,
      tier: played.tier,
    });
    this.events.push({
      t: 'quip',
      x: cmd.x,
      y: cmd.y - 18,
      text: CARDS[played.card].quips[Math.floor(this.rand() * CARDS[played.card].quips.length)],
    });
  }

  private countUnits(owner: PlayerId): number {
    let n = 0;
    for (const u of this.units) if (u.alive && u.owner === owner) n++;
    return n;
  }

  private findMerge(owner: PlayerId, inst: CardInst, x: number, y: number): Unit | null {
    if (inst.tier !== 1) return null;
    if (!ownHalf(owner, y)) return null;
    let best: Unit | null = null;
    let bestD = MERGE_RADIUS * MERGE_RADIUS;
    for (const u of this.units) {
      if (!u.alive || u.owner !== owner || u.tier !== 1 || u.card !== inst.card) continue;
      const dx = u.x - x;
      const dy = u.y - y;
      const d = dx * dx + dy * dy;
      if (d <= bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  private upgrade(u: Unit) {
    const s = statFor(u.card, 2);
    u.tier = 2;
    u.maxHp = s.hp;
    u.hp = s.hp;
    u.dmg = s.dmg;
    u.range = s.range;
    u.speed = s.speed;
    u.radius = s.radius;
    u.period = s.period;
  }

  private cycle(owner: PlayerId, handIndex: number) {
    const hand = this.hands[owner];
    const played = hand[handIndex];
    const queue = this.queues[owner];
    if (queue.length) {
      hand[handIndex] = queue.shift()!;
      queue.push({ card: played.card, tier: 1, uid: this.alloc() });
    } else {
      hand[handIndex] = { card: played.card, tier: 1, uid: this.alloc() };
    }
  }

  private mergeHand(owner: PlayerId, from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from > 3 || to > 3) return;
    const hand = this.hands[owner];
    const a = hand[from];
    const b = hand[to];
    const queue = this.queues[owner];
    if (!a || !b || !queue.length) return;
    if (a.card !== b.card || a.tier !== 1 || b.tier !== 1) return;
    b.tier = 2;
    hand[from] = queue.shift()!;
    this.events.push({ t: 'merge', x: 0, y: 0 });
  }

  private ownTowerAt(owner: PlayerId, x: number, y: number): Tower | null {
    let best: Tower | null = null;
    let bestD = 38 * 38;
    for (const t of this.towers) {
      if (!t.alive || t.owner !== owner) continue;
      const d = (t.x - x) ** 2 + (t.y - y) ** 2;
      if (d <= bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  private empower(owner: PlayerId, inst: CardInst, hand: number, tower: Tower) {
    const cost = playCost(inst.card, false);
    if (this.elixir[owner] < cost) return;
    this.elixir[owner] = q(this.elixir[owner] - cost);
    const gift = towerGift(inst.card);
    if (CARDS[inst.card].kind === 'spell') {
      tower.enchant = inst.card;
      tower.enchantLeft = gift.seconds;
    } else {
      tower.garrison = inst.card;
      tower.garrisonLeft = gift.seconds;
    }
    this.cycle(owner, hand);
    this.events.push({ t: 'deploy', owner, card: inst.card, x: tower.x, y: tower.y, tier: inst.tier });
    this.events.push({
      t: 'quip',
      x: tower.x,
      y: tower.y - 28,
      text: CARDS[inst.card].kind === 'spell' ? 'Tower enchanted!' : 'Tower garrisoned!',
    });
  }

  private spawn(owner: PlayerId, inst: CardInst, x: number, y: number) {
    const count = inst.card === 'podlings' || inst.card === 'berry' ? 3 : 1;
    const offs = count === 3 ? [[-16, 8], [16, 8], [0, -12]] : [[0, 0]];
    for (let i = 0; i < count; i++) {
      if (this.countUnits(owner) >= 16) break;
      const s = statFor(inst.card, inst.tier);
      const px = clamp(x + offs[i][0], 20, ARENA_W - 20);
      const py = clamp(y + offs[i][1], 20, ARENA_H - 20);
      const u: Unit = {
        uid: this.alloc(),
        owner,
        card: inst.card,
        tier: inst.tier,
        x: q(px),
        y: q(py),
        px: q(px),
        py: q(py),
        hp: s.hp,
        maxHp: s.hp,
        dmg: s.dmg,
        range: s.range,
        speed: s.speed,
        radius: s.radius,
        period: s.period,
        cd: 0.25,
        stun: 0,
        hitFlash: 0,
        alive: true,
        deadT: 0,
        hopT: 0,
        hopSx: px,
        hopSy: py,
        hopTx: px,
        hopTy: py,
        hopCd: 0.35,
        charging: inst.card === 'rook',
        chargeDist: 0,
        chargeHit: [],
        combo: 0,
        comboWait: 0,
        special: 0,
        attackAnim: 0,
        facing: 1,
        aimX: px,
        aimY: py,
        yoink: 0,
        haste: 0,
        slow: 0,
      };
      this.units.push(u);
    }
  }

  private updateSpells() {
    for (const s of this.spells) {
      s.age = q(s.age + DT);
      if (!s.done && s.age > 0.28 && s.age < s.delay) this.fleeSpell(s);
      if (!s.done && s.age >= s.delay) {
        s.done = true;
        this.detonate(s);
      }
    }
    this.spells = this.spells.filter((s) => s.age < s.delay + 0.45);
  }

  private insideTelegraph(u: Unit): boolean {
    for (const s of this.spells) {
      if (s.done || s.age < 0.28) continue;
      if (Math.hypot(u.x - s.x, u.y - s.y) <= s.r) return true;
    }
    return false;
  }

  private fleeSpell(s: Spell) {
    for (const u of this.units) {
      if (!u.alive || u.charging || u.speed <= 0) continue;
      const dx = u.x - s.x;
      const dy = u.y - s.y;
      let d = Math.hypot(dx, dy);
      if (d > s.r || d < 0.001) continue;
      if (d < 8) {
        d = 8;
      }
      const slow = u.card === 'tank' || u.card === 'rook' ? 0.45 : 1;
      const flee = 48 * slow;
      u.x = q(clamp(u.x + (dx / d) * flee * DT, u.radius, ARENA_W - u.radius));
      u.y = q(clamp(u.y + (dy / d) * flee * DT, u.radius, ARENA_H - u.radius));
    }
  }

  private detonate(s: Spell) {
    const heal = s.card === 'glaze';
    const snare = s.card === 'snare';
    const pollen = s.card === 'pollen';
    for (const u of this.units) {
      if (!u.alive) continue;
      const dx = u.x - s.x;
      const dy = u.y - s.y;
      const d = Math.hypot(dx, dy);
      if (d > s.r) continue;
      const friend = u.owner === s.owner;
      if (heal) {
        if (friend) u.hp = q(Math.min(u.maxHp, u.hp + (s.tier === 2 ? 100 : 70)));
        continue;
      }
      if (pollen && friend) {
        u.haste = Math.max(u.haste, 2.2);
        continue;
      }
      if ((snare || pollen) && friend) continue;
      if (snare || pollen) u.slow = Math.max(u.slow, snare ? 2.4 : 1.6);
      const fall = 1 - (d / s.r) * 0.4;
      if (s.dmg > 0) this.hurtUnit(u, s.dmg * fall);
      if (d > 1 && s.dmg > 0 && u.speed > 0) {
        u.x = q(clamp(u.x + (dx / d) * 20, u.radius, ARENA_W - u.radius));
        u.y = q(clamp(u.y + (dy / d) * 14, u.radius, ARENA_H - u.radius));
      }
    }
    for (const t of this.towers) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - s.x, t.y - s.y);
      if (d > s.r + 10) continue;
      this.hurtTower(t, s.dmg * 0.55);
    }
    if (s.refund) this.elixir[s.owner] = q(Math.min(ELIXIR_MAX, this.elixir[s.owner] + s.refund));
    this.events.push({ t: 'meteor', x: s.x, y: s.y, tier: s.tier, card: s.card });
  }

  private updateUnits() {
    for (const u of this.units) {
      u.px = u.x;
      u.py = u.y;
      u.hitFlash = Math.max(0, u.hitFlash - DT);
      u.attackAnim = Math.max(0, u.attackAnim - DT);
      if (!u.alive) {
        u.deadT = q(u.deadT + DT);
        continue;
      }
      if (u.stun > 0) {
        u.stun = q(u.stun - DT);
        continue;
      }
      if (u.cd > 0) u.cd = q(u.cd - DT);
      if (u.comboWait > 0) u.comboWait = q(u.comboWait - DT);
      if (u.hopCd > 0) u.hopCd = q(u.hopCd - DT);
      if (u.haste > 0) u.haste = q(Math.max(0, u.haste - DT));
      if (u.slow > 0) u.slow = q(Math.max(0, u.slow - DT));
      if (u.card === 'clerk') this.clerkPulse(u);
      if (u.card === 'whistle') this.whistle(u);
      if (u.card === 'thorn') this.thornPulse(u);
      if (u.card === 'box') this.boxMend(u);
      if (u.card !== 'rook' && this.insideTelegraph(u)) continue;
      if (u.card === 'rook' && u.charging) this.chargeRook(u);
      else if (u.card === 'knight' || u.card === 'jester') this.updateKnight(u);
      else if (u.card === 'queen') this.updateQueen(u);
      else if (u.card === 'bishop') this.updateBishop(u);
      else if (u.card === 'pawn') this.updatePawn(u);
      else this.updateWalker(u);
      u.x = q(clamp(u.x, u.radius, ARENA_W - u.radius));
      u.y = q(clamp(u.y, u.radius, ARENA_H - u.radius));
    }
  }

  private clerkPulse(u: Unit) {
    u.special = q(u.special + DT);
    if (u.special < 5.6) return;
    u.special = 0;
    let hits = 0;
    for (const o of this.units) {
      if (!o.alive || o.owner === u.owner) continue;
      if (Math.hypot(o.x - u.x, o.y - u.y) <= 78) {
        o.stun = Math.max(o.stun, 1.1);
        hits++;
      }
    }
    if (hits) {
      this.events.push({ t: 'stun', x: u.x, y: u.y, text: 'PRE-ORDER?!' });
    }
  }

  private chargeRook(u: Unit) {
    const dir = u.owner === 0 ? -1 : 1;
    const speed = 128;
    const ahead = u.y + dir * 24;
    const wetAhead = ahead < RIVER_Y1 && ahead > RIVER_Y0;
    const offBridge = Math.min(Math.abs(u.x - LANE_X[0]), Math.abs(u.x - LANE_X[1])) > 18;
    if ((wetAhead || (u.y > RIVER_Y1 && ahead < RIVER_Y0) || (u.y < RIVER_Y0 && ahead > RIVER_Y1)) && offBridge) {
      const lane = Math.abs(u.x - LANE_X[0]) <= Math.abs(u.x - LANE_X[1]) ? LANE_X[0] : LANE_X[1];
      u.x = q(u.x + Math.sign(lane - u.x) * Math.min(48 * DT, Math.abs(lane - u.x)));
    }
    u.y = q(u.y + dir * speed * DT);
    u.chargeDist += speed * DT;
    u.aimX = u.x;
    u.aimY = u.y + dir * 20;
    for (const o of this.units) {
      if (!o.alive || o.owner === u.owner) continue;
      if (u.chargeHit.includes(o.uid)) continue;
      if (Math.hypot(o.x - u.x, o.y - u.y) <= u.radius + o.radius + 4) {
        u.chargeHit.push(o.uid);
        this.hurtUnit(o, Math.round(u.dmg * 0.7));
        o.x = q(clamp(o.x + (o.x >= u.x ? 16 : -16), o.radius, ARENA_W - o.radius));
      }
    }
    let hitTower = false;
    for (const t of this.towers) {
      if (!t.alive || t.owner === u.owner) continue;
      if (Math.hypot(t.x - u.x, t.y - u.y) <= 36) {
        if (!u.chargeHit.includes(t.uid)) {
          u.chargeHit.push(t.uid);
          this.hurtTower(t, u.dmg);
        }
        hitTower = true;
      }
    }
    const edge = u.owner === 0 ? u.y <= 30 : u.y >= ARENA_H - 30;
    if (hitTower || edge || u.chargeDist > 460) u.charging = false;
  }

  private updateKnight(u: Unit) {
    if (u.hopT > 0) {
      u.hopT = q(u.hopT - DT);
      const dur = 0.32;
      const p = 1 - Math.max(0, u.hopT) / dur;
      u.x = q(u.hopSx + (u.hopTx - u.hopSx) * p);
      u.y = q(u.hopSy + (u.hopTy - u.hopSy) * p);
      if (u.hopT <= 0) {
        u.x = u.hopTx;
        u.y = u.hopTy;
      }
      return;
    }
    const foe = this.nearestEnemy(u, 150);
    if (foe && this.tryHitUnit(u, foe)) return;
    const tower = this.pickTower(u);
    if (tower && Math.hypot(tower.x - u.x, tower.y - u.y) <= u.range + 8) {
      this.strikeTower(u, tower);
      return;
    }
    const goal = foe ?? tower;
    if (!goal) return;
    if (u.hopCd <= 0) {
      const from = cellOf(u.x, u.y);
      let best: { x: number; y: number } | null = null;
      let bestD = Math.hypot(goal.x - u.x, goal.y - u.y);
      for (const [dc, dr] of L_OFFSETS) {
        const c = from.c + dc;
        const r = from.r + dr;
        if (c < 0 || r < 0 || c > 7 || r > 11) continue;
        const p = cellCenter(c, r);
        const d = Math.hypot(goal.x - p.x, goal.y - p.y);
        if (d < bestD - 8) {
          bestD = d;
          best = p;
        }
      }
      u.hopCd = u.card === 'jester' ? 0.7 : 0.85;
      if (u.card === 'jester' && best && this.rand() < 0.4) {
        const options: { x: number; y: number }[] = [];
        for (const [dc, dr] of L_OFFSETS) {
          const c = from.c + dc;
          const r = from.r + dr;
          if (c < 0 || r < 0 || c > 7 || r > 11) continue;
          options.push(cellCenter(c, r));
        }
        if (options.length) best = options[Math.floor(this.rand() * options.length)];
      }
      if (best) {
        u.hopT = 0.32;
        u.hopSx = u.x;
        u.hopSy = u.y;
        u.hopTx = best.x;
        u.hopTy = best.y;
        u.facing = best.x >= u.x ? 1 : -1;
        return;
      }
    }
    this.moveToward(u, goal.x, goal.y, u.speed * 0.55);
  }

  private updateBishop(u: Unit) {
    const foe = this.nearestEnemy(u, u.range);
    if (foe && this.tryHitUnit(u, foe)) {
      const dir = u.owner === 0 ? -1 : 1;
      const side = foe.x >= u.x ? -1 : 1;
      u.x = q(u.x + side * u.speed * 0.35 * DT);
      u.y = q(u.y + dir * u.speed * 0.35 * DT);
      return;
    }
    const far = this.nearestEnemy(u, 220) ?? this.pickTower(u);
    if (!far) return;
    if (this.isTower(far) && Math.hypot(far.x - u.x, far.y - u.y) <= u.range) {
      this.strikeTower(u, far);
      return;
    }
    this.moveToward(u, far.x, far.y, u.speed * 0.82);
  }

  private updateQueen(u: Unit) {
    const foe = this.nearestEnemy(u, u.range);
    if (foe && this.tryHitUnit(u, foe)) return;
    const goal = this.nearestEnemy(u, 240) ?? this.pickTower(u);
    if (!goal) return;
    if (this.isTower(goal) && Math.hypot(goal.x - u.x, goal.y - u.y) <= u.range) {
      this.strikeTower(u, goal);
      return;
    }
    this.moveToward(u, goal.x, goal.y, u.speed);
  }

  private updatePawn(u: Unit) {
    const foe = this.nearestEnemy(u, u.range + 8);
    const forward = u.owner === 0 ? -1 : 1;
    if (foe && Math.sign(foe.y - u.y) === forward && this.tryHitUnit(u, foe)) return;
    this.moveToward(u, u.x, u.y + forward * 120, u.speed);
  }

  private splashNear(u: Unit, foe: Unit, dmg: number) {
    for (const o of this.units) {
      if (!o.alive || o.uid === foe.uid) continue;
      if (Math.hypot(o.x - foe.x, o.y - foe.y) <= 42) this.hurtUnit(o, dmg);
    }
  }

  private mendFriends(u: Unit) {
    for (const o of this.units) {
      if (!o.alive || o.owner !== u.owner || o.uid === u.uid) continue;
      if (Math.hypot(o.x - u.x, o.y - u.y) <= 56) o.hp = q(Math.min(o.maxHp, o.hp + 10));
    }
  }

  private thornPulse(u: Unit) {
    u.special = q(u.special + DT);
    if (u.special < 1.2) return;
    u.special = 0;
    for (const o of this.units) {
      if (!o.alive || o.owner === u.owner) continue;
      if (Math.hypot(o.x - u.x, o.y - u.y) <= 70) this.hurtUnit(o, 8);
    }
  }

  private boxMend(u: Unit) {
    u.special = q(u.special + DT);
    if (u.special < 2) return;
    u.special = 0;
    this.mendFriends(u);
  }

  private whistle(u: Unit) {
    u.special = q(u.special + DT);
    if (u.special < 3.2) return;
    u.special = 0;
    for (const o of this.units) {
      if (!o.alive || o.owner !== u.owner) continue;
      if (Math.hypot(o.x - u.x, o.y - u.y) <= 78) o.haste = 1.4;
    }
  }

  private updateWalker(u: Unit) {
    const siege = u.card === 'catapult' || u.card === 'tomato' || u.card === 'rook';
    const ranged =
      u.card === 'archer' || u.card === 'clerk' || u.card === 'catapult' || u.card === 'queen' || u.card === 'turret' || u.card === 'tomato';
    const foe = this.nearestEnemy(u, siege ? 26 : ranged ? u.range : 136);
    if (foe && Math.hypot(foe.x - u.x, foe.y - u.y) <= u.range) {
      if (ranged && Math.hypot(foe.x - u.x, foe.y - u.y) < 42) {
        const back = u.owner === 0 ? 1 : -1;
        u.y = q(u.y + back * u.speed * DT);
      }
      this.tryHitUnit(u, foe);
      return;
    }
    const tower = this.pickTower(u);
    if (!tower) return;
    if (Math.hypot(tower.x - u.x, tower.y - u.y) <= u.range + 6) {
      this.strikeTower(u, tower);
      return;
    }
    this.moveToward(u, tower.x, tower.y, u.speed);
  }

  /** Cross the river on a bridge, and slide around bodies instead of stacking. */
  private moveToward(u: Unit, x: number, y: number, speed: number) {
    if (speed <= 0) return;
    const via = this.viaBridge(u.x, u.y, x, y);
    const dx = via.x - u.x;
    const dy = via.y - u.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) return;
    u.facing = dx >= 0 ? 1 : -1;
    const pace = (u.haste > 0 ? speed * 1.35 : speed) * (u.slow > 0 ? 0.5 : 1);
    let nx = u.x + (dx / d) * pace * DT;
    let ny = u.y + (dy / d) * pace * DT;
    if (this.bodyBlocks(u, nx, ny)) {
      const px = -dy / d;
      const py = dx / d;
      const leftX = nx + px * 16;
      const leftY = ny + py * 16;
      const rightX = nx - px * 16;
      const rightY = ny - py * 16;
      const leftD = (leftX - x) ** 2 + (leftY - y) ** 2;
      const rightD = (rightX - x) ** 2 + (rightY - y) ** 2;
      const useLeft = leftD <= rightD;
      const sx = useLeft ? leftX : rightX;
      const sy = useLeft ? leftY : rightY;
      if (!this.bodyBlocks(u, sx, sy)) {
        nx = sx;
        ny = sy;
      }
    }
    u.x = q(clamp(nx, u.radius, ARENA_W - u.radius));
    u.y = q(clamp(ny, u.radius, ARENA_H - u.radius));
  }

  private viaBridge(x0: number, y0: number, x1: number, y1: number): { x: number; y: number } {
    const north = (y: number) => y < RIVER_Y0;
    const south = (y: number) => y > RIVER_Y1;
    const wet = (y: number) => y >= RIVER_Y0 && y <= RIVER_Y1;
    const crosses = (north(y0) && south(y1)) || (south(y0) && north(y1)) || wet(y0) || wet(y1);
    if (!crosses) return { x: x1, y: y1 };
    const lane = Math.abs(x0 - LANE_X[0]) <= Math.abs(x0 - LANE_X[1]) ? LANE_X[0] : LANE_X[1];
    if (wet(y0)) return { x: lane, y: y1 < y0 ? RIVER_Y0 - 16 : RIVER_Y1 + 16 };
    if (Math.abs(x0 - lane) > 14) return { x: lane, y: south(y0) ? RIVER_Y1 + 16 : RIVER_Y0 - 16 };
    return { x: lane, y: north(y1) || y1 < y0 ? RIVER_Y0 - 16 : RIVER_Y1 + 16 };
  }

  private bodyBlocks(u: Unit, x: number, y: number): boolean {
    for (const o of this.units) {
      if (!o.alive || o.uid === u.uid) continue;
      const min = u.radius + o.radius - 4;
      if ((o.x - x) ** 2 + (o.y - y) ** 2 < min * min) return true;
    }
    return false;
  }

  private nearestEnemy(u: Unit, rad: number): Unit | null {
    let best: Unit | null = null;
    let bestD = rad * rad;
    for (const o of this.units) {
      if (!o.alive || o.owner === u.owner) continue;
      const d = (o.x - u.x) ** 2 + (o.y - u.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  private pickTower(u: Unit): Tower | null {
    const lane = u.x < ARENA_W / 2 ? 0 : 1;
    let fallback: Tower | null = null;
    let king: Tower | null = null;
    for (const t of this.towers) {
      if (!t.alive || t.owner === u.owner) continue;
      if (t.kind === 'king') {
        king = t;
        continue;
      }
      const tLane = t.x < ARENA_W / 2 ? 0 : 1;
      if (tLane === lane) return t;
      fallback = t;
    }
    return fallback ?? king;
  }

  private isTower(v: Unit | Tower): v is Tower {
    return (v as Tower).kind === 'princess' || (v as Tower).kind === 'king';
  }

  private tryHitUnit(u: Unit, foe: Unit): boolean {
    const d = Math.hypot(foe.x - u.x, foe.y - u.y);
    if (d > u.range) return false;
    if (u.comboWait > 0 || u.cd > 0) return true;
    u.aimX = foe.x;
    u.aimY = foe.y;
    u.facing = foe.x >= u.x ? 1 : -1;
    u.attackAnim = 0.24;
    if (u.card === 'archer' || u.card === 'bishop' || u.card === 'clerk' || u.card === 'queen' || u.card === 'catapult') {
      this.fire(u, foe);
    } else {
      let dmg = u.dmg;
      this.hurtUnit(foe, dmg);
      if (u.card === 'dizzy') this.splashNear(u, foe, Math.round(dmg * 0.45));
      if (u.card === 'kinglet') this.mendFriends(u);
      if (u.card === 'stretch') {
        u.yoink++;
        if (u.yoink % 3 === 0) {
          const dx = u.x - foe.x;
          const dy = u.y - foe.y;
          const dist = Math.hypot(dx, dy) || 1;
          foe.x = q(clamp(foe.x + (dx / dist) * 42, foe.radius, ARENA_W - foe.radius));
          foe.y = q(clamp(foe.y + (dy / dist) * 24, foe.radius, ARENA_H - foe.radius));
          this.events.push({ t: 'yoink', x: foe.x, y: foe.y });
        }
      }
    }
    if (u.card === 'triblade') {
      u.combo++;
      if (u.combo >= 3) {
        u.combo = 0;
        u.comboWait = 0.48;
        u.cd = 0;
      } else u.cd = 0.16;
    } else u.cd = u.period;
    return true;
  }

  private strikeTower(u: Unit, tower: Tower) {
    if (u.comboWait > 0 || u.cd > 0) return;
    u.aimX = tower.x;
    u.aimY = tower.y;
    u.attackAnim = 0.24;
    if (u.card === 'archer' || u.card === 'bishop' || u.card === 'clerk' || u.card === 'queen' || u.card === 'catapult') {
      this.fireAt(u, tower.x, tower.y - 10, tower.uid, true);
    } else {
      this.hurtTower(tower, u.dmg);
    }
    if (u.card === 'triblade') {
      u.combo++;
      if (u.combo >= 3) {
        u.combo = 0;
        u.comboWait = 0.48;
        u.cd = 0;
      } else u.cd = 0.16;
    } else u.cd = u.period;
  }

  private fire(u: Unit, foe: Unit) {
    const lead = u.card === 'clerk' || u.card === 'catapult' ? 0.35 : 0;
    const tx = foe.x + (foe.x - foe.px) * (lead / DT);
    const ty = foe.y + (foe.y - foe.py) * (lead / DT);
    this.fireAt(u, tx, ty, foe.uid, false);
  }

  private fireAt(u: Unit, tx: number, ty: number, target: number, atTower: boolean) {
    const kind = u.card === 'clerk' || u.card === 'catapult' ? 'case' : u.card === 'bishop' || u.card === 'queen' ? 'bolt' : 'arrow';
    const dx = tx - u.x;
    const dy = ty - (u.y - 8);
    const dist = Math.hypot(dx, dy) || 1;
    if (kind === 'case') {
      const time = clamp(dist / 150, 0.35, 1.1);
      const g = 420;
      this.projectiles.push({
        uid: this.alloc(),
        owner: u.owner,
        x: u.x,
        y: u.y - 8,
        px: u.x,
        py: u.y - 8,
        vx: dx / time,
        vy: dy / time - 0.5 * g * time,
        dmg: atTower ? Math.round(u.dmg * 0.85) : u.dmg,
        kind,
        target,
        tx,
        ty,
        age: 0,
        land: time,
        gravity: g,
        splash: 30,
        alive: true,
        slow: 0,
        stun: 0,
        heal: 0,
        haste: 0,
      });
      return;
    }
    const speed = kind === 'bolt' ? 340 : 280;
    this.projectiles.push({
      uid: this.alloc(),
      owner: u.owner,
      x: u.x,
      y: u.y - 8,
      px: u.x,
      py: u.y - 8,
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      dmg: u.dmg,
      kind,
      target,
      tx,
      ty,
      age: 0,
      land: 1.6,
      gravity: 0,
      splash: 0,
      alive: true,
      slow: 0,
      stun: 0,
      heal: 0,
      haste: 0,
    });
  }

  private updateProjectiles() {
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      p.px = p.x;
      p.py = p.y;
      p.age = q(p.age + DT);
      if (p.kind !== 'case') {
        const tgt = this.units.find((u) => u.uid === p.target && u.alive);
        const tower = this.towers.find((t) => t.uid === p.target && t.alive);
        const tx = tgt ? tgt.x : tower ? tower.x : p.tx;
        const ty = tgt ? tgt.y : tower ? tower.y - 8 : p.ty;
        const dx = tx - p.x;
        const dy = ty - p.y;
        const d = Math.hypot(dx, dy);
        const speed = p.kind === 'bolt' ? 340 : 280;
        if (d < 12 || p.age > p.land) {
          this.impact(p, tx, ty);
          continue;
        }
        p.vx = (dx / d) * speed;
        p.vy = (dy / d) * speed;
        p.x = q(p.x + p.vx * DT);
        p.y = q(p.y + p.vy * DT);
      } else {
        p.vy += p.gravity * DT;
        p.x = q(p.x + p.vx * DT);
        p.y = q(p.y + p.vy * DT);
        if (p.age >= p.land || !inArena(p.x, p.y, -20)) this.impact(p, p.x, p.y);
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.alive);
  }

  private impact(p: Proj, x: number, y: number) {
    p.alive = false;
    if (p.splash > 0) {
      for (const u of this.units) {
        if (!u.alive || u.owner === p.owner) continue;
        if (Math.hypot(u.x - x, u.y - y) <= p.splash) {
          this.hurtUnit(u, p.dmg);
          if (p.slow > 0) u.slow = Math.max(u.slow, p.slow);
          if (p.stun > 0) u.stun = Math.max(u.stun, p.stun);
        }
      }
      for (const t of this.towers) {
        if (!t.alive || t.owner === p.owner) continue;
        if (Math.hypot(t.x - x, t.y - y) <= p.splash + 16) this.hurtTower(t, p.dmg);
      }
      if (p.heal > 0 || p.haste > 0) {
        const any = this.units.find((o) => o.alive);
        if (any) this.rideShot({ ...p, slow: 0, stun: 0 }, any, x, y);
      }
      return;
    }
    const u = this.units.find((o) => o.uid === p.target && o.alive);
    if (u) {
      this.hurtUnit(u, p.dmg);
      this.rideShot(p, u, x, y);
      return;
    }
    const t = this.towers.find((o) => o.uid === p.target && o.alive);
    if (t) this.hurtTower(t, p.dmg);
  }

  private updateTowers() {
    for (const t of this.towers) {
      t.hitFlash = Math.max(0, t.hitFlash - DT);
      if (!t.alive) continue;
      if (t.kind === 'king' && !t.awake) {
        const princessDead = this.towers.some((o) => o.owner === t.owner && o.kind === 'princess' && !o.alive);
        const near = this.units.some(
          (u) => u.alive && u.owner !== t.owner && Math.hypot(u.x - t.x, u.y - t.y) < 120,
        );
        if (princessDead || near || t.hp < t.maxHp) t.awake = true;
      }
      if (t.garrisonLeft > 0) {
        t.garrisonLeft = q(t.garrisonLeft - DT);
        if (t.garrisonLeft <= 0) t.garrison = '';
      }
      if (t.enchantLeft > 0) {
        t.enchantLeft = q(t.enchantLeft - DT);
        if (t.enchantLeft <= 0) t.enchant = '';
      }
      if (!t.awake) continue;
      t.cd = q(t.cd - DT);
      if (t.cd > 0) continue;
      let best: Unit | null = null;
      let bestD = t.range * t.range;
      for (const u of this.units) {
        if (!u.alive || u.owner === t.owner) continue;
        const d = (u.x - t.x) ** 2 + (u.y - t.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = u;
        }
      }
      if (!best) continue;
      const gift = this.towerShotGift(t);
      t.cd = q(t.period * gift.period);
      const dx = best.x - t.x;
      const dy = best.y - (t.y - 16);
      const dist = Math.hypot(dx, dy) || 1;
      const speed = 300;
      this.projectiles.push({
        uid: this.alloc(),
        owner: t.owner,
        x: t.x,
        y: t.y - 18,
        px: t.x,
        py: t.y - 18,
        vx: (dx / dist) * speed,
        vy: (dy / dist) * speed,
        dmg: t.dmg + gift.dmg,
        kind: 'arrow',
        target: best.uid,
        tx: best.x,
        ty: best.y,
        age: 0,
        land: 1.5,
        gravity: 0,
        splash: gift.splash,
        alive: true,
        slow: gift.slow,
        stun: gift.stun,
        heal: gift.heal,
        haste: gift.haste,
      });
    }
  }

  private towerShotGift(t: Tower) {
    const blank = { dmg: 0, slow: 0, splash: 0, heal: 0, stun: 0, haste: 0, period: 1 };
    const add = (id: CardId | '') => {
      if (!id) return;
      const g = towerGift(id);
      blank.dmg += g.dmg;
      blank.slow = Math.max(blank.slow, g.slow);
      blank.splash = Math.max(blank.splash, g.splash);
      blank.heal = Math.max(blank.heal, g.heal);
      blank.stun = Math.max(blank.stun, g.stun);
      blank.haste = Math.max(blank.haste, g.haste);
      blank.period *= g.period;
    };
    if (t.garrisonLeft > 0) add(t.garrison);
    if (t.enchantLeft > 0) add(t.enchant);
    return blank;
  }

  private rideShot(p: Proj, u: Unit, x: number, y: number) {
    if (p.slow > 0) u.slow = Math.max(u.slow, p.slow);
    if (p.stun > 0) u.stun = Math.max(u.stun, p.stun);
    if (p.heal > 0) {
      let best: Unit | null = null;
      let bestD = 70 * 70;
      for (const o of this.units) {
        if (!o.alive || o.owner !== p.owner) continue;
        const d = (o.x - x) ** 2 + (o.y - y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = o;
        }
      }
      if (best) best.hp = q(Math.min(best.maxHp, best.hp + p.heal));
    }
    if (p.haste > 0) {
      for (const o of this.units) {
        if (!o.alive || o.owner !== p.owner) continue;
        if ((o.x - x) ** 2 + (o.y - y) ** 2 <= 64 * 64) o.haste = Math.max(o.haste, p.haste);
      }
    }
  }

  private separate() {
    const list = this.units;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive || a.hopT > 0) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive || b.hopT > 0 || (a.speed <= 0 && b.speed <= 0)) continue;
        const friends = a.owner === b.owner;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = a.radius + b.radius - 2;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 < 0.01) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) * (friends ? 0.35 : 0.2);
        const nx = dx / d;
        const ny = dy / d;
        if (a.speed > 0) {
          a.x = q(clamp(a.x - nx * push, a.radius, ARENA_W - a.radius));
          a.y = q(clamp(a.y - ny * push, a.radius, ARENA_H - a.radius));
        }
        if (b.speed > 0) {
          b.x = q(clamp(b.x + nx * push, b.radius, ARENA_W - b.radius));
          b.y = q(clamp(b.y + ny * push, b.radius, ARENA_H - b.radius));
        }
      }
    }
  }

  private hurtUnit(u: Unit, dmg: number) {
    if (!u.alive) return;
    u.hp = q(u.hp - dmg);
    u.hitFlash = 0.09;
    if (u.hp <= 0) {
      u.hp = 0;
      u.alive = false;
      u.deadT = 0;
      this.events.push({ t: 'death', owner: u.owner, card: u.card, x: u.x, y: u.y });
    }
  }

  private hurtTower(t: Tower, dmg: number) {
    if (!t.alive) return;
    const armored = t.garrison === 'fence' || t.garrison === 'briar' || t.garrison === 'beetle';
    t.hp = q(t.hp - (armored && t.garrisonLeft > 0 ? dmg * 0.75 : dmg));
    t.hitFlash = 0.1;
    t.awake = true;
    this.events.push({ t: 'towerHit', x: t.x, y: t.y, owner: t.owner });
    if (t.hp <= 0) {
      t.hp = 0;
      t.alive = false;
      this.events.push({ t: 'tower', owner: t.owner, kind: t.kind, x: t.x, y: t.y });
      if (t.kind === 'king') this.finish(t.owner === 0 ? 1 : 0);
      else if (this.phase === 'ot') this.finish(t.owner === 0 ? 1 : 0);
    }
  }

  private onRegulationEnd() {
    const c0 = this.crowns(0);
    const c1 = this.crowns(1);
    if (c0 > c1) this.finish(0);
    else if (c1 > c0) this.finish(1);
    else {
      this.phase = 'ot';
      this.timeLeft = OT_TIME;
      this.events.push({ t: 'phase', phase: 'ot' });
    }
  }

  private onOvertimeEnd() {
    const h0 = this.towerSum(0);
    const h1 = this.towerSum(1);
    if (h0 > h1) this.finish(0);
    else if (h1 > h0) this.finish(1);
    else this.finish(null);
  }

  private towerSum(owner: PlayerId): number {
    let n = 0;
    for (const t of this.towers) if (t.owner === owner) n += t.hp;
    return n;
  }

  private finish(winner: PlayerId | null) {
    if (this.phase === 'end') return;
    this.phase = 'end';
    this.winner = winner;
    this.draw = winner === null;
    this.events.push({ t: 'phase', phase: 'end' });
  }

  private cleanup() {
    this.units = this.units.filter((u) => u.alive || u.deadT < 0.7);
  }

  private decayCorpses() {
    for (const u of this.units) if (!u.alive) u.deadT += DT;
    this.cleanup();
  }

  hash(): number {
    let h = 2166136261;
    const mix = (n: number) => {
      h ^= n | 0;
      h = Math.imul(h, 16777619);
    };
    mix(this.tick);
    mix(this.phase === 'countdown' ? 1 : this.phase === 'reg' ? 2 : this.phase === 'ot' ? 3 : 4);
    mix(Math.round(this.timeLeft * 10));
    mix(Math.round(this.elixir[0] * 10));
    mix(Math.round(this.elixir[1] * 10));
    mix(this.rng);
    mix(this.favLane[0]);
    mix(this.favLane[1]);
    for (const t of this.towers) {
      mix(Math.round(t.hp));
      for (const ch of t.garrison) mix(ch.charCodeAt(0));
      mix(Math.round(t.garrisonLeft * 10));
      for (const ch of t.enchant) mix(ch.charCodeAt(0));
      mix(Math.round(t.enchantLeft * 10));
    }
    for (const u of this.units) {
      mix(u.uid);
      mix(Math.round(u.x));
      mix(Math.round(u.y));
      mix(Math.round(u.hp));
      mix(u.alive ? 1 : 0);
    }
    mix(this.spells.length);
    mix(this.projectiles.length);
    for (const p of [0, 1] as const) {
      for (const c of this.hands[p]) {
        mix(c.uid);
        mix(c.tier);
      }
    }
    return h >>> 0;
  }

  toSnap(): Snap {
    return JSON.parse(
      JSON.stringify({
        tick: this.tick,
        rng: this.rng,
        phase: this.phase,
        countdown: this.countdown,
        timeLeft: this.timeLeft,
        winner: this.winner,
        draw: this.draw,
        elixir: this.elixir,
        hands: this.hands,
        queues: this.queues,
        units: this.units,
        towers: this.towers,
        projectiles: this.projectiles,
        spells: this.spells,
        aiCd: this.aiCd,
        favLane: this.favLane,
        nextUid: this.nextUid,
      }),
    );
  }

  restore(snap: Snap) {
    this.tick = snap.tick;
    this.rng = snap.rng;
    this.phase = snap.phase;
    this.countdown = snap.countdown;
    this.timeLeft = snap.timeLeft;
    this.winner = snap.winner;
    this.draw = snap.draw;
    this.elixir = snap.elixir;
    this.hands = snap.hands;
    this.queues = snap.queues;
    this.units = snap.units;
    this.towers = snap.towers;
    this.projectiles = snap.projectiles;
    this.spells = snap.spells;
    this.aiCd = snap.aiCd;
    this.favLane = snap.favLane;
    this.nextUid = snap.nextUid;
  }
}

export interface Snap {
  tick: number;
  rng: number;
  phase: Phase;
  countdown: number;
  timeLeft: number;
  winner: PlayerId | null;
  draw: boolean;
  elixir: [number, number];
  hands: [CardInst[], CardInst[]];
  queues: [CardInst[], CardInst[]];
  units: Unit[];
  towers: Tower[];
  projectiles: Proj[];
  spells: Spell[];
  aiCd: [number, number];
  favLane: [0 | 1, 0 | 1];
  nextUid: number;
}

function spellOf(id: CardId): { delay: number; radius: number; refund: number } | null {
  if (id === 'meteor') return { delay: 1.15, radius: 82, refund: 0 };
  if (id === 'butter') return { delay: 0.7, radius: 56, refund: 0 };
  if (id === 'compost') return { delay: 0.55, radius: 48, refund: 2 };
  if (id === 'snare') return { delay: 0.65, radius: 58, refund: 0 };
  if (id === 'pollen') return { delay: 0.5, radius: 66, refund: 0 };
  if (id === 'glaze') return { delay: 0.4, radius: 52, refund: 0 };
  return null;
}

export function forwardY(owner: PlayerId): number {
  return owner === 0 ? -1 : 1;
}

export { RIVER_Y0, RIVER_Y1, LANE_X };
