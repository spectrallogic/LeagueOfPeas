import type { CardId } from './cards';
import { tiledArena } from './sheets';
import { ARENA_H, ARENA_W, LANE_X, RIVER_Y0, RIVER_Y1 } from './world';

const INK = '#102016';
const P0 = '#143528';
const P1 = '#1f6b45';
const P2 = '#3eaf6d';
const P3 = '#d8ffe6';
const CREAM = '#f6fff8';
const GOLD = '#ffc857';
const RED = '#e63946';
const BLUE = '#3ec6ff';
const WOOD = '#8d5a32';
const STEEL = '#d5dde3';
const CLOTH = '#6b4a2e';

type Pen = {
  dot: (x: number, y: number, c: string) => void;
  rect: (x: number, y: number, w: number, h: number, c: string) => void;
  blob: (cx: number, cy: number, r: number, c: string) => void;
};

function pen(ctx: CanvasRenderingContext2D, s: number, ox: number, oy: number): Pen {
  return {
    dot(x, y, c) {
      ctx.fillStyle = c;
      ctx.fillRect(ox + x * s, oy + y * s, s, s);
    },
    rect(x, y, w, h, c) {
      ctx.fillStyle = c;
      ctx.fillRect(ox + x * s, oy + y * s, w * s, h * s);
    },
    blob(cx, cy, r, c) {
      for (let y = -r; y <= r; y++) {
        for (let x = -r; x <= r; x++) {
          if (x * x + y * y <= r * r + r * 0.2) {
            ctx.fillStyle = c;
            ctx.fillRect(ox + (cx + x) * s, oy + (cy + y) * s, s, s);
          }
        }
      }
    },
  };
}

const cache = new Map<string, HTMLCanvasElement>();

export function unitSprite(card: CardId, team: 0 | 1, frame: number, tier: 1 | 2, aimUp: boolean): HTMLCanvasElement {
  const key = `${card}:${team}:${frame}:${tier}:${aimUp ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 144;
  const ctx = canvas.getContext('2d')!;
  const raw = pen(ctx, 2, 64, 84);
  const p: Pen = {
    dot: (x, y, c) => raw.dot(x * 2, y * 2, c),
    rect: (x, y, w, h, c) => raw.rect(x * 2, y * 2, Math.max(1, w * 2), Math.max(1, h * 2), c),
    blob: (cx, cy, r, c) => raw.blob(cx * 2, cy * 2, r * 2, c),
  };
  const attack = frame >= 4;
  const step = frame % 4;
  paint(p, card, team === 0 ? RED : BLUE, step, attack, aimUp);
  raw.dot(-10, -8, P3);
  raw.dot(6, -6, 'rgba(255,255,255,0.0)');
  if (attack) raw.rect(8, -4, 3, 2, CREAM);
  if (tier === 2) {
    p.rect(-8, -16, 3, 3, GOLD);
    p.rect(-5, -18, 3, 5, GOLD);
    p.rect(-2, -16, 3, 3, GOLD);
    p.dot(-4, -17, CREAM);
    raw.rect(-18, -30, 2, 6, GOLD);
    raw.rect(-14, -34, 6, 2, GOLD);
  }
  const fitted = fitSprite(canvas);
  cache.set(key, fitted);
  return fitted;
}

/** Crop transparent padding so the silhouette fills the hand and the field. */
function fitSprite(src: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = src.getContext('2d');
  if (!ctx) return src;
  const { width, height } = src;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 20) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX) return src;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const size = 96;
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const o = out.getContext('2d');
  if (!o) return src;
  o.imageSmoothingEnabled = false;
  const pad = 4;
  const scale = Math.min((size - pad * 2) / bw, (size - pad * 2) / bh);
  const dw = Math.max(1, Math.round(bw * scale));
  const dh = Math.max(1, Math.round(bh * scale));
  o.drawImage(src, minX, minY, bw, bh, Math.round((size - dw) / 2), Math.round((size - dh) / 2), dw, dh);
  return out;
}

export type FaceId = 'sprout' | 'captain' | 'clerk' | 'knight' | 'queen' | 'cpu';

export function portrait(face: FaceId, frame: number): HTMLCanvasElement {
  const key = `face:${face}:${frame % 4}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  const card: CardId =
    face === 'captain' ? 'stretch' : face === 'clerk' ? 'clerk' : face === 'knight' ? 'knight' : face === 'queen' ? 'queen' : 'soldier';
  const body = unitSprite(card, face === 'cpu' ? 1 : 0, frame % 4, face === 'queen' ? 2 : 1, true);
  ctx.drawImage(body, 8, 4, 80, 88);
  if (face === 'cpu') {
    ctx.fillStyle = '#ffc857';
    ctx.fillRect(28, 18, 40, 8);
    ctx.fillStyle = '#102016';
    ctx.fillRect(34, 20, 8, 4);
    ctx.fillRect(54, 20, 8, 4);
  }
  cache.set(key, canvas);
  return canvas;
}

