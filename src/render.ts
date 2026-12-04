import { CARDS, CARD_LIST, PRESETS, averageCost, canAfford, cardFacts, playCost, towerGift, type CardId } from './cards';
import { XP_PER_LEVEL, isUnlocked, levelNeeded } from './save';
import { drawText } from './font';
import {
  ARENA,
  CONFIRM,
  DECK,
  END,
  HELP,
  JOIN,
  LOBBY,
  DECK_CLIP,
  FACES,
  MATCH,
  TITLE,
  VW,
  VH,
  deckCell,
  faceSlot,
  handSlot,
  type Rect,
} from './layout';
import type { Sim, Unit } from './sim';
import { blit, cardBitmap, faceBitmap, logoBitmap, spellBitmap, towerBitmap, unitBitmap } from './sheets';
import { arenaBackground, portrait, unitSprite, type FaceId } from './sprites';
import { ARENA_H, ARENA_W, COLS, ROWS, CELL_W, CELL_H, flip, type PlayerId } from './world';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
  g: number;
}

export interface Bubble {
  x: number;
  y: number;
  text: string;
  life: number;
}

export interface DragState {
  card: CardId;
  tier: 1 | 2;
  x: number;
  y: number;
  legal: boolean;
}

export interface FrameModel {
  now: number;
  screen: 'title' | 'help' | 'deck' | 'lobby' | 'join' | 'match';
  muted: boolean;
  deck: CardId[];
  focus: CardId;
  helpPage: number;
  sim: Sim | null;
  me: PlayerId;
  mode: 'ai' | 'mp';
  alpha: number;
  drag: DragState | null;
  qr: CanvasImageSource | null;
  roomPretty: string;
  status: string;
  debug: string;
  toast: string;
  caption: string;
  particles: Particle[];
  bubbles: Bubble[];
  shake: number;
  confirmLeave: boolean;
  rematchWait: boolean;
  disconnected: boolean;
  inspect: string;
  oppName: string;
  joinAuto: boolean;
  joinFailed: boolean;
  waiting: boolean;
  linkStalled: boolean;
  deckScroll: number;
  face: string;
  rivalFace: string;
  rivalLine: string;
  glows: { x: number; y: number }[];
  level: number;
  xp: number;
  cardSheet: boolean;
  spendable: number;
  build: string;
  debugOpen: boolean;
  debugLines: string[];
}

export function render(ctx: CanvasRenderingContext2D, m: FrameModel) {
  ctx.clearRect(0, 0, VW, VH);
  ctx.fillStyle = '#102216';
  ctx.fillRect(0, 0, VW, VH);
  if (m.screen === 'title') drawTitle(ctx, m);
  else if (m.screen === 'help') drawHelp(ctx, m);
  else if (m.screen === 'deck') drawDeck(ctx, m);
  else if (m.screen === 'lobby') drawLobby(ctx, m);
  else if (m.screen === 'join') drawJoin(ctx, m);
  else drawMatch(ctx, m);
  if (m.toast) {
    panel(ctx, { x: 36, y: 800, w: 318, h: 32 }, '#1b3024', '#ffc857');
    drawText(ctx, m.toast, VW / 2, 808, 1, '#f4fff6', 'center', false);
  }
  if (m.debugOpen) drawDebug(ctx, m);
}

function drawDebug(ctx: CanvasRenderingContext2D, m: FrameModel) {
  const lines = m.debugLines.length ? m.debugLines : [`BUILD ${m.build}`];
  const h = 16 + lines.length * 14;
  panel(ctx, { x: 12, y: 44, w: VW - 24, h }, '#07140c', '#ffc857');
  drawText(ctx, 'LINK', 24, 50, 1, '#ffc857');
  lines.forEach((line, i) => {
    drawText(ctx, line, 24, 68 + i * 14, 1, '#f4fff6');
  });
}

