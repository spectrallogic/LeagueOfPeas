import { CARDS, type CardId } from './cards';

export const ARENA_W = 368;
export const ARENA_H = 600;
export const RIVER_Y0 = 282;
export const RIVER_Y1 = 318;
export const COLS = 8;
export const ROWS = 12;
export const CELL_W = ARENA_W / COLS;
export const CELL_H = ARENA_H / ROWS;

export type PlayerId = 0 | 1;
export type TowerKind = 'princess' | 'king';

export interface TowerSpot {
  owner: PlayerId;
  kind: TowerKind;
  x: number;
  y: number;
}

/** Lane centers line up with the princess towers. */
export const LANE_X: [number, number] = [CELL_W * 1.5, ARENA_W - CELL_W * 1.5];

export const TOWER_SPOTS: TowerSpot[] = [
  { owner: 0, kind: 'princess', x: LANE_X[0], y: 508 },
  { owner: 0, kind: 'princess', x: LANE_X[1], y: 508 },
  { owner: 0, kind: 'king', x: ARENA_W / 2, y: 556 },
  { owner: 1, kind: 'princess', x: LANE_X[0], y: 92 },
  { owner: 1, kind: 'princess', x: LANE_X[1], y: 92 },
  { owner: 1, kind: 'king', x: ARENA_W / 2, y: 44 },
];

export const PRINCESS_HP = 1460;
export const KING_HP = 2480;
export const PRINCESS_DMG = 68;
export const KING_DMG = 82;
export const PRINCESS_PERIOD = 0.88;
export const KING_PERIOD = 0.78;
export const PRINCESS_RANGE = 158;
export const KING_RANGE = 172;

export function clamp(n: number, a: number, b: number): number {
  return n < a ? a : n > b ? b : n;
}

export function inArena(x: number, y: number, margin = 0): boolean {
  return x >= margin && y >= margin && x <= ARENA_W - margin && y <= ARENA_H - margin;
}

export function ownHalf(owner: PlayerId, y: number): boolean {
  return owner === 0 ? y >= RIVER_Y1 + 8 : y <= RIVER_Y0 - 8;
}

/** 180° board flip. It is its own inverse, so view→sim uses the same call. */
export function flip(x: number, y: number, me: PlayerId): { x: number; y: number } {
  if (me === 0) return { x, y };
  return { x: ARENA_W - x, y: ARENA_H - y };
}

export function nearOwnTower(owner: PlayerId, x: number, y: number, rad = 44): boolean {
  for (const s of TOWER_SPOTS) {
    if (s.owner !== owner) continue;
    const dx = s.x - x;
    const dy = s.y - y;
    if (dx * dx + dy * dy < rad * rad) return true;
  }
  return false;
}

export function isLegalDrop(owner: PlayerId, card: CardId, x: number, y: number): boolean {
  if (CARDS[card].kind === 'spell') return inArena(x, y, 14);
  return inArena(x, y, 18) && ownHalf(owner, y) && !nearOwnTower(owner, x, y, 46);
}

export function snapDrop(card: CardId, x: number, y: number): { x: number; y: number } {
  if (card === 'rook') {
    const lane = x < ARENA_W / 2 ? LANE_X[0] : LANE_X[1];
    return { x: lane, y: clamp(y, 20, ARENA_H - 20) };
  }
  if (card === 'knight' || card === 'bishop') {
    const c = clamp(Math.round(x / CELL_W - 0.5), 0, COLS - 1);
    const r = clamp(Math.round(y / CELL_H - 0.5), 0, ROWS - 1);
    return { x: (c + 0.5) * CELL_W, y: (r + 0.5) * CELL_H };
  }
  return { x, y };
}

export function nearestLegal(
  owner: PlayerId,
  card: CardId,
  x: number,
  y: number,
): { x: number; y: number } | null {
  const first = snapDrop(card, x, y);
  if (isLegalDrop(owner, card, first.x, first.y)) return first;
  for (let ring = 1; ring <= 10; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const p = snapDrop(card, x + dx * 22, y + dy * 22);
        if (isLegalDrop(owner, card, p.x, p.y)) return p;
      }
    }
  }
  return null;
}

export function cellOf(x: number, y: number): { c: number; r: number } {
  return {
    c: clamp(Math.floor(x / CELL_W), 0, COLS - 1),
    r: clamp(Math.floor(y / CELL_H), 0, ROWS - 1),
  };
}

export function cellCenter(c: number, r: number): { x: number; y: number } {
  return { x: (c + 0.5) * CELL_W, y: (r + 0.5) * CELL_H };
}

export const L_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 2],
  [1, -2],
  [-1, 2],
  [-1, -2],
  [2, 1],
  [2, -1],
  [-2, 1],
  [-2, -1],
];