function paint(p: Pen, card: CardId, team: string, step: number, attack: boolean, aimUp: boolean) {
  const dir = aimUp ? -1 : 1;
  switch (card) {
    case 'rook':
      return paintRook(p, team, step, dir);
    case 'knight':
      return paintKnight(p, team, step, dir);
    case 'podlings':
      return paintPod(p, team, step);
    case 'meteor':
      return paintMeteor(p);
    case 'pawn':
      return paintPawn(p, team, step);
    case 'queen':
      return paintQueen(p, team, step, dir);
    case 'kinglet':
      return paintKinglet(p, team, step);
    case 'butter':
      return paintButter(p, step);
    case 'jester':
      return paintJester(p, team, step, dir);
    case 'fence':
      return paintFence(p, team, step);
    case 'whistle':
      return paintWhistle(p, team, step, dir);
    case 'catapult':
      return paintCatapult(p, team, step, dir);
    case 'pickle':
      return paintPickle(p, team, step);
    case 'dizzy':
      return paintDizzy(p, team, step, attack);
    case 'compost':
      return paintCompost(p, step);
    case 'mouse':
    case 'carrot':
    case 'turret':
    case 'berry':
    case 'snare':
    case 'briar':
    case 'tomato':
    case 'pollen':
    case 'beetle':
    case 'glaze':
    case 'thorn':
    case 'box':
      return paintExtra(p, card, team, step, dir);
    case 'soldier':
    case 'archer':
    case 'bishop':
    case 'stretch':
    case 'triblade':
    case 'clerk':
    case 'tank':
      return paintPea(p, card, team, step, attack, dir);
    default: {
      const unknown: never = card;
      return unknown;
    }
  }
}

function paintPea(
  p: Pen,
  card: 'soldier' | 'archer' | 'bishop' | 'stretch' | 'triblade' | 'clerk' | 'tank',
  team: string,
  step: number,
  attack: boolean,
  dir: number,
) {
  const r = card === 'tank' ? 8 : 6;
  const cy = card === 'tank' ? -2 : -3;
  legs(p, step, card === 'tank' ? 5 : 3);
  p.blob(0, cy, r + 1, INK);
  p.blob(-1, cy - 1, r, P1);
  p.blob(-2, cy - 2, Math.max(2, r - 3), P2);
  p.dot(-3, cy - 3, P3);
  eyes(p, cy, attack);
  p.rect(-4, cy + 2, 8, 2, team);
  if (card === 'soldier') {
    p.rect(-5, cy - r - 1, 10, 3, STEEL);
    p.rect(-1, cy - r - 4, 2, 3, STEEL);
    p.rect(dir === -1 ? 5 : -7, cy + dir * 2, 2, dir === -1 ? -8 : 8, WOOD);
    p.rect(dir === -1 ? 4 : -8, cy + (dir === -1 ? -10 : 8), 4, 2, STEEL);
  } else if (card === 'archer') {
    p.rect(-6, cy - r, 4, 2, P0);
    p.rect(6, cy - 2, 2, 8, WOOD);
    p.dot(7, cy - 3, WOOD);
    p.dot(7, cy + 6, WOOD);
    p.rect(6, cy, 2, 2, team);
  } else if (card === 'bishop') {
    p.rect(-3, cy - r - 6, 6, 6, CREAM);
    p.rect(-1, cy - r - 9, 2, 4, GOLD);
    p.rect(-4, cy - r - 2, 8, 2, team);
    p.rect(5, cy - 6, 2, 10, GOLD);
  } else if (card === 'stretch') {
    p.rect(-7, cy - r - 2, 14, 3, INK);
    p.rect(-5, cy - r - 1, 10, 2, '#f4f1de');
    p.rect(-6, cy - r + 1, 3, 2, INK);
    p.rect(1, cy - 1, 4, 3, P0);
    p.rect(-8, cy + 1, 3, 2, P2);
    p.rect(6, cy + 1, 3, 2, P2);
  } else if (card === 'triblade') {
    p.rect(-6, cy - r + 1, 12, 2, RED);
    p.rect(-7, cy - 1, 2, 7, STEEL);
    p.rect(5, cy - 3, 2, 8, STEEL);
    p.rect(1, cy - 6, 2, 6, STEEL);
  } else if (card === 'clerk') {
    p.rect(-6, cy - r - 1, 12, 3, '#355070');
    p.rect(-1, cy - r - 3, 2, 2, '#355070');
    p.rect(-3, cy + 1, 6, 4, '#355070');
    p.rect(6, cy - 1, 5, 7, STEEL);
    p.rect(6, cy - 1, 5, 2, RED);
    p.dot(8, cy + 3, GOLD);
  } else {
    p.rect(-4, cy - r - 2, 3, 3, GOLD);
    p.rect(-1, cy - r - 5, 3, 6, GOLD);
    p.rect(2, cy - r - 2, 3, 3, GOLD);
    p.rect(-6, cy + 2, 12, 3, '#f4e1b5');
    p.dot(-4, cy + 3, GOLD);
  }
  if (attack && card !== 'tank') p.rect(5, cy, 4, 2, P3);
}