function drawTitle(ctx: CanvasRenderingContext2D, m: FrameModel) {
  const logo = logoBitmap();
  if (logo) blit(ctx, logo, 0, 70, 2, 250, Math.round(250 * (logo.frameH / logo.frameW)));
  else {
    drawText(ctx, 'LEAGUE OF', VW / 2, 36, 3, '#d8ffe6', 'center');
    drawText(ctx, 'PEAS', VW / 2, 68, 8, '#ffc857', 'center');
  }
  const bob = Math.sin(m.now * 2.2) * 6;
  const heroY = logo ? 168 : 150;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(195, heroY + 250, 70, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  drawActor(ctx, 'stretch', 0, Math.floor(m.now * 6) % 2 === 0 ? 1 : 2, 95, heroY + bob, 200, 220);
  for (let i = 0; i < 4; i++) {
    const x = i < 2 ? 8 : 330;
    const y = 250 + (i % 2) * 70 + Math.sin(m.now * 2 + i) * 6;
    drawActor(ctx, i % 2 ? 'knight' : 'soldier', i % 2 ? 1 : 0, 1 + ((Math.floor(m.now * 3) + i) % 2), x, y, 52, 58);
  }
  drawText(ctx, 'VERY SERIOUS PEA VIOLENCE', VW / 2, 448, 1, '#b7e4c7', 'center');
  FACES.forEach((face, i) => {
    const r = faceSlot(i);
    panel(ctx, r, m.face === face ? '#1d4a32' : '#102216', m.face === face ? '#ffc857' : '#3d6b4f');
    drawFace(ctx, face, r.x + 8, r.y - 8, 44, 44);
  });
  button(ctx, TITLE.battle, 'BATTLE CPU', 'go');
  button(ctx, TITLE.find, 'FIND MATCH', 'alt');
  button(ctx, TITLE.host, 'CREATE MATCH', 'ghost');
  button(ctx, TITLE.join, 'JOIN WITH CODE', 'ghost');
  button(ctx, TITLE.deck, 'DECK', 'ghost', 2);
  button(ctx, TITLE.help, 'HOW TO', 'ghost', 2);
  button(ctx, TITLE.mute, m.muted ? 'OFF' : 'SFX', 'ghost', 1);
  drawText(ctx, 'TWO PHONES. ONE GARDEN.', VW / 2, 758, 1, '#8fb89a', 'center');
  drawText(ctx, `LV ${m.level}  ${m.xp % XP_PER_LEVEL}/${XP_PER_LEVEL} XP`, VW / 2, 786, 1, '#ffc857', 'center');
  drawText(ctx, `BUILD ${m.build}`, VW / 2, 812, 1, '#d8ffe6', 'center');
}

function drawHelp(ctx: CanvasRenderingContext2D, m: FrameModel) {
  const pages = [
    ['DRAG PEAS', 'Drag a card onto your half of the garden. Elixir refills. Your hand of four cycles.'],
    ['MERGE THEM', 'Drop a pea on its identical twin, or tap two copies together in hand, for a ruder tier-2 pea.'],
    ['CHESS PEAS', 'Pawn marches. Knight and Jester hop in an L. Rook charges. Bishop cuts. Queen slides anywhere.'],
    ['RUDE COMET', 'Fart Meteor shows a circle, then lands. Walk out. The clerk shouts pre-order and stuns. Three minutes, then sudden death.'],
  ];
  const page = pages[m.helpPage] ?? pages[0];
  drawText(ctx, page[0], VW / 2, 80, 4, '#ffc857', 'center');
  wrap(ctx, page[1], 36, 180, 300, 2, '#f4fff6');
  const spr = unitSprite(['soldier', 'knight', 'rook', 'meteor'][m.helpPage] as CardId, 0, 0, 1, true);
  if (m.helpPage === 3) {
    ctx.strokeStyle = '#c77dff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(195, 460, 50 + Math.sin(m.now * 4) * 4, 0, Math.PI * 2);
    ctx.stroke();
  } else ctx.drawImage(spr, 150, 400, 90, 100);
  button(ctx, HELP.next, m.helpPage < 3 ? 'NEXT PEA' : 'GOT IT', 'go');
  button(ctx, HELP.back, 'BACK', 'ghost');
  drawText(ctx, `${m.helpPage + 1}/4`, VW / 2, 660, 2, '#8fb89a', 'center');
}

function drawDeck(ctx: CanvasRenderingContext2D, m: FrameModel) {
  drawText(ctx, 'PICK 8 PEAS', 16, 16, 3, '#ffc857');
  drawText(ctx, `${m.deck.length}/8`, 300, 22, 2, '#d8ffe6');
  drawText(ctx, 'YOUR FACE', 16, 78, 1, '#8fb89a');
  FACES.forEach((face, i) => {
    const r = { x: 28 + i * 68, y: 96, w: 60, h: 40 };
    panel(ctx, r, m.face === face ? '#1d4a32' : '#102216', m.face === face ? '#ffc857' : '#3d6b4f');
    drawFace(ctx, face, r.x + 10, r.y - 2, 40, 40);
  });
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, DECK_CLIP.y0, VW, DECK_CLIP.y1 - DECK_CLIP.y0);
  ctx.clip();
  CARD_LIST.forEach((id, i) => {
    const r = deckCell(i, m.deckScroll);
    if (r.y + r.h < DECK_CLIP.y0 || r.y > DECK_CLIP.y1) return;
    const copies = m.deck.filter((c) => c === id).length;
    const open = isUnlocked(m.xp, id);
    panel(ctx, r, copies ? '#1d4a32' : '#15261c', copies ? '#ffc857' : open ? '#3d6b4f' : '#243028');
    drawCardArt(ctx, id, r.x + 4, r.y + 6, 40, 40);
    drawText(ctx, CARDS[id].name, r.x + 46, r.y + 8, 1, open ? '#f4fff6' : '#8a8178');
    drawText(ctx, `${CARDS[id].cost} ELIXIR`, r.x + 46, r.y + 26, 1, '#c77dff');
    drawText(ctx, !open ? `LV ${levelNeeded(id)}` : copies ? `X${copies}` : 'TAP', r.x + 46, r.y + 42, 1, copies ? '#ffc857' : '#8fb89a');
  });
  ctx.restore();
  const focus = m.focus;
  if (!m.cardSheet) {
    panel(ctx, DECK.detail, '#15261c', '#3d6b4f');
    drawText(ctx, CARDS[focus].name, DECK.detail.x + 10, DECK.detail.y + 8, 2, '#ffc857');
    wrap(ctx, `${CARDS[focus].blurb} ${CARDS[focus].counter}`, DECK.detail.x + 8, DECK.detail.y + 36, DECK.detail.w - 16, 1, '#d8ffe6');
    drawText(ctx, `AVG ${averageCost(m.deck).toFixed(1)}`, DECK.detail.x + 8, DECK.detail.y + 120, 2, '#c77dff');
  } else {
    drawText(ctx, `AVG ${averageCost(m.deck).toFixed(1)}`, 16, 600, 1, '#c77dff');
  }
  PRESETS.forEach((p, i) => button(ctx, DECK.presets[i], p.name, 'ghost', 1));
  button(ctx, DECK.back, m.deck.length === 8 ? 'BACK TO TITLE' : 'NEED 8 PEAS', m.deck.length === 8 ? 'go' : 'ghost');
  drawText(ctx, `LV ${m.level}`, 16, 48, 1, '#ffc857');
  drawText(ctx, 'EXPORT', 250, 48, 1, '#8fb89a');
  drawText(ctx, 'IMPORT', 320, 48, 1, '#8fb89a');
  if (m.cardSheet) drawCardSheet(ctx, m);
}

