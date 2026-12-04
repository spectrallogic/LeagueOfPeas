import './ai';
import QRCode from 'qrcode';
import { BUILD } from './build';
import { CARDS, CARD_LIST, MERGE_RADIUS, PRESETS, STARTER_DECK, canAfford, playCost, sanitizeDeck, type CardId } from './cards';
import { textWidth } from './font';
import { AudioBus } from './audio';
import {
  ARENA,
  CONFIRM,
  DECK,
  DECK_CLIP,
  END,
  FACES,
  HELP,
  JOIN,
  LOBBY,
  MATCH,
  TITLE,
  deckScrollMax,
  faceSlot,
  VH,
  VW,
  deckCell,
  handSlot,
  hit,
} from './layout';
import { PeaLobby } from './lobby';
import { PeaLink } from './net';
import { explainPeerError, isCompleteRoom, makeRoomId, normalizeRoom, prettyCode, roomUrl } from './room';
import { render, type Bubble, type DragState, type Particle } from './render';
import {
  emptyProfile,
  exportCode,
  hydrate,
  importCode,
  isUnlocked,
  levelFor,
  levelNeeded,
  loadLocal,
  remember,
  unlockedCards,
  type Profile,
} from './save';
import { DT, Sim, type Cmd, type GameEvent } from './sim';
import { Session, type NetMsg } from './session';
import { flip, nearestLegal, type PlayerId } from './world';

const DECK_KEY = 'lop-deck';
const MUTE_KEY = 'lop-mute';

interface Drag {
  slot: number;
  x: number;
  y: number;
  moved: boolean;
}

export class Game {
  screen: 'title' | 'help' | 'deck' | 'lobby' | 'join' | 'match' = 'title';
  helpPage = 0;
  deck: CardId[];
  focus: CardId = 'soldier';
  muted: boolean;
  audio = new AudioBus();
  sim: Sim | null = null;
  session: Session | null = null;
  link: PeaLink | null = null;
  me: PlayerId = 0;
  mode: 'ai' | 'mp' = 'ai';
  acc = 0;
  localCmds: { owner: PlayerId; cmd: Cmd }[] = [];
  inbox: NetMsg[] = [];
  drag: Drag | null = null;
  dragModel: DragState | null = null;
  particles: Particle[] = [];
  bubbles: Bubble[] = [];
  shake = 0;
  toast = '';
  toastUntil = 0;
  caption = '';
  captionUntil = 0;
  captionQ: string[] = [];
  roomId = '';
  roomPretty = '';
  shareUrl = '';
  qr: HTMLImageElement | null = null;
  status = '';
  debug = '';
  confirmLeave = false;
  disconnected = false;
  rematchSelf = false;
  rematchOpp = false;
  rematchWait = false;
  inspect = '';
  inspectUntil = 0;
  joinAuto = false;
  joinFailed = false;
  oppName = 'CPU';
  deck0: CardId[] = [];
  deck1: CardId[] = [];
  last = performance.now();
  hiddenTimer = 0;
  pointer = -1;
  recent: { t: number; h: number }[] = [];
  netWait = 0;
  face: (typeof FACES)[number] = 'sprout';
  rivalFace = 'cpu';
  rivalLine = '';
  rivalUntil = 0;
  idleAt = 8;
  deckScroll = 0;
  deckDrag: { y: number; scroll: number; moved: boolean } | null = null;
  profile: Profile = emptyProfile();
  cardSheet = false;
  rewarded = false;
  private lobby: PeaLobby | null = null;
  private searchGen = 0;
  private helloTimer = 0;
  private startMsg: NetMsg | null = null;
  private startAcked = false;
  private quick = false;
  linkRole: 'host' | 'guest' | '' = '';
  linkStalled = false;
  debugOpen = false;
  private movedTick = -1;
  private movedAt = 0;
  private linkTimer = 0;