function paintMeteor(p: Pen) {
  p.blob(0, -1, 8, INK);
  p.blob(-1, -2, 7, '#3c096c');
  p.blob(-2, -3, 4, '#c77dff');
  p.dot(-4, -4, CREAM);
  p.rect(-10, 2, 5, 2, GOLD);
  p.rect(6, 5, 4, 2, RED);
  p.rect(-6, 6, 3, 2, P2);
}

function paintPawn(p: Pen, team: string, step: number) {
  const bob = step % 2;
  p.rect(-5, 4, 3, 5, INK);
  p.rect(2, 4 + bob, 3, 5, INK);
  p.rect(-6, 2, 12, 3, team);
  p.rect(-5, -2, 10, 5, CREAM);
  p.rect(-3, -6, 6, 5, '#e7e2d4');
  p.blob(0, -9, 4, INK);
  p.blob(0, -10, 3, CREAM);
  p.dot(-2, -10, INK);
  p.dot(1, -10, INK);
}

function paintQueen(p: Pen, team: string, step: number, dir: number) {
  const bob = step % 2;
  legs(p, step, 4);
  p.rect(-7, -6 + bob, 14, 12, '#5a189a');
  p.rect(-6, -5 + bob, 12, 4, '#c77dff');
  p.rect(-5, -1 + bob, 10, 2, team);
  p.blob(0, -12 + bob, 5, INK);
  p.blob(0, -13 + bob, 4, P2);
  eyes(p, -12 + bob, false);
  p.rect(-7, -18 + bob, 3, 5, GOLD);
  p.rect(-2, -20 + bob, 4, 7, GOLD);
  p.rect(4, -18 + bob, 3, 5, GOLD);
  p.dot(-6, -18 + bob, CREAM);
  p.dot(0, -20 + bob, CREAM);
  p.dot(5, -18 + bob, CREAM);
  p.rect(dir === -1 ? -12 : 8, -8 + bob, 3, 10, GOLD);
  p.blob(dir === -1 ? -11 : 9, -10 + bob, 2, '#c77dff');
}

function paintKinglet(p: Pen, team: string, step: number) {
  const bob = step % 2;
  legs(p, step, 4);
  p.blob(0, -4 + bob, 7, INK);
  p.blob(0, -5 + bob, 6, '#7dba6a');
  p.rect(-4, -2 + bob, 8, 2, team);
  eyes(p, -5 + bob, false);
  p.rect(-4, -1 + bob, 8, 6, CREAM);
  p.rect(-1, -1 + bob, 2, 6, RED);
  p.rect(-4, 1 + bob, 8, 2, RED);
  p.rect(-6, -14 + bob, 3, 4, GOLD);
  p.rect(-1, -16 + bob, 3, 6, GOLD);
  p.rect(3, -14 + bob, 3, 4, GOLD);
  p.rect(-1, -12 + bob, 3, 3, GOLD);
}