const SHEET = { x: 16, y: 300, w: 358, h: 250 };
const SHEET_ADD = { x: 32, y: 500, w: 156, h: 36 };
const SHEET_DROP = { x: 202, y: 500, w: 156, h: 36 };

function drawCardSheet(ctx: CanvasRenderingContext2D, m: FrameModel) {
  const id = m.focus;
  const card = CARDS[id];
  const facts = cardFacts(id);
  const open = isUnlocked(m.xp, id);
  ctx.fillStyle = 'rgba(7,20,12,0.55)';
  ctx.fillRect(0, 140, VW, 520);
  panel(ctx, SHEET, '#102216', '#ffc857');
  drawCardArt(ctx, id, 28, 312, 72, 72);
  drawText(ctx, card.name, 112, 314, 2, '#ffc857');
  drawText(ctx, `${card.cost} ELIXIR`, 112, 340, 1, '#c77dff');
  drawText(ctx, facts.type.toUpperCase(), 112, 356, 1, '#8fb89a');
  drawText(ctx, `HP ${card.hp}  DMG ${card.dmg}`, 28, 396, 1, '#f4fff6');
  drawText(ctx, `SPD ${card.speed}  RNG ${card.range}`, 28, 412, 1, '#f4fff6');
  drawText(ctx, facts.duration.toUpperCase(), 28, 428, 1, '#d8ffe6');
  wrap(ctx, facts.targets, 28, 446, 330, 1, '#b7e4c7');
  wrap(ctx, card.blurb, 28, 456, 330, 1, '#f4fff6');
  wrap(ctx, `TOWER: ${facts.tower}`, 28, 478, 330, 1, '#ffc857');
  if (!open) drawText(ctx, `UNLOCKS AT LEVEL ${levelNeeded(id)}`, 195, 492, 1, '#ff5d73', 'center');
  else {
    button(ctx, SHEET_ADD, 'ADD COPY', 'go', 1);
    button(ctx, SHEET_DROP, 'REMOVE', 'ghost', 1);
  }
}

function drawLobby(ctx: CanvasRenderingContext2D, m: FrameModel) {
  drawText(ctx, 'HOST A BRAWL', VW / 2, 28, 3, '#ffc857', 'center');
  drawText(ctx, 'SCAN OR SHARE', VW / 2, 64, 2, '#d8ffe6', 'center');
  panel(ctx, LOBBY.qr, '#e7f6ea', '#ffc857');
  if (m.qr) ctx.drawImage(m.qr, LOBBY.qr.x + 10, LOBBY.qr.y + 10, LOBBY.qr.w - 20, LOBBY.qr.h - 20);
  else drawText(ctx, 'GROWING QR', VW / 2, LOBBY.qr.y + 96, 2, '#1b4332', 'center');
  drawText(ctx, m.roomPretty || '......', VW / 2, 420, 5, '#f4fff6', 'center');
  wrap(ctx, m.status, 40, 470, 310, 1, '#b7e4c7');
  drawText(ctx, m.debug, VW / 2, 528, 1, '#8fb89a', 'center');
  button(ctx, LOBBY.copy, 'COPY LINK', 'alt');
  button(ctx, LOBBY.share, 'SHARE', 'go');
  button(ctx, LOBBY.cancel, 'CANCEL', 'ghost');
}

function drawJoin(ctx: CanvasRenderingContext2D, m: FrameModel) {
  drawText(ctx, 'JOIN A BRAWL', VW / 2, 80, 3, '#ffc857', 'center');
  drawActor(ctx, 'knight', 1, 1 + (Math.floor(m.now * 4) % 2), 155, 140, 80, 90);
  if (m.joinAuto) {
    drawText(ctx, m.roomPretty, VW / 2, 250, 4, '#f4fff6', 'center');
    wrap(ctx, m.status, 36, 310, 318, 2, m.joinFailed ? '#ffb3c1' : '#d8ffe6');
    drawText(ctx, m.debug, VW / 2, 390, 1, '#8fb89a', 'center');
    if (m.joinFailed) button(ctx, JOIN.retry, 'RETRY', 'go');
  } else {
    drawText(ctx, 'ROOM CODE', VW / 2, 260, 2, '#b7e4c7', 'center');
    panel(ctx, JOIN.field, '#0d1b12', '#ffc857');
    button(ctx, JOIN.go, 'JOIN', 'go');
  }
  button(ctx, m.joinAuto ? JOIN.cancelBusy : JOIN.cancel, 'CANCEL', 'ghost');
}