  constructor() {
    this.muted = localStorage.getItem(MUTE_KEY) === '1';
    this.audio.setMuted(this.muted);
    this.profile = loadLocal();
    try {
      this.deck = this.fitDeck(sanitizeDeck(JSON.parse(localStorage.getItem(DECK_KEY) || 'null')));
    } catch {
      this.deck = this.fitDeck(sanitizeDeck(null));
    }
    void hydrate(this.profile).then((profile) => {
      this.profile = profile;
      this.deck = this.fitDeck(this.deck);
      this.saveDeck();
    });
    this.focus = this.deck[0] ?? 'soldier';
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.session?.resendHb(true);
    });
    const saved = localStorage.getItem('lop-face');
    if (saved && (FACES as readonly string[]).includes(saved)) this.face = saved as (typeof FACES)[number];
  }

  start() {
    const loop = (t: number) => {
      const cap = this.mode === 'mp' ? 0.25 : 0.05;
      const dt = Math.min(cap, (t - this.last) / 1000);
      this.last = t;
      if (!(document.hidden && this.mode === 'ai')) this.update(dt);
      requestAnimationFrame(loop);
    };
    this.update(0);
    requestAnimationFrame(loop);
    this.hiddenTimer = window.setInterval(() => {
      if (document.hidden && this.mode === 'mp' && this.session) {
        const now = performance.now();
        const dt = Math.min(1, (now - this.last) / 1000);
        this.last = now;
        this.update(dt);
      }
    }, 100);
  }

  update(dt: number) {
    const now = performance.now() / 1000;
    if (this.session && this.sim && this.sim.phase !== 'end') {
      const hidden = document.hidden;
      const res = this.session.update(dt, hidden ? 24 : 6);
      this.consume(res.events);
      this.netWait = res.waiting ? this.netWait + dt : 0;
      // Stall is "the tick has not moved", not "a frame was waiting". A trickle of
      // heartbeats used to reset a 10s timer forever, so Retry never appeared.
      if (this.sim.tick !== this.movedTick) {
        this.movedTick = this.sim.tick;
        this.movedAt = performance.now();
        this.linkStalled = false;
        if (this.status.startsWith('Setting up') || this.status.startsWith('Link stalled') || this.status.startsWith('The other pea left')) {
          this.status = '';
        }
      } else if (performance.now() - this.movedAt > 4000) {
        this.linkStalled = true;
        if (!this.status.startsWith('The other pea left')) this.status = 'Link stalled. Tap retry.';
      } else if (this.sim.phase === 'countdown' && res.waiting) {
        this.status = 'Setting up the link';
      }
    } else if (this.sim && this.mode === 'ai' && this.sim.phase !== 'end') {
      this.netWait = 0;
      this.acc += dt;
      let guard = 0;
      while (this.acc >= DT && guard++ < 5) {
        const cmds = this.localCmds.splice(0);
        this.consume(this.sim.step(cmds));
        this.acc -= DT;
      }
    }
    this.shake *= Math.pow(0.05, dt);
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const b of this.bubbles) {
      b.life -= dt;
      b.y -= 12 * dt;
    }
    this.bubbles = this.bubbles.filter((b) => b.life > 0);
    if (this.sim && this.recent.at(-1)?.t !== this.sim.tick) {
      this.recent.push({ t: this.sim.tick, h: this.sim.hash() });
      if (this.recent.length > 40) this.recent.shift();
    }
    if (now > this.toastUntil) this.toast = '';
    if (now > this.inspectUntil) this.inspect = '';
    if (now > this.captionUntil) {
      this.caption = this.captionQ.shift() ?? '';
      if (this.caption) this.captionUntil = now + 1.35;
    }
    const nowSec = performance.now() / 1000;
    if (this.screen === 'match' && nowSec > this.rivalUntil && nowSec > this.idleAt) {
      this.sayRival(this.mode === 'ai' ? 'Is that all, sprout?' : 'Tick tock, sprout.');
      this.idleAt = nowSec + 16;
    }
    const simNow = this.sim;
    if (this.link) this.debug = this.link.debugLine();
    if (simNow?.phase === 'end' && !this.rewarded) {
      this.rewarded = true;
      this.grantXp();
    }
    const heat = simNow && simNow.phase === 'ot' ? 2 : simNow && simNow.phase === 'reg' && simNow.timeLeft < 60 ? 1 : 0;
    this.audio.setScene(this.screen === 'match' ? 'battle' : 'title', heat);
    this.publish();
  }

  draw(ctx: CanvasRenderingContext2D) {
    const sim = this.sim;
    const alpha = this.session ? Math.min(1, this.session.acc / DT) : Math.min(1, this.acc / DT);
    render(ctx, {
      now: performance.now() / 1000,
      screen: this.screen,
      muted: this.muted,
      deck: this.deck,
      focus: this.focus,
      helpPage: this.helpPage,
      sim,
      me: this.me,
      mode: this.mode,
      alpha,
      drag: this.dragModel,
      qr: this.qr,
      roomPretty: this.roomPretty,
      status: this.status,
      debug: this.debug,
      toast: this.toast,
      caption: this.caption,
      particles: this.particles,
      bubbles: this.bubbles,
      shake: this.shake,
      confirmLeave: this.confirmLeave,
      rematchWait: this.rematchWait,
      disconnected: this.disconnected,
      inspect: this.inspect,
      oppName: this.oppName,
      joinAuto: this.joinAuto,
      joinFailed: this.joinFailed,
      waiting: this.netWait > 0.45,
      linkStalled: this.linkStalled,
      deckScroll: this.deckScroll,
      face: this.face,
      rivalFace: this.mode === 'ai' ? 'cpu' : this.rivalFace,
      rivalLine: performance.now() / 1000 < this.rivalUntil ? this.rivalLine : '',
      glows: this.mergeGlows(),
      level: levelFor(this.profile.xp),
      xp: this.profile.xp,
      cardSheet: this.cardSheet,
      spendable: this.spendable(),
      build: BUILD,
      debugOpen: this.debugOpen,
      debugLines: this.debugLines(),
    });
  }

  pointerDown(x: number, y: number, id: number) {
    this.audio.unlock();
    if (this.pointer !== -1) return;
    this.pointer = id;
    if (this.screen === 'deck' && y >= DECK_CLIP.y0 && y < DECK_CLIP.y1) {
      this.deckDrag = { y, scroll: this.deckScroll, moved: false };
      return;
    }
    if (this.screen === 'match' && this.sim && !this.confirmLeave && this.sim.phase !== 'end' && !this.disconnected) {
      for (let i = 0; i < 4; i++) {
        if (hit(handSlot(i), x, y)) {
          this.drag = { slot: i, x, y, moved: false };
          return;
        }
      }
    }
  }

  pointerMove(x: number, y: number) {
    if (this.deckDrag) {
      const dy = y - this.deckDrag.y;
      if (Math.abs(dy) > 8) this.deckDrag.moved = true;
      this.deckScroll = Math.max(0, Math.min(deckScrollMax(CARD_LIST.length), this.deckDrag.scroll - dy));
      return;
    }
    if (!this.drag || !this.sim) return;
    if (Math.hypot(x - this.drag.x, y - this.drag.y) > 8) this.drag.moved = true;
    this.drag.x = x;
    this.drag.y = y;
    const card = this.sim.hands[this.me][this.drag.slot];
    const legal = this.previewLegal(card.card, card.tier, x, y);
    this.dragModel = { card: card.card, tier: card.tier, x, y, legal };
  }

  pointerUp(x: number, y: number) {
    this.pointer = -1;
    if (this.deckDrag) {
      const moved = this.deckDrag.moved;
      this.deckDrag = null;
      if (!moved) this.click(x, y);
      return;
    }
    const drag = this.drag;
    this.drag = null;
    this.dragModel = null;
    if (drag?.moved && this.sim) {
      this.drop(drag.slot, x, y);
      return;
    }
    this.click(x, y);
  }

  private click(x: number, y: number) {
    if (hit(this.screen === 'match' ? MATCH.mute : TITLE.mute, x, y) && (this.screen === 'title' || this.screen === 'match')) {
      this.toggleMute();
      return;
    }
    if (this.screen === 'title') {
      if (hit(TITLE.battle, x, y)) this.startAi();
      else if (hit(TITLE.find, x, y)) {
        this.quick = true;
        void this.findMatch();
      } else if (hit(TITLE.host, x, y)) {
        this.quick = false;
        void this.createMatch();
      }
      else if (hit(TITLE.join, x, y)) {
        this.quick = false;
        this.openJoin(false);
      }
      else if (hit(TITLE.deck, x, y)) this.screen = 'deck';
      else if (this.pickFaceAt(x, y)) return;
      else if (hit(TITLE.help, x, y)) {
        this.helpPage = 0;
        this.screen = 'help';
      } else if (hit(TITLE.mute, x, y)) this.toggleMute();
      return;
    }
    if (this.screen === 'help') {
      if (hit(HELP.next, x, y)) {
        if (this.helpPage < 3) this.helpPage++;
        else this.screen = 'title';
      } else if (hit(HELP.back, x, y)) this.screen = 'title';
      return;
    }
    if (this.screen === 'deck') {
      if (hit({ x: 240, y: 40, w: 70, h: 22 }, x, y)) {
        this.exportSave();
        return;
      }
      if (hit({ x: 312, y: 40, w: 70, h: 22 }, x, y)) {
        this.importSave();
        return;
      }
      if (this.cardSheet) {
        if (isUnlocked(this.profile.xp, this.focus) && hit({ x: 32, y: 500, w: 156, h: 36 }, x, y)) {
          this.addCopy(this.focus);
          return;
        }
        if (hit({ x: 202, y: 500, w: 156, h: 36 }, x, y)) {
          this.removeCopy(this.focus);
          return;
        }
        if (hit({ x: 16, y: 300, w: 358, h: 250 }, x, y)) return;
        this.cardSheet = false;
      }
      if (hit(DECK.back, x, y)) {
        if (this.deck.length === 8) this.screen = 'title';
        else this.ping('Pick exactly 8 peas');
        return;
      }
      PRESETS.forEach((p, i) => {
        if (hit(DECK.presets[i], x, y)) {
          if (p.deck.some((id) => !isUnlocked(this.profile.xp, id))) this.ping('Some of those are still locked');
          this.deck = this.fitDeck(p.deck);
          this.focus = this.deck[0] ?? 'soldier';
          this.saveDeck();
          this.audio.blip();
        }
      });
      if (this.pickFaceAt(x, y)) return;
      CARD_LIST.forEach((id, i) => {
        const cell = deckCell(i, this.deckScroll);
        if (cell.y < DECK_CLIP.y0 || cell.y > DECK_CLIP.y1) return;
        if (!hit(cell, x, y)) return;
        this.focus = id;
        this.cardSheet = true;
      });
      return;
    }
    if (this.screen === 'lobby') {
      if (hit(LOBBY.copy, x, y)) void this.copyLink();
      else if (hit(LOBBY.share, x, y)) void this.shareLink();
      else if (hit(LOBBY.cancel, x, y)) this.leaveToMenu();
      return;
    }
    if (this.screen === 'join') {
      if (hit(this.joinAuto ? JOIN.cancelBusy : JOIN.cancel, x, y)) this.leaveToMenu();
      else if (this.joinFailed && hit(JOIN.retry, x, y)) void this.join(this.roomId);
      return;
    }
    if (this.screen === 'match') {
      if (this.confirmLeave) {
        if (hit(CONFIRM.yes, x, y)) this.leaveToMenu();
        else if (hit(CONFIRM.no, x, y)) this.confirmLeave = false;
        return;
      }
      if (this.disconnected) {
        if (hit(END.menu, x, y)) this.leaveToMenu();
        return;
      }
      if (this.linkStalled && hit(MATCH.retry, x, y)) {
        this.retryLink();
        return;
      }
      if ((this.netWait > 0.45 || this.linkStalled) && hit(MATCH.banner, x, y)) {
        this.debugOpen = !this.debugOpen;
        return;
      }
      if (hit(MATCH.status, x, y)) {
        this.debugOpen = !this.debugOpen;
        return;
      }
      if (this.sim?.phase === 'end') {
        if (hit(END.rematch, x, y)) this.requestRematch();
        else if (hit(END.menu, x, y)) this.leaveToMenu();
        return;
      }
      if (hit(MATCH.leave, x, y)) this.confirmLeave = true;
      else if (hit(MATCH.mute, x, y)) this.toggleMute();
      else {
        for (let i = 0; i < 4; i++) {
          if (hit(handSlot(i), x, y) && this.sim) {
            const card = this.sim.hands[this.me][i];
            this.inspect = `${CARDS[card.card].name}: ${CARDS[card.card].blurb}`;
            this.inspectUntil = performance.now() / 1000 + 2.4;
          }
        }
      }
    }
  }

  private fitDeck(deck: CardId[]): CardId[] {
    const open = new Set(unlockedCards(this.profile.xp));
    const out: CardId[] = [];
    for (const id of deck) {
      if (!open.has(id)) continue;
      if (out.filter((c) => c === id).length >= 2) continue;
      out.push(id);
    }
    for (const id of STARTER_DECK) {
      if (out.length >= 8) break;
      if (out.filter((c) => c === id).length >= 2) continue;
      out.push(id);
    }
    while (out.length < 8) out.push('soldier');
    return sanitizeDeck(out.slice(0, 8));
  }

  private addCopy(id: CardId) {
    if (!isUnlocked(this.profile.xp, id)) {
      this.ping(`Unlocks at level ${levelNeeded(id)}`);
      return;
    }
    if (this.deck.filter((c) => c === id).length >= 2) {
      this.ping('Already have two');
      return;
    }
    if (this.deck.length >= 8) {
      this.ping('Deck is full');
      return;
    }
    this.deck = [...this.deck, id];
    this.saveDeck();
    this.audio.blip();
  }

  private removeCopy(id: CardId) {
    const idx = this.deck.lastIndexOf(id);
    if (idx < 0) return;
    const next = this.deck.slice();
    next.splice(idx, 1);
    this.deck = next;
    this.saveDeck();
  }

  private exportSave() {
    const code = exportCode(this.profile);
    void navigator.clipboard.writeText(code).then(
      () => this.ping('Save code copied'),
      () => this.ping('Could not copy the code'),
    );
  }

  private importSave() {
    const raw = window.prompt('Paste a PEA1 save code');
    if (!raw) return;
    const next = importCode(raw);
    if (!next) {
      this.ping('That code is not valid');
      return;
    }
    this.profile = next;
    this.deck = this.fitDeck(this.deck);
    void remember(next);
    this.saveDeck();
    this.ping(`Level ${levelFor(next.xp)} restored`);
  }

  private grantXp() {
    const sim = this.sim;
    if (!sim) return;
    let xp = 15;
    if (sim.winner === this.me) xp += 25;
    else if (sim.draw) xp += 8;
    xp += sim.crowns(this.me) * 5;
    this.profile = {
      ...this.profile,
      xp: this.profile.xp + xp,
      plays: this.profile.plays + 1,
      wins: this.profile.wins + (sim.winner === this.me ? 1 : 0),
    };
    void remember(this.profile);
    this.ping(`+${xp} XP`);
  }

  private cycleCard(id: CardId) {
    const copies = this.deck.filter((c) => c === id).length;
    const next = (copies + 1) % 3;
    const rest = this.deck.filter((c) => c !== id);
    if (rest.length + next > 8) {
      this.ping('Deck is full');
      return;
    }
    this.deck = [...rest, ...Array(next).fill(id)];
    this.saveDeck();
    this.audio.blip();
  }

  private drop(slot: number, x: number, y: number) {
    const sim = this.sim;
    if (!sim || (sim.phase !== 'reg' && sim.phase !== 'ot')) {
      this.ping('Wait for the whistle');
      return;
    }
    const card = sim.hands[this.me][slot];
    for (let i = 0; i < 4; i++) {
      if (i !== slot && hit(handSlot(i), x, y)) {
        const other = sim.hands[this.me][i];
        if (other.card === card.card && other.tier === 1 && card.tier === 1) {
          this.issue({ type: 'mergeHand', from: slot, to: i });
          this.audio.blip();
          return;
        }
      }
    }
    if (!hit(ARENA, x, y)) return;
    const local = { x: x - ARENA.x, y: y - ARENA.y };
    const simPt = flip(local.x, local.y, this.me);
    const tower = sim.towers.find(
      (t) => t.alive && t.owner === this.me && (t.x - simPt.x) ** 2 + (t.y - simPt.y) ** 2 <= 38 * 38,
    );
    if (tower) {
      if (!canAfford(this.spendable(), playCost(card.card, false))) {
        this.ping('Not enough elixir');
        return;
      }
      this.issue({ type: 'deploy', hand: slot, x: tower.x, y: tower.y });
      return;
    }
    if (CARDS[card.card].kind !== 'spell') {
      for (const u of sim.units) {
        if (!u.alive || u.owner !== this.me || u.tier !== 1 || u.card !== card.card || card.tier !== 1) continue;
        const p = flip(u.x, u.y, this.me);
        if (Math.hypot(p.x - local.x, p.y - local.y) < MERGE_RADIUS) {
          if (!canAfford(this.spendable(), playCost(card.card, true))) {
            this.ping('Not enough elixir');
            return;
          }
          this.issue({ type: 'deploy', hand: slot, x: u.x, y: u.y });
          return;
        }
      }
    }
    const spot = nearestLegal(this.me, card.card, simPt.x, simPt.y);
    if (!spot) {
      this.ping('Drop it on your half');
      return;
    }
    if (!canAfford(this.spendable(), playCost(card.card, false))) {
      this.ping('Not enough elixir');
      return;
    }
    this.issue({ type: 'deploy', hand: slot, x: spot.x, y: spot.y });
  }

  private previewLegal(card: CardId, tier: 1 | 2, x: number, y: number): boolean {
    if (!this.sim) return false;
    if (!hit(ARENA, x, y)) {
      if (tier === 1) {
        for (let i = 0; i < 4; i++) {
          if (!hit(handSlot(i), x, y)) continue;
          const other = this.sim.hands[this.me][i];
          if (other.card === card && other.tier === 1) return true;
        }
      }
      return false;
    }
    const local = { x: x - ARENA.x, y: y - ARENA.y };
    const simPt = flip(local.x, local.y, this.me);
    const tower = this.sim.towers.some(
      (t) => t.alive && t.owner === this.me && (t.x - simPt.x) ** 2 + (t.y - simPt.y) ** 2 <= 38 * 38,
    );
    if (tower) return true;
    return nearestLegal(this.me, card, simPt.x, simPt.y) !== null;
  }

  private issue(cmd: Cmd) {
    if (this.mode === 'mp' && this.session) this.session.schedule(cmd);
    else this.localCmds.push({ owner: this.me, cmd });
    this.audio.blip();
  }

  private startAi() {
    if (this.deck.length !== 8) {
      this.ping('Pick 8 peas first');
      this.screen = 'deck';
      return;
    }
    this.teardownNet();
    this.mode = 'ai';
    this.me = 0;
    this.oppName = 'CPU';
    this.disconnected = false;
    this.confirmLeave = false;
    const seed = (Math.random() * 1e9) >>> 0;
    this.deck0 = [...this.deck];
    this.deck1 = [...this.deck];
    this.rewarded = false;
    this.sim = new Sim(seed, this.deck0, this.deck1, [1], 3);
    this.session = null;
    this.acc = 0;
    this.screen = 'match';
    this.say('GET READY');
  }

  async findMatch() {
    if (this.deck.length !== 8) {
      this.ping('Pick 8 peas first');
      return;
    }
    this.teardownNet();
    const gen = ++this.searchGen;
    this.lobby?.cancel();
    const lobby = new PeaLobby();
    this.lobby = lobby;
    this.screen = 'join';
    this.joinAuto = true;
    this.joinFailed = false;
    this.roomPretty = '';
    this.status = 'Searching for a match...';
    const pair = await lobby.start((s) => {
      if (this.searchGen === gen && this.screen === 'join') this.status = s;
    });
    if (this.searchGen !== gen) return;
    this.lobby = null;
    if (!pair) {
      if (this.screen === 'join') this.leaveToMenu();
      return;
    }
    if (pair.host) {
      await this.createMatch(pair.room);
      return;
    }
    for (let i = 0; i < 4; i++) {
      if (this.searchGen !== gen) return;
      await this.join(pair.room);
      if ((this.screen as string) === 'match') return;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  async createMatch(roomId?: string) {
    if (this.deck.length !== 8) {
      this.ping('Pick 8 peas first');
      return;
    }
    this.teardownNet();
    this.linkRole = 'host';
    this.screen = 'lobby';
    this.qr = null;
    this.roomPretty = '';
    this.status = 'Asking the pea broker for a room...';
    const link = new PeaLink();
    this.link = link;
    this.wire(link);
    link.onBroker = () => {
      if (this.screen === 'lobby' && this.roomId) this.status = 'Waiting for the other pea.';
    };
    try {
      const requested = normalizeRoom(roomId || makeRoomId());
      const opened = normalizeRoom(await link.host(requested));
      if (this.link !== link) return;
      if (opened !== requested) {
        this.status = 'The broker registered a different room. Tap cancel and create again.';
        return;
      }
      this.roomId = opened;
      this.roomPretty = prettyCode(opened);
      this.shareUrl = roomUrl(opened);
      this.status = 'Waiting for the other pea.';
      const url = await QRCode.toDataURL(this.shareUrl, {
        margin: 1,
        width: 280,
        color: { dark: '#102216', light: '#e7f6ea' },
      });
      const img = new Image();
      img.src = url;
      await img.decode();
      this.qr = img;
    } catch (err) {
      this.status = err instanceof Error ? err.message : 'Could not open a room.';
    }
  }

  openJoin(auto: boolean, code = '') {
    this.teardownNet();
    this.joinAuto = auto;
    this.joinFailed = false;
    this.roomId = normalizeRoom(code);
    this.roomPretty = code ? prettyCode(this.roomId) : '';
    this.screen = 'join';
    this.status = auto ? 'Connecting to the host...' : '';
    if (auto && code) void this.join(code);
  }

  async join(raw: string) {
    const id = normalizeRoom(raw);
    if (!isCompleteRoom(id)) {
      this.joinFailed = true;
      this.joinAuto = true;
      this.status = 'Enter the five characters from the host screen. The dash is optional.';
      return;
    }
    if (this.deck.length !== 8) {
      this.ping('Pick 8 peas first');
      return;
    }
    this.roomId = id;
    this.linkRole = 'guest';
    this.roomPretty = prettyCode(id);
    this.status = 'Connecting to the host...';
    this.joinAuto = true;
    this.joinFailed = false;
    const previous = this.link;
    const link = new PeaLink();
    this.link = link;
    previous?.destroy();
    this.wire(link);
    try {
      await link.join(id);
      if (this.link !== link) return;
      link.send({ t: 'hello', v: 1, deck: this.deck, avatar: this.face });
      this.armHello();
      this.status = 'Connected. Shuffling the pods...';
    } catch (err) {
      if (this.link !== link) return;
      link.destroy();
      if (this.link === link) this.link = null;
      this.status = explainPeerError(err);
      this.joinAuto = true;
      this.joinFailed = true;
    }
  }

  private wire(link: PeaLink) {
    link.onMessage = (m) => this.onNet(m);
    link.onClose = () => this.onDisconnect();
    link.onResub = () => this.flushLink();
    link.onStatus = (s) => {
      if (this.screen === 'match') return;
      this.status = s;
    };
  }

  private flushLink() {
    this.session?.resendHb(true);
    if (this.linkRole === 'guest' && !this.session && this.link) {
      this.link.send({ t: 'hello', v: 1, deck: this.deck, avatar: this.face });
    }
    if (this.startMsg && !this.startAcked) this.link?.send(this.startMsg);
  }

  private onNet(m: NetMsg) {
    if (m.t === 'hello' && m.v === 1 && this.screen === 'lobby' && !this.session) {
      const seed = (Math.random() * 1e9) >>> 0;
      const deck1 = sanitizeDeck(m.deck);
      this.deck0 = [...this.deck];
      this.deck1 = deck1;
      this.rivalFace = cleanFace(m.avatar);
      this.startAcked = false;
      this.startMsg = { t: 'start', v: 1, seed, deck0: this.deck0, deck1, avatar0: this.face, avatar1: this.rivalFace };
      this.link?.send(this.startMsg);
      this.armStart();
      this.beginMp(seed, 0);
      return;
    }
    if (m.t === 'start' && m.v === 1) {
      this.link?.send({ t: 'started' });
      if (this.session) return;
      this.deck0 = sanitizeDeck(m.deck0);
      this.deck1 = sanitizeDeck(m.deck1);
      this.rivalFace = cleanFace(m.avatar0);
      this.beginMp(m.seed >>> 0, 1);
      return;
    }
    if (m.t === 'started') {
      this.startAcked = true;
      window.clearInterval(this.helloTimer);
      return;
    }
    if (m.t === 'rematch') {
      this.rematchOpp = true;
      this.tryRematch();
      return;
    }
    if (m.t === 'rematchGo') {
      this.restartMp(m.seed >>> 0);
      return;
    }
    if (m.t === 'bye') {
      if (this.mode === 'mp' && this.sim && this.sim.phase !== 'end') {
        this.linkStalled = true;
        this.disconnected = false;
        this.status = 'The other pea left. Tap retry.';
        return;
      }
      this.onDisconnect();
      return;
    }
    if (this.session) this.session.onMsg(m);
    else this.inbox.push(m);
  }

  private beginMp(seed: number, me: PlayerId) {
    this.rewarded = false;
    this.mode = 'mp';
    this.me = me;
    this.oppName = 'RIVAL';
    this.disconnected = false;
    this.confirmLeave = false;
    this.rematchSelf = false;
    this.rematchOpp = false;
    this.rematchWait = false;
    this.sim = new Sim(seed, this.deck0, this.deck1, [], 3);
    this.session = new Session(this.sim, me, (msg) => this.link?.send(msg));
    const pending = this.inbox.splice(0);
    for (const msg of pending) this.session.onMsg(msg);
    this.screen = 'match';
    this.status = 'Setting up the link';
    this.linkStalled = false;
    this.netWait = 0;
    this.movedTick = -1;
    this.movedAt = performance.now();
    this.armPump();
    this.say('GET READY');
  }

  private armPump() {
    window.clearInterval(this.linkTimer);
    this.linkTimer = window.setInterval(() => {
      if (this.mode === 'mp' && this.session && this.sim && this.sim.phase !== 'end') this.session.resendHb();
    }, 250);
  }

  private retryLink() {
    const quick = this.quick;
    const role = this.linkRole;
    const room = this.roomId;
    this.leaveToMenu();
    if (quick) {
      this.quick = true;
      void this.findMatch();
      return;
    }
    if (role === 'host' && room) {
      void this.createMatch(room);
      return;
    }
    if (room) this.openJoin(true, room);
  }

  private armHello() {
    window.clearInterval(this.helloTimer);
    this.helloTimer = window.setInterval(() => {
      if (!this.link || this.screen === 'match' || this.session) {
        window.clearInterval(this.helloTimer);
        return;
      }
      this.link.send({ t: 'hello', v: 1, deck: this.deck, avatar: this.face });
    }, 400);
  }

  private armStart() {
    window.clearInterval(this.helloTimer);
    this.helloTimer = window.setInterval(() => {
      if (!this.link || !this.startMsg || this.startAcked) {
        window.clearInterval(this.helloTimer);
        return;
      }
      this.link.send(this.startMsg);
    }, 400);
  }

  private requestRematch() {
    if (this.mode === 'ai') {
      this.startAi();
      return;
    }
    this.rematchSelf = true;
    this.rematchWait = true;
    this.link?.send({ t: 'rematch' });
    this.tryRematch();
  }

  private tryRematch() {
    if (!this.rematchSelf || !this.rematchOpp || this.me !== 0) return;
    const seed = (Math.random() * 1e9) >>> 0;
    this.link?.send({ t: 'rematchGo', seed });
    this.restartMp(seed);
  }

  private restartMp(seed: number) {
    this.inbox = [];
    this.beginMp(seed, this.me);
  }

  private onDisconnect() {
    if (this.screen !== 'match' && this.screen !== 'lobby' && this.screen !== 'join') return;
    if (this.screen === 'match' && this.sim && this.sim.phase !== 'end') this.disconnected = true;
    else if (this.screen !== 'match') {
      this.status = 'Connection closed.';
    }
  }

  private spendable(): number {
    const sim = this.sim;
    if (!sim) return 0;
    let reserved = 0;
    const cmds =
      this.mode === 'mp' && this.session
        ? this.session.queued().map((q) => q.cmd)
        : this.localCmds.filter((c) => c.owner === this.me).map((c) => c.cmd);
    for (const cmd of cmds) {
      if (cmd.type !== 'deploy') continue;
      const card = sim.hands[this.me][cmd.hand];
      if (!card) continue;
      const merging = sim.units.some(
        (u) => u.alive && u.owner === this.me && u.tier === 1 && u.card === card.card && Math.hypot(u.x - cmd.x, u.y - cmd.y) < 8,
      );
      reserved += playCost(card.card, merging);
    }
    return Math.max(0, sim.elixir[this.me] - reserved);
  }

  private leaveToMenu() {
    this.searchGen++;
    window.clearInterval(this.linkTimer);
    this.lobby?.cancel();
    this.lobby = null;
    window.clearInterval(this.helloTimer);
    this.startMsg = null;
    this.link?.send({ t: 'bye' });
    this.teardownNet();
    this.joinAuto = false;
    this.joinFailed = false;
    this.sim = null;
    this.session = null;
    this.screen = 'title';
    this.confirmLeave = false;
    this.disconnected = false;
    this.particles = [];
    this.bubbles = [];
  }

  private teardownNet() {
    this.link?.destroy();
    this.link = null;
    this.inbox = [];
    this.session = null;
  }

  private toggleMute() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    this.audio.unlock();
  }

  private saveDeck() {
    localStorage.setItem(DECK_KEY, JSON.stringify(this.deck));
  }

  private ping(text: string) {
    this.toast = text.toUpperCase();
    this.toastUntil = performance.now() / 1000 + 1.6;
  }

  private say(text: string) {
    this.captionQ.push(text);
  }

  private consume(events: GameEvent[]) {
    for (const e of events) {
      if (e.t === 'deploy') {
        this.audio.fart('toot');
        this.burst(e.x, e.y, '#b6f04a', 8);
      } else if (e.t === 'death') {
        this.audio.fart('wet');
        this.burst(e.x, e.y, '#3eaf6d', 14);
      } else if (e.t === 'tower') {
        this.audio.fart('boom');
        this.shake = Math.max(this.shake, 1);
        this.burst(e.x, e.y, '#d4c8bc', 18);
        this.sayRival(e.owner === this.me ? 'Tower had a mortgage' : 'Is that all, sprout?');
        if (e.kind === 'king') {
          this.audio.speak('king');
          this.say('KING DOWN!');
        } else {
          this.audio.speak('tower');
          this.say('TOWER DOWN!');
        }
      } else if (e.t === 'meteor') {
        const big = e.card === 'meteor';
        this.audio.fart(big ? 'boom' : 'wet');
        this.shake = Math.max(this.shake, big ? 2.6 : 1.1);
        this.burst(e.x, e.y, big ? '#c77dff' : '#ffc857', big ? 42 : 16);
        this.sayRival(big ? 'I can smell that' : 'A small rude splat');
      } else if (e.t === 'merge') {
        this.audio.fart('toot');
        this.audio.blip();
        this.sayRival('Two peas, ruder');
        if (e.x || e.y) this.burst(e.x, e.y, '#ffc857', 12);
      } else if (e.t === 'stun') {
        this.audio.blip();
        this.say(e.text);
        this.bubble(e.x, e.y, e.text);
      } else if (e.t === 'quip') {
        this.bubble(e.x, e.y, e.text);
      } else if (e.t === 'yoink') {
        this.audio.blip();
      } else if (e.t === 'towerHit') {
        this.audio.fart('toot');
        this.shake = Math.max(this.shake, 0.25);
      } else if (e.t === 'phase' && e.phase === 'start') {
        this.audio.speak('start');
        this.audio.fart('toot');
        this.say('MATCH START!');
      } else if (e.t === 'phase' && e.phase === 'ot') {
        this.audio.speak('ot');
        this.audio.fart('wet');
        this.say('OVERTIME!');
      } else if (e.t === 'phase' && e.phase === 'end' && this.sim) {
        if (this.sim.draw) {
          this.audio.speak('draw');
          this.audio.fart('sad');
          this.say('DRAW!');
        } else if (this.sim.winner === this.me) {
          this.audio.speak('victory');
          this.audio.fart('fanfare');
          this.say('VICTORY!');
          this.sayRival('I had a plan');
        } else {
          this.audio.speak('defeat');
          this.audio.fart('sad');
          this.say('DEFEAT!');
          this.sayRival('Bow, sprout');
        }
      }
    }
  }

  private sayRival(line: string) {
    const now = performance.now() / 1000;
    if (now < this.rivalUntil - 0.4) return;
    this.rivalLine = line.toUpperCase();
    this.rivalUntil = now + 2.6;
    this.idleAt = now + 14;
    this.audio.mouth();
  }

  private pickFaceAt(x: number, y: number): boolean {
    for (let i = 0; i < FACES.length; i++) {
      const title = faceSlot(i);
      const deck = { x: 28 + i * 68, y: 96, w: 60, h: 40 };
      if ((this.screen === 'title' && hit(title, x, y)) || (this.screen === 'deck' && hit(deck, x, y))) {
        this.face = FACES[i];
        localStorage.setItem('lop-face', this.face);
        this.audio.blip();
        return true;
      }
    }
    return false;
  }

  private mergeGlows(): { x: number; y: number }[] {
    if (!this.drag || !this.sim || this.dragModel?.tier !== 1) return [];
    const card = this.sim.hands[this.me][this.drag.slot];
    if (!card || CARDS[card.card].kind === 'spell' || card.tier !== 1) return [];
    const out: { x: number; y: number }[] = [];
    for (const u of this.sim.units) {
      if (!u.alive || u.owner !== this.me || u.tier !== 1 || u.card !== card.card) continue;
      const p = flip(u.x, u.y, this.me);
      out.push({ x: ARENA.x + p.x, y: ARENA.y + p.y });
    }
    return out;
  }

  private burst(x: number, y: number, color: string, n: number) {
    const p = flip(x, y, this.me);
    const sx = ARENA.x + p.x;
    const sy = ARENA.y + p.y;
    for (let i = 0; i < n && this.particles.length < 260; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 20 + Math.random() * 80;
      this.particles.push({
        x: sx,
        y: sy,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 20,
        life: 0.4 + Math.random() * 0.4,
        max: 0.8,
        color,
        size: 2 + Math.floor(Math.random() * 3) * 2,
        g: 80,
      });
    }
  }

  private bubble(x: number, y: number, text: string) {
    const p = flip(x, y, this.me);
    const label = text.toUpperCase();
    const half = textWidth(label, 1) / 2;
    const sx = Math.max(6 + half, Math.min(VW - 6 - half, ARENA.x + p.x));
    const sy = Math.max(52, Math.min(620, ARENA.y + p.y - 28));
    this.bubbles.push({ x: sx, y: sy, text: label, life: 1.5 });
  }

  async copyLink() {
    if (!this.shareUrl) return;
    try {
      await navigator.clipboard.writeText(this.shareUrl);
      this.ping('Link copied');
    } catch {
      this.ping(this.roomPretty);
    }
  }

  async shareLink() {
    if (!this.shareUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'League of Peas', text: `Join my pea brawl ${this.roomPretty}`, url: this.shareUrl });
        return;
      } catch {
        /* cancelled or unsupported */
      }
    }
    await this.copyLink();
  }

  private debugLines(): string[] {
    const link = this.link;
    const session = this.session;
    const ago = link && link.lastRxAt > 0 ? `${((Date.now() - link.lastRxAt) / 1000).toFixed(1)}s` : 'never';
    const pipe = link ? link.debugLine().split('/')[0].trim() : 'offline';
    return [
      `BUILD ${BUILD}`,
      `PIPE ${pipe}`,
      `BROKER ${link?.brokerState ?? 'off'} ${link?.brokerError || link?.lastError || 'ok'}`,
      `RX ${ago} TICK ${link?.lastRxTick ?? -1}`,
      `ME ${this.sim?.tick ?? -1} PEER ${session?.remoteThrough ?? -1}`,
      `RESEND ${session?.hbResends ?? 0} HB ${session?.hbSends ?? 0} RX ${link?.rxCount ?? 0}`,
    ];
  }

  publish() {
    const sim = this.sim;
    window.__lop = {
      screen: this.screen,
      tick: sim?.tick ?? -1,
      phase: sim?.phase ?? '',
      hash: sim?.hash() ?? 0,
      recent: this.recent,
      roomCode: this.roomId,
      roomPretty: this.roomPretty,
      qrReady: !!this.qr?.complete,
      link: this.shareUrl,
      status: this.status,
      connected: !!this.link?.conn?.open,
      disconnected: this.disconnected,
      units: sim?.units.filter((u) => u.alive).map((u) => ({ owner: u.owner, card: u.card, x: Math.round(u.x), y: Math.round(u.y), hp: Math.round(u.hp) })) ?? [],
      towers: sim?.towers.map((t) => ({ owner: t.owner, kind: t.kind, hp: Math.round(t.hp), alive: t.alive })) ?? [],
      elixir: sim ? [sim.elixir[0], sim.elixir[1]] : [0, 0],
      deck: this.deck.length,
      debug: this.debug,
      build: BUILD,
      linkStalled: this.linkStalled,
      broker: this.link?.brokerState ?? 'off',
      meTick: sim?.tick ?? -1,
      peerTick: this.session?.remoteThrough ?? -1,
      resends: this.session?.hbResends ?? 0,
      rival: performance.now() / 1000 < this.rivalUntil ? this.rivalLine : '',
    };
  }
}

function cleanFace(value: string | undefined): (typeof FACES)[number] {
  if (value && (FACES as readonly string[]).includes(value)) return value as (typeof FACES)[number];
  return 'sprout';
}

declare global {
  interface Window {
    __lop?: Record<string, unknown>;
  }
}