function paintButter(p: Pen, step: number) {
  const bob = step % 2;
  p.rect(-8, 2, 16, 3, WOOD);
  p.rect(-7, -6 + bob, 14, 8, '#e6b800');
  p.rect(-7, -6 + bob, 14, 2, '#fff3bf');
  p.rect(-5, -4 + bob, 4, 2, '#fff3bf');
  p.rect(2, 0 + bob, 3, 2, '#c4920a');
  p.rect(4, 2, 2, 3, '#e6b800');
}

function paintJester(p: Pen, team: string, step: number, dir: number) {
  const bob = step % 2;
  legs(p, step, 3);
  p.rect(-7, -8 + bob, 7, 12, '#7b2cbf');
  p.rect(0, -8 + bob, 7, 12, GOLD);
  p.rect(-7, -2 + bob, 14, 2, team);
  p.blob(0, -12 + bob, 4, INK);
  p.blob(-2, -13 + bob, 2, '#7b2cbf');
  p.blob(2, -13 + bob, 2, GOLD);
  p.dot(-2, -12 + bob, CREAM);
  p.dot(2, -12 + bob, CREAM);
  p.rect(-10, -16 + bob, 4, 6, '#7b2cbf');
  p.rect(-2, -18 + bob, 4, 7, GOLD);
  p.rect(6, -15 + bob, 4, 6, RED);
  p.blob(-8, -17 + bob, 2, GOLD);
  p.blob(0, -19 + bob, 2, RED);
  p.blob(8, -16 + bob, 2, '#7b2cbf');
  p.rect(dir === -1 ? -4 : 2, -6 + bob, 3, 2, INK);
}

function paintFence(p: Pen, team: string, step: number) {
  const bob = step % 2;
  p.rect(-12, -8 + bob, 3, 16, WOOD);
  p.rect(-4, -12 + bob, 3, 20, '#6b3e26');
  p.rect(4, -8 + bob, 3, 16, WOOD);
  p.rect(10, -11 + bob, 3, 18, '#6b3e26');
  p.rect(-12, -2 + bob, 25, 3, '#a97142');
  p.rect(-12, 4 + bob, 25, 2, team);
  p.blob(-1, -6 + bob, 3, P1);
  p.dot(-2, -7 + bob, INK);
  p.dot(0, -7 + bob, INK);
  p.rect(-12, -10 + bob, 3, 2, WOOD);
  p.rect(-4, -14 + bob, 3, 2, '#6b3e26');
  p.rect(4, -10 + bob, 3, 2, WOOD);
  p.rect(10, -13 + bob, 3, 2, '#6b3e26');
}

function paintWhistle(p: Pen, team: string, step: number, dir: number) {
  const bob = step % 2;
  legs(p, step, 3);
  p.rect(-6, -8 + bob, 12, 3, INK);
  p.rect(-6, -5 + bob, 12, 3, CREAM);
  p.rect(-6, -2 + bob, 12, 3, INK);
  p.rect(-6, 1 + bob, 12, 3, CREAM);
  p.rect(-6, 3 + bob, 12, 2, team);
  p.blob(0, -12 + bob, 5, INK);
  p.blob(0, -13 + bob, 4, P2);
  eyes(p, -12 + bob, false);
  p.rect(dir === -1 ? -9 : 4, -12 + bob, 5, 2, STEEL);
  p.blob(dir === -1 ? -10 : 9, -11 + bob, 2, STEEL);
  p.rect(dir === -1 ? -14 : 10, -14 + bob, 3, 1, P3);
  p.rect(dir === -1 ? -15 : 12, -11 + bob, 3, 1, P3);
}

function paintCatapult(p: Pen, team: string, step: number, dir: number) {
  const bob = step % 2;
  const arm = dir === -1 ? -1 : 1;
  p.rect(-10, 4, 20, 3, WOOD);
  p.rect(-8, -4, 3, 8, '#6b3e26');
  p.rect(5, -4, 3, 8, '#6b3e26');
  p.rect(-8, -2, 16, 2, team);
  p.rect(arm === -1 ? -12 : 2, -10 + bob, 12, 2, WOOD);
  p.blob(arm === -1 ? -12 : 12, -12 + bob, 4, '#4caf50');
  p.blob(arm === -1 ? -13 : 11, -13 + bob, 2, '#2e7d32');
  p.rect(arm === -1 ? -10 : 8, -16 + bob, 3, 3, '#81c784');
  p.blob(-2, -6, 3, P1);
  p.dot(-3, -7, INK);
  p.dot(-1, -7, INK);
}