function drawMatch(ctx: CanvasRenderingContext2D, m: FrameModel) {
  const sim = m.sim;
  if (!sim) return;
  ctx.save();
  if (m.shake > 0.2) {
    const mag = m.shake * 6;
    ctx.translate(Math.sin(m.now * 40) * mag, Math.cos(m.now * 35) * mag);
  }
  ctx.fillStyle = '#2f4a22';
  ctx.fillRect(ARENA.x, ARENA.y, ARENA_W, ARENA_H);
  const garden = arenaBackground();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(garden, ARENA.x, ARENA.y, ARENA_W, ARENA_H);
  riverShine(ctx, m.now);
  if (m.drag && (m.drag.card === 'knight' || m.drag.card === 'bishop' || m.drag.card === 'rook')) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = '#d8ffe6';
    ctx.lineWidth = 1;
    for (let c = 0; c <= COLS; c++) {
      ctx.beginPath();
      ctx.moveTo(ARENA.x + c * CELL_W, ARENA.y + ARENA_H / 2);
      ctx.lineTo(ARENA.x + c * CELL_W, ARENA.y + ARENA_H);
      ctx.stroke();
    }
    for (let r = 6; r <= ROWS; r++) {
      ctx.beginPath();
      ctx.moveTo(ARENA.x, ARENA.y + r * CELL_H);
      ctx.lineTo(ARENA.x + ARENA_W, ARENA.y + r * CELL_H);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.fillStyle = m.drag?.legal ? 'rgba(128,185,24,0.18)' : 'rgba(0,0,0,0.12)';
  ctx.fillRect(ARENA.x, ARENA.y + ARENA_H / 2, ARENA_W, ARENA_H / 2);

  for (const spell of sim.spells) {
    const p = toScreen(spell.x, spell.y, m.me);
    const k = Math.min(1, spell.age / Math.max(0.05, spell.delay));
    const frame = !spell.done ? (k < 0.72 ? 0 : 1) : spell.age - spell.delay < 0.18 ? 2 : 3;
    const bmp = spellBitmap(spell.card);
    const rad = spell.r * (0.55 + k * 0.5);
    if (bmp) blit(ctx, bmp, frame, p.x - rad, p.y - rad, rad * 2, rad * 2);
    ctx.beginPath();
    ctx.arc(p.x, p.y, spell.r * (0.4 + k * 0.6), 0, Math.PI * 2);
    ctx.strokeStyle = spell.done ? '#d8ffe6' : '#c77dff';
    ctx.lineWidth = spell.done ? 4 : 2;
    ctx.stroke();
  }

  const draws: { y: number; fn: () => void }[] = [];
  for (const t of sim.towers) {
    const p = toScreen(t.x, t.y, m.me);
    draws.push({
      y: p.y,
      fn: () =>
        drawTower(ctx, p.x, p.y, t.kind, t.owner, t.alive, t.awake, t.hitFlash, t.hp / t.maxHp, m.now, t.garrison, t.enchant, t.garrisonLeft),
    });
  }
  for (const u of sim.units) {
    const a = m.alpha;
    const x = u.px + (u.x - u.px) * a;
    const y = u.py + (u.y - u.py) * a;
    const p = toScreen(x, y, m.me);
    draws.push({ y: p.y, fn: () => drawUnit(ctx, u, p.x, p.y, m) });
  }
  draws.sort((a, b) => a.y - b.y);
  for (const g of m.glows) {
    ctx.strokeStyle = '#ffc857';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(g.x, g.y, 22 + Math.sin(m.now * 8) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const d of draws) {
    try {
      d.fn();
    } catch {
      /* one bad sprite cannot hide the garden */
    }
  }

  for (const pr of sim.projectiles) {
    const x = pr.px + (pr.x - pr.px) * m.alpha;
    const y = pr.py + (pr.y - pr.py) * m.alpha;
    const p = toScreen(x, y, m.me);
    if (pr.kind === 'case') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(pr.age * 8);
      ctx.fillStyle = '#d5dde3';
      ctx.fillRect(-6, -8, 12, 16);
      ctx.fillStyle = '#e63946';
      ctx.fillRect(-6, -8, 12, 4);
      ctx.restore();
    } else {
      ctx.fillStyle = pr.kind === 'bolt' ? '#ffc857' : '#f4fff6';
      ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
    }
  }

  if (m.drag) {
    ctx.globalAlpha = 0.85;
    drawCardArt(ctx, m.drag.card, m.drag.x - 28, m.drag.y - 48, 56, 56);
    ctx.globalAlpha = 1;
    if (!m.drag.legal) drawText(ctx, 'NOPE', m.drag.x, m.drag.y - 48, 1, '#ff5d73', 'center');
  }

  for (const p of m.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
    ctx.globalAlpha = 1;
  }
  for (const b of m.bubbles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, b.life));
    drawText(ctx, b.text, b.x, b.y, 1, '#fff3bf', 'center');
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  drawText(ctx, clock(sim), VW / 2, 8, 2, sim.phase === 'ot' ? '#ff5d73' : '#f4fff6', 'center');
  drawText(ctx, m.oppName, 70, 6, 1, '#8fb89a');
  drawText(ctx, sim.elixir[m.me === 0 ? 1 : 0].toFixed(0), 118, 18, 1, '#c77dff');
  crowns(ctx, 8, 22, sim.crowns(m.me === 0 ? 1 : 0));
  crowns(ctx, 300, 22, sim.crowns(m.me));
  button(ctx, MATCH.leave, 'EXIT', 'ghost', 1);
  button(ctx, MATCH.mute, m.muted ? 'OFF' : 'SFX', 'ghost', 1);

  panel(ctx, { x: 0, y: 640, w: VW, h: VH - 640 }, '#0d1b12', '#1b4332');
  const next = sim.queues[m.me][0];
  if (next) {
    drawCardArt(ctx, next.card, MATCH.next.x + 2, MATCH.next.y + 16, 46, 46);
  }
  drawText(ctx, 'NEXT', MATCH.next.x + MATCH.next.w / 2, MATCH.next.y - 12, 1, '#8fb89a', 'center');
  sim.hands[m.me].forEach((card, i) => {
    const r = handSlot(i);
    const playable = sim.phase === 'reg' || sim.phase === 'ot';
    const cost = playCost(card.card, false);
    const afford = canAfford(m.spendable, cost);
    const twin =
      card.tier === 1 &&
      sim.units.some((u) => u.alive && u.owner === m.me && u.card === card.card && u.tier === 1);
    const mergeReady = !afford && twin && canAfford(m.spendable, playCost(card.card, true));
    panel(ctx, r, afford && playable ? '#1b3024' : '#121a14', mergeReady ? '#e9c46a' : card.tier === 2 ? '#ffc857' : '#3d6b4f');
    drawCardArt(ctx, card.card, r.x + 12, r.y + 18, 52, 52);
    ctx.fillStyle = '#5a189a';
    ctx.fillRect(r.x + 4, r.y + 4, 16, 16);
    drawText(ctx, String(CARDS[card.card].cost), r.x + 7, r.y + 6, 1, '#f4fff6', 'left', false);
    drawText(ctx, short(CARDS[card.card].name), r.x + r.w / 2, r.y + r.h - 16, 1, '#d8ffe6', 'center', false);
  });
  elixirBar(ctx, MATCH.elixir, m.spendable);
  if (m.inspect) {
    panel(ctx, { x: 16, y: 600, w: 358, h: 36 }, '#1b3024', '#ffc857');
    drawText(ctx, m.inspect, VW / 2, 610, 1, '#f4fff6', 'center', false);
  }
  drawRival(ctx, m);
  if (m.caption) {
    drawText(ctx, m.caption, VW / 2, 250, 4, '#ffc857', 'center');
  }
  if (m.waiting || m.linkStalled) {
    drawText(ctx, m.linkStalled ? 'NO LINK YET' : 'WAITING ON THE LINK', VW / 2, 348, 2, '#ffc857', 'center');
    if (m.status) drawText(ctx, m.status, VW / 2, 372, 1, '#d8ffe6', 'center');
  }
  if (m.linkStalled) button(ctx, MATCH.retry, 'RETRY', 'go');
  const pipe = m.debug ? m.debug.split('/')[0].trim() : '';
  drawText(ctx, `${pipe} ${m.build}`.trim(), VW / 2, 618, 1, '#d8ffe6', 'center');
  if (sim.phase === 'countdown') {
    const n = Math.ceil(sim.countdown);
    drawText(ctx, n > 0 ? String(n) : 'GO', VW / 2, 280, 8, '#f4fff6', 'center');
  }
  if (sim.phase === 'end' || m.disconnected || m.confirmLeave) drawOverlay(ctx, m);
}