function paintPickle(p: Pen, team: string, step: number) {
  const bob = step % 2;
  p.rect(-3, 6, 2, 4, INK);
  p.rect(1, 6 + bob, 2, 4, INK);
  p.rect(-4, -14 + bob, 8, 20, '#1b4332');
  p.rect(-3, -16 + bob, 6, 18, '#2d6a4f');
  p.rect(-2, -12 + bob, 4, 10, '#40916c');
  p.dot(-2, -14 + bob, '#95d5b2');
  p.dot(1, -8 + bob, '#95d5b2');
  p.dot(-1, -2 + bob, '#95d5b2');
  p.rect(-3, -4 + bob, 6, 2, team);
  p.dot(-2, -8 + bob, CREAM);
  p.dot(1, -8 + bob, CREAM);
  p.dot(-2, -7 + bob, INK);
  p.dot(1, -7 + bob, INK);
  p.rect(-1, -18 + bob, 2, 3, '#95d5b2');
}

function paintDizzy(p: Pen, team: string, step: number, attack: boolean) {
  const spin = step % 2 ? 2 : -2;
  legs(p, step, 3);
  p.blob(spin, -4, 7, INK);
  p.blob(spin, -5, 6, '#e85d04');
  p.blob(spin - 2, -7, 3, '#ffba08');
  p.rect(-5, -2, 10, 2, team);
  p.rect(-4 + spin, -6, 3, 3, CREAM);
  p.rect(1 + spin, -6, 3, 3, CREAM);
  p.dot(-3 + spin, -5, INK);
  p.dot(2 + spin, -5, INK);
  p.rect(-4 + spin, -4, 2, 1, '#e85d04');
  p.rect(2 + spin, -4, 2, 1, '#e85d04');
  p.rect(-12, -8, 4, 2, P3);
  p.rect(8, -2, 4, 2, P3);
  if (attack) p.rect(-3, 0, 6, 2, INK);
}

function paintExtra(
  p: Pen,
  card: 'mouse' | 'carrot' | 'turret' | 'berry' | 'snare' | 'briar' | 'tomato' | 'pollen' | 'beetle' | 'glaze' | 'thorn' | 'box',
  team: string,
  step: number,
  dir: number,
) {
  const bob = step % 2;
  if (card === 'mouse') {
    legs(p, step, 2);
    p.blob(0, -4 + bob, 4, '#6b625c');
    p.blob(-1, -5 + bob, 3, '#d9d3cf');
    p.rect(-6, -8 + bob, 3, 3, '#6b625c');
    p.rect(3, -8 + bob, 3, 3, '#6b625c');
    p.dot(-2, -5 + bob, INK);
    p.dot(1, -5 + bob, INK);
    p.rect(dir === -1 ? -8 : 4, -2, 4, 1, '#c4b8b0');
    return;
  }
  if (card === 'carrot') {
    legs(p, step, 3);
    p.rect(-3, -14 + bob, 6, 16, '#e85d04');
    p.rect(-2, -12 + bob, 2, 10, '#ffb703');
    p.rect(-4, -16 + bob, 8, 3, '#2d6a4f');
    p.rect(-1, -4, 2, 8, team);
    p.dot(-2, -8, INK);
    p.dot(1, -8, CREAM);
    return;
  }
  if (card === 'turret') {
    p.rect(-8, -2, 16, 10, WOOD);
    p.rect(-7, -8, 14, 7, '#6b3e26');
    p.rect(dir === -1 ? -12 : 4, -7 + bob, 8, 3, STEEL);
    p.rect(-3, -12, 6, 4, P1);
    p.dot(-1, -10, INK);
    p.dot(1, -10, INK);
    p.rect(-8, 6, 16, 2, team);
    return;
  }
  if (card === 'berry') {
    p.blob(-4, -2 + bob, 4, '#1d4e89');
    p.blob(3, -1 + bob, 4, '#3d5a80');
    p.blob(0, -6 + bob, 4, '#48cae4');
    p.dot(-5, -3, CREAM);
    p.dot(2, -2, CREAM);
    p.rect(-2, -9, 4, 2, P2);
    return;
  }
  if (card === 'snare') {
    p.blob(0, 0, 8, '#6b4a2e');
    p.blob(0, -1, 5, '#8d6a45');
    p.rect(-8, -2 + bob, 5, 2, '#4a3728');
    p.rect(3, 1 + bob, 6, 2, '#4a3728');
    p.rect(-2, -7, 2, 5, '#2d6a4f');
    return;
  }
  if (card === 'briar') {
    p.rect(-10, -2, 20, 10, '#1b4332');
    p.rect(-8, -8 + bob, 4, 8, '#2d6a4f');
    p.rect(-1, -10 + bob, 4, 10, '#40916c');
    p.rect(5, -7 + bob, 4, 8, '#1b4332');
    p.dot(-6, -8, RED);
    p.dot(2, -10, RED);
    p.dot(7, -6, RED);
    p.rect(-10, 6, 20, 2, team);
    return;
  }
  if (card === 'tomato') {
    legs(p, step, 3);
    p.blob(0, -4 + bob, 6, '#d00000');
    p.blob(-1, -5 + bob, 4, '#e85d04');
    p.rect(-2, -10 + bob, 4, 3, '#2d6a4f');
    eyes(p, -4 + bob, false);
    p.rect(dir === -1 ? -8 : 4, -2, 4, 3, RED);
    return;
  }
  if (card === 'pollen') {
    p.blob(0, -2, 7, '#ffe66d');
    p.blob(-4, 1 + bob, 3, '#fff3bf');
    p.blob(4, -4 + bob, 3, '#ffd60a');
    p.dot(-2, -3, '#f4e1b5');
    p.dot(2, -1, CREAM);
    return;
  }
  if (card === 'beetle') {
    legs(p, step, 4);
    p.blob(0, -3 + bob, 7, '#3d2b1f');
    p.blob(-1, -4 + bob, 5, '#6b4a2e');
    p.rect(-6, -2, 12, 2, team);
    p.dot(-3, -4, CREAM);
    p.dot(2, -4, CREAM);
    p.rect(-2, -10, 4, 3, INK);
    return;
  }
  if (card === 'glaze') {
    p.rect(-7, -4 + bob, 14, 8, '#ff8fab');
    p.rect(-6, -6 + bob, 8, 3, '#ffc2d4');
    p.dot(-2, -2, CREAM);
    p.dot(3, 0, '#fff3bf');
    return;
  }
  if (card === 'thorn') {
    legs(p, step, 3);
    p.blob(0, -3 + bob, 6, '#2d6a4f');
    p.blob(-1, -4 + bob, 4, '#52b788');
    p.rect(-8, -4, 3, 3, '#95d5b2');
    p.rect(5, -6, 3, 3, '#95d5b2');
    p.rect(-2, -10, 3, 3, '#95d5b2');
    eyes(p, -3 + bob, false);
    p.rect(-4, 1, 8, 2, team);
    return;
  }
  p.rect(-8, -4, 16, 12, '#c4a574');
  p.rect(-6, -8 + bob, 8, 5, WOOD);
  p.rect(-2, -2, 4, 4, P2);
  p.dot(-1, -1, INK);
  p.rect(2, 0, 4, 3, '#ffc857');
  p.rect(-8, 6, 16, 2, team);
}

function paintCompost(p: Pen, step: number) {
  const bob = step % 2;
  p.blob(0, 0, 8, '#4a3728');
  p.blob(-2, -1, 6, '#6b4a2e');
  p.blob(2, 1, 4, '#3d5a2a');
  p.rect(-6, -4 + bob, 6, 2, GOLD);
  p.rect(-4, -6 + bob, 2, 2, GOLD);
  p.rect(2, -3, 4, 4, RED);
  p.rect(3, -5, 2, 2, '#6b4a2e');
  p.dot(-8, -8 + bob, INK);
  p.dot(7, -7 + bob, INK);
  p.rect(-8, -6 + bob, 2, 1, P3);
  p.rect(7, -5 + bob, 2, 1, P3);
}

function legs(p: Pen, step: number, spread: number) {
  const phase = [
    [0, 2],
    [2, 0],
    [1, -1],
    [-1, 2],
  ][step % 4];
  const a = phase[0];
  const b = phase[1];
  p.rect(-spread, 4, 3, 5 + a, INK);
  p.rect(spread - 2, 4, 3, 5 + b, INK);
  p.rect(-spread, 8 + Math.max(0, a), 3, 2, '#6b4a2e');
  p.rect(spread - 2, 8 + Math.max(0, b), 3, 2, '#6b4a2e');
}