function drawOverlay(ctx: CanvasRenderingContext2D, m: FrameModel) {
  ctx.fillStyle = 'rgba(7,20,12,0.72)';
  ctx.fillRect(0, 0, VW, VH);
  const sim = m.sim;
  if (m.confirmLeave) {
    panel(ctx, { x: 24, y: 300, w: 342, h: 200 }, '#1b3024', '#ffc857');
    drawText(ctx, 'GIVE UP?', VW / 2, 330, 3, '#ffc857', 'center');
    drawText(ctx, 'THE PEAS WILL JUDGE YOU', VW / 2, 370, 1, '#d8ffe6', 'center');
    button(ctx, CONFIRM.yes, 'YES', 'bad');
    button(ctx, CONFIRM.no, 'NO', 'go');
    return;
  }
  if (m.disconnected) {
    panel(ctx, { x: 24, y: 280, w: 342, h: 220 }, '#1b3024', '#ff5d73');
    drawText(ctx, 'DISCONNECTED', VW / 2, 310, 3, '#ff5d73', 'center');
    wrap(ctx, 'The link dropped. The match rides a public relay when WebRTC cannot cross the networks. Tap menu and join again.', 40, 360, 310, 1, '#f4fff6');
    button(ctx, END.menu, 'MENU', 'ghost');
    return;
  }
  if (!sim) return;
  const win = sim.winner === m.me;
  const title = sim.draw ? 'DRAW' : win ? 'VICTORY' : 'DEFEAT';
  const color = sim.draw ? '#ffc857' : win ? '#b6f04a' : '#ff5d73';
  drawText(ctx, title, VW / 2, 300, 5, color, 'center');
  drawText(ctx, sim.draw ? 'BRUNCH IS SERVED' : win ? 'THE GARDEN IS YOURS' : 'YOU ARE SOUP', VW / 2, 360, 2, '#f4fff6', 'center');
  drawText(ctx, `TOWERS ${sim.crowns(m.me)}-${sim.crowns(m.me === 0 ? 1 : 0)}`, VW / 2, 410, 2, '#d8ffe6', 'center');
  if (m.rematchWait) drawText(ctx, 'WAITING FOR A REMATCH', VW / 2, 500, 1, '#ffc857', 'center');
  button(ctx, END.rematch, 'REMATCH', 'go');
  button(ctx, END.menu, 'MENU', 'ghost');
}