function eyes(p: Pen, cy: number, attack: boolean) {
  p.rect(-4, cy - 1, 2, 2, CREAM);
  p.rect(2, cy - 1, 2, 2, CREAM);
  p.dot(-3, cy, INK);
  p.dot(3, cy, INK);
  if (attack) p.rect(-2, cy + 3, 4, 2, '#0d1f16');
  else p.rect(-2, cy + 3, 3, 1, P0);
}

function paintPod(p: Pen, team: string, step: number) {
  const y = step ? 1 : 0;
  p.blob(0, y, 5, INK);
  p.blob(-1, y - 1, 4, P2);
  p.dot(-2, y - 2, P3);
  p.dot(-2, y, INK);
  p.dot(1, y, INK);
  p.rect(-1, y - 6, 2, 3, P1);
  p.rect(0, y - 5, 3, 2, P2);
  p.rect(-2, y + 3, 4, 1, team);
}

function paintKnight(p: Pen, team: string, step: number, dir: number) {
  const face = dir === -1 ? -1 : 1;
  legs(p, step, 4);
  p.blob(0, 0, 6, INK);
  p.blob(-1, -1, 5, P1);
  // neck and head
  p.rect(face * 2, -10, face * 6, 6, INK);
  p.rect(face * 3, -12, face * 5, 4, P1);
  p.rect(face * 6, -8, face * 4, 3, P2);
  p.dot(face * 5, -9, CREAM);
  p.rect(-2, -8, 3, 4, STEEL);
  p.rect(-1, -12, 2, 4, GOLD);
  p.rect(-4, 1, 8, 2, team);
}

function paintRook(p: Pen, team: string, step: number, dir: number) {
  const bob = step ? 1 : 0;
  p.rect(-4, 6, 3, 4, INK);
  p.rect(2, 6 + bob, 3, 4, INK);
  p.rect(-8, -8 + bob, 16, 14, INK);
  p.rect(-7, -7 + bob, 14, 12, '#6d645c');
  p.rect(-7, -12 + bob, 3, 5, '#6d645c');
  p.rect(-2, -12 + bob, 4, 5, '#6d645c');
  p.rect(4, -12 + bob, 3, 5, '#6d645c');
  p.rect(-3, -2 + bob, 6, 6, '#2b2622');
  p.rect(-8, -4 + bob, 16, 2, team);
  p.rect(dir === -1 ? -2 : 5, -14 + bob, 2, 4, team);
}

let arena: HTMLCanvasElement | null = null;

export function arenaBackground(): HTMLCanvasElement {
  const tiled = tiledArena();
  if (tiled) return tiled;
  if (arena) return arena;
  const c = document.createElement('canvas');
  c.width = ARENA_W;
  c.height = ARENA_H;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < ARENA_H; y += 2) {
    for (let x = 0; x < ARENA_W; x += 2) {
      const n = (x * 13 + y * 17) % 23;
      ctx.fillStyle = n < 3 ? '#243818' : n > 19 ? '#4f7a38' : '#3a5a28';
      ctx.fillRect(x, y, 2, 2);
      if (n === 7) {
        ctx.fillStyle = '#f2d16b';
        ctx.fillRect(x + 1, y + 1, 2, 2);
      } else if (n === 11) {
        ctx.fillStyle = '#d96c8a';
        ctx.fillRect(x + 1, y, 2, 2);
      }
    }
  }
  for (const lane of LANE_X) {
    ctx.fillStyle = '#8d6a45';
    ctx.fillRect(lane - 18, 0, 36, ARENA_H);
    ctx.fillStyle = '#a98467';
    for (let y = 0; y < ARENA_H; y += 8) ctx.fillRect(lane - 16, y, 32, 4);
  }
  ctx.fillStyle = '#145f86';
  ctx.fillRect(0, RIVER_Y0, ARENA_W, RIVER_Y1 - RIVER_Y0);
  ctx.fillStyle = '#1d4e89';
  for (let x = 0; x < ARENA_W; x += 10) ctx.fillRect(x, RIVER_Y0 + 6, 6, 4);
  for (const lane of LANE_X) {
    ctx.fillStyle = '#6f4e37';
    ctx.fillRect(lane - 22, RIVER_Y0 - 2, 44, RIVER_Y1 - RIVER_Y0 + 4);
    ctx.fillStyle = '#c4a574';
    for (let i = 0; i < 5; i++) ctx.fillRect(lane - 20, RIVER_Y0 + i * 8, 40, 5);
  }
  arena = c;
  return c;
}