function drawActor(
  ctx: CanvasRenderingContext2D,
  card: CardId,
  owner: 0 | 1,
  frame: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const bmp = unitBitmap(card);
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h - 6, w * 0.36, 6, 0, 0, Math.PI * 2);
  ctx.fillStyle = owner === 0 ? '#e63946' : '#3ec6ff';
  ctx.fill();
  if (bmp) {
    blit(ctx, bmp, frame, x, y, w, h);
    return;
  }
  ctx.drawImage(unitSprite(card, owner, frame >= 3 ? 4 : frame, 1, true), x, y, w, h);
}

function drawCardArt(ctx: CanvasRenderingContext2D, card: CardId, x: number, y: number, w: number, h: number) {
  const bmp = cardBitmap(card);
  if (bmp) {
    blit(ctx, bmp, 0, x, y, w, h);
    return;
  }
  ctx.drawImage(unitSprite(card, 0, 0, 1, true), x, y, w, h);
}

function drawFace(ctx: CanvasRenderingContext2D, face: string, x: number, y: number, w: number, h: number) {
  const bmp = faceBitmap(face);
  if (bmp) {
    blit(ctx, bmp, 0, x, y, w, h);
    return;
  }
  const id = (face === 'captain' || face === 'clerk' || face === 'knight' || face === 'queen' || face === 'cpu' ? face : 'sprout') as FaceId;
  ctx.drawImage(portrait(id, 0), x, y, w, h);
}

function poseOf(u: Unit, now: number) {
  if (!u.alive) {
    const k = Math.min(1, u.deadT / 0.8);
    const beat = Math.min(3, Math.floor(k * 4));
    return { frame: 0, dx: 0, dy: beat * 3, sx: 1 - k * 0.15, sy: 1 - k * 0.55, rot: (beat - 1) * 0.18, alpha: 1 - k * 0.85 };
  }
  if (u.attackAnim > 0) {
    const beat = Math.min(3, Math.floor((1 - Math.min(1, u.attackAnim / 0.4)) * 4));
    return {
      frame: beat === 0 ? 0 : 3,
      dx: beat === 1 ? 4 : 0,
      dy: beat === 0 ? 2 : beat === 2 ? -2 : 0,
      sx: beat === 1 ? 1.08 : 1,
      sy: beat === 1 ? 0.92 : 1,
      rot: [-0.14, 0.22, 0.06, 0][beat],
      alpha: 1,
    };
  }
  const moving = (u.x - u.px) * (u.x - u.px) + (u.y - u.py) * (u.y - u.py) > 0.25;
  if (!moving) {
    const beat = Math.floor(now * 3 + u.uid) % 4;
    return { frame: 0, dx: 0, dy: [0, -2, 0, 1][beat], sx: beat % 2 ? 1.04 : 0.98, sy: beat % 2 ? 0.96 : 1.03, rot: 0, alpha: 1 };
  }
  const beat = Math.floor(now * 10 + u.uid) % 6;
  return {
    frame: [1, 1, 2, 2, 1, 2][beat],
    dx: [0, 1, 0, -1, 1, 0][beat],
    dy: [0, -3, 0, -2, 1, -1][beat],
    sx: 1,
    sy: beat % 2 ? 1.06 : 0.94,
    rot: 0,
    alpha: 1,
  };
}

function drawUnit(ctx: CanvasRenderingContext2D, u: Unit, x: number, y: number, m: FrameModel) {
  const pose = poseOf(u, m.now);
  const hop = u.hopT > 0 ? Math.sin((1 - u.hopT / 0.32) * Math.PI) * 22 : 0;
  const scale = u.card === 'podlings' || u.card === 'berry' ? 46 : u.tier === 2 ? 72 : 58;
  ctx.save();
  ctx.globalAlpha = pose.alpha;
  ctx.translate(x + pose.dx, y - hop + pose.dy);
  ctx.rotate(pose.rot);
  ctx.scale(pose.sx, pose.sy);
  ctx.beginPath();
  ctx.ellipse(0, 2, scale * 0.42, scale * 0.15, 0, 0, Math.PI * 2);
  ctx.fillStyle = u.owner === 0 ? '#e63946' : '#3ec6ff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = u.owner === 0 ? '#ffd6dc' : '#e7f8ff';
  ctx.stroke();
  if (u.hitFlash > 0) ctx.filter = 'brightness(2.2)';
  const bmp = unitBitmap(u.card);
  if (bmp) blit(ctx, bmp, pose.frame, -scale / 2, -scale + 6, scale, scale);
  else {
    const spr = unitSprite(u.card, u.owner, pose.frame >= 3 ? 4 : pose.frame, u.tier, u.owner === m.me);
    ctx.drawImage(spr, -scale / 2, -scale + 6, scale, scale);
  }
  ctx.filter = 'none';
  if (u.tier === 2) {
    ctx.fillStyle = '#ffc857';
    ctx.fillRect(-4, -scale - 2, 8, 4);
  }
  if (u.card === 'stretch' && u.attackAnim > 0) {
    const aim = toScreen(u.aimX, u.aimY, m.me);
    ctx.strokeStyle = '#3eaf6d';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(aim.x - x, aim.y - (y - hop));
    ctx.stroke();
  }
  ctx.restore();
  if (!u.alive) return;
  if (u.stun > 0) drawText(ctx, 'ZZ', x, y - scale - 8, 1, '#ffc857', 'center', false);
  const bw = 28;
  ctx.fillStyle = '#07140c';
  ctx.fillRect(x - bw / 2, y - scale - 2, bw, 4);
  ctx.fillStyle = u.owner === m.me ? '#80b918' : '#e63946';
  ctx.fillRect(x - bw / 2, y - scale - 2, bw * Math.max(0, u.hp / u.maxHp), 4);
}

function drawTower(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  kind: 'princess' | 'king',
  owner: 0 | 1,
  alive: boolean,
  awake: boolean,
  flash: number,
  hp: number,
  now: number,
  garrison: CardId | '' = '',
  enchant: CardId | '' = '',
  garrisonLeft = 0,
) {
  const bmp = towerBitmap(kind, owner);
  const w = kind === 'king' ? 72 : 68;
  const h = kind === 'king' ? 84 : 88;
  ctx.save();
  if (!alive) ctx.globalAlpha = 0.45;
  if (flash > 0) ctx.filter = 'brightness(2.2)';
  if (bmp) {
    blit(ctx, bmp, 0, x - w / 2, y - h, w, h);
  } else {
    ctx.filter = 'none';
    ctx.fillStyle = '#2b2622';
    ctx.fillRect(x - w / 2, y - h, w, h);
    ctx.fillStyle = alive ? '#8d8178' : '#4a433c';
    ctx.fillRect(x - w / 2 + 3, y - h + 3, w - 6, h - 6);
    const flag = owner === 0 ? '#e63946' : '#3ec6ff';
    const wave = Math.sin(now * 4 + x) * 3;
    ctx.fillStyle = '#6b4a2e';
    ctx.fillRect(x - 1, y - h - 16, 3, 16);
    ctx.fillStyle = flag;
    ctx.fillRect(x + 2, y - h - 16 + wave * 0.2, 12 + wave, 8);
    if (alive && awake) {
      const spr = unitSprite('archer', owner, Math.floor(now * 4) % 2, 1, true);
      ctx.drawImage(spr, x - 16, y - h - 28, 32, 36);
    }
  }
  ctx.filter = 'none';
  ctx.restore();
  if (alive && garrison && garrisonLeft > 0) {
    drawActor(ctx, garrison, owner, 0, x - 14, y - h - 8, 28, 28);
  }
  if (alive && enchant) {
    const tint = towerGift(enchant);
    ctx.strokeStyle = tint.slow ? '#ffd60a' : tint.splash ? '#c77dff' : tint.heal ? '#ff8fab' : '#b6f04a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y - h * 0.45, kind === 'king' ? 28 : 24, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (!alive) return;
  if (alive && !awake && kind === 'king' && !garrison) drawText(ctx, 'Z', x + w / 2 - 8, y - h + 8, 1, '#f4fff6');
  ctx.fillStyle = '#07140c';
  ctx.fillRect(x - w / 2, y + 4, w, 5);
  ctx.fillStyle = owner === 0 ? '#e63946' : '#3ec6ff';
  ctx.fillRect(x - w / 2, y + 4, w * Math.max(0, hp), 5);
}

function elixirBar(ctx: CanvasRenderingContext2D, r: Rect, amount: number) {
  panel(ctx, r, '#2d1b4e', '#c77dff');
  const inner = Math.max(0, Math.min(1, amount / 10));
  ctx.fillStyle = '#c77dff';
  ctx.fillRect(r.x + 4, r.y + 4, (r.w - 8) * inner, r.h - 8);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(r.x + 4, r.y + 4, (r.w - 8) * inner, 4);
  for (let i = 1; i < 10; i++) {
    ctx.fillStyle = '#1b1028';
    ctx.fillRect(r.x + 4 + ((r.w - 8) * i) / 10, r.y + 4, 2, r.h - 8);
  }
  drawText(ctx, amount.toFixed(1), r.x + 8, r.y + 8, 2, '#f4fff6', 'left', false);
}

function crowns(ctx: CanvasRenderingContext2D, x: number, y: number, n: number) {
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = i < n ? '#ffc857' : '#2b2622';
    ctx.fillRect(x + i * 16, y, 12, 8);
  }
}

function riverShine(ctx: CanvasRenderingContext2D, now: number) {
  ctx.save();
  ctx.globalAlpha = 0.35;
  const y = ARENA.y + 282;
  for (let i = 0; i < 8; i++) {
    const x = ARENA.x + ((i * 50 + now * 30) % (ARENA_W + 20)) - 10;
    ctx.fillStyle = '#e8fbff';
    ctx.fillRect(x, y + 8 + (i % 3) * 6, 10, 3);
  }
  ctx.restore();
}

function clock(sim: Sim): string {
  const t = Math.max(0, Math.ceil(sim.timeLeft));
  const m = Math.floor(t / 60);
  const s = t % 60;
  const label = `${m}:${s.toString().padStart(2, '0')}`;
  if (sim.phase === 'countdown') return 'READY';
  if (sim.phase === 'ot') return `OT ${label}`;
  if (sim.phase === 'end') return 'END';
  return label;
}

const NICK: Record<string, string> = {
  'Pea Soldier': 'SOLDIER',
  'Pea Archer': 'ARCHER',
  Podlings: 'PODLINGS',
  'Hop Knight': 'KNIGHT',
  'Rook Roller': 'ROOK',
  'Bishop Pea': 'BISHOP',
  Stretchbeard: 'STRETCH',
  'Triblade Sprout': 'TRIBLADE',
  'Game Shop Clerk': 'CLERK',
  'Fart Meteor': 'METEOR',
  'Royal Pod': 'ROYAL POD',
  'Pea Pawn': 'PAWN',
  'Pea Queen': 'QUEEN',
  Kinglet: 'KINGLET',
  'Butter Pat': 'BUTTER',
  'Jester Pod': 'JESTER',
  'Garden Fence': 'FENCE',
  'Whistle Pea': 'WHISTLE',
  'Cabbage Toss': 'CABBAGE',
  'Pickle Guard': 'PICKLE',
  'Dizzy Pod': 'DIZZY',
  Compost: 'COMPOST',
  'Field Mouse': 'MOUSE',
  'Carrot Lancer': 'CARROT',
  'Sprout Turret': 'TURRET',
  'Berry Bunch': 'BERRY',
  'Root Tangle': 'SNARE',
  'Bramble Wall': 'BRIAR',
  'Tomato Lobber': 'TOMATO',
  'Pollen Puff': 'POLLEN',
  'Beetle Bruiser': 'BEETLE',
  'Sugar Glaze': 'GLAZE',
  'Thorn Toad': 'THORN',
  'Nest Box': 'NEST',
};

function drawRival(ctx: CanvasRenderingContext2D, m: FrameModel) {
  const r = MATCH.rival;
  const face = (FACES.includes(m.rivalFace as (typeof FACES)[number]) || m.rivalFace === 'cpu' ? m.rivalFace : 'cpu') as FaceId;
  drawFace(ctx, face, r.x, r.y, r.w, r.h);
  if (!m.rivalLine) return;
  const bubble = { x: 236, y: 40, w: 148, h: 26 };
  panel(ctx, bubble, '#1b3024', '#ffc857');
  drawText(ctx, m.rivalLine, bubble.x + bubble.w / 2, bubble.y + 8, 1, '#fff3bf', 'center', false);
}

function short(name: string): string {
  return NICK[name] ?? name.slice(0, 10);
}

function toScreen(x: number, y: number, me: PlayerId) {
  const p = flip(x, y, me);
  return { x: ARENA.x + p.x, y: ARENA.y + p.y };
}

function panel(ctx: CanvasRenderingContext2D, r: Rect, fill: string, edge: string) {
  ctx.fillStyle = edge;
  ctx.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
  ctx.fillStyle = fill;
  ctx.fillRect(r.x, r.y, r.w, r.h);
}

function button(ctx: CanvasRenderingContext2D, r: Rect, label: string, kind: 'go' | 'alt' | 'ghost' | 'bad', size = 2) {
  const fill = kind === 'go' ? '#2d6a4f' : kind === 'alt' ? '#5a189a' : kind === 'bad' ? '#9b2226' : '#15261c';
  const edge = kind === 'go' ? '#95d5b2' : kind === 'alt' ? '#e0aaff' : kind === 'bad' ? '#ffb3c1' : '#3d6b4f';
  panel(ctx, r, fill, edge);
  drawText(ctx, label, r.x + r.w / 2, r.y + r.h / 2 - size * 4, size, '#f4fff6', 'center');
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, size: number, color: string) {
  const words = text.toUpperCase().split(' ');
  let line = '';
  let yy = y;
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length * 6 * size > width && line) {
      drawText(ctx, line, x, yy, size, color);
      yy += 10 * size;
      line = word;
    } else line = next;
  }
  if (line) drawText(ctx, line, x, yy, size, color);
}
