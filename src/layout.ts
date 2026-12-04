export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const VW = 390;
export const VH = 844;

export const ARENA = { x: 11, y: 40, w: 368, h: 600 };

export const TITLE = {
  battle: { x: 48, y: 508, w: 294, h: 42 },
  find: { x: 48, y: 556, w: 294, h: 42 },
  host: { x: 48, y: 604, w: 294, h: 40 },
  join: { x: 48, y: 650, w: 294, h: 38 },
  deck: { x: 48, y: 696, w: 140, h: 40 },
  help: { x: 202, y: 696, w: 140, h: 40 },
  mute: { x: 338, y: 12, w: 40, h: 36 },
};

export const FACES = ['sprout', 'captain', 'clerk', 'knight', 'queen'] as const;
export type FaceId = (typeof FACES)[number] | 'cpu';

export function faceSlot(i: number): Rect {
  return { x: 28 + i * 68, y: 468, w: 60, h: 40 };
}

export const HELP = {
  next: { x: 48, y: 700, w: 294, h: 50 },
  back: { x: 48, y: 760, w: 294, h: 42 },
};

export function deckCell(i: number, scroll = 0): Rect {
  const col = i % 2;
  const row = Math.floor(i / 2);
  return { x: 8 + col * 188, y: 154 + row * 66 - scroll, w: 180, h: 62 };
}

export const DECK_CLIP = { y0: 148, y1: 520 };

export function deckScrollMax(count: number): number {
  const rows = Math.ceil(count / 2);
  return Math.max(0, 154 + rows * 66 - DECK_CLIP.y1);
}

export const DECK = {
  detail: { x: 10, y: 528, w: 370, h: 96 },
  presets: [
    { x: 10, y: 634, w: 118, h: 36 },
    { x: 136, y: 634, w: 118, h: 36 },
    { x: 262, y: 634, w: 118, h: 36 },
  ] as Rect[],
  back: { x: 10, y: 682, w: 370, h: 48 },
};

export const LOBBY = {
  qr: { x: 85, y: 176, w: 220, h: 220 },
  copy: { x: 40, y: 560, w: 310, h: 48 },
  share: { x: 40, y: 618, w: 310, h: 48 },
  cancel: { x: 40, y: 678, w: 310, h: 44 },
};

export const JOIN = {
  field: { x: 40, y: 300, w: 310, h: 52 },
  go: { x: 40, y: 368, w: 310, h: 50 },
  cancel: { x: 40, y: 432, w: 310, h: 44 },
  retry: { x: 40, y: 430, w: 310, h: 50 },
  cancelBusy: { x: 40, y: 492, w: 310, h: 44 },
};

export const MATCH = {
  leave: { x: 8, y: 6, w: 52, h: 28 },
  mute: { x: 262, y: 6, w: 52, h: 28 },
  rival: { x: 328, y: 2, w: 58, h: 36 },
  next: { x: 6, y: 656, w: 50, h: 88 },
  elixir: { x: 8, y: 778, w: 374, h: 32 },
  retry: { x: 48, y: 390, w: 294, h: 48 },
  banner: { x: 16, y: 336, w: 358, h: 36 },
  status: { x: 40, y: 600, w: 310, h: 32 },
};

export function handSlot(i: number): Rect {
  return { x: 60 + i * 82, y: 648, w: 76, h: 104 };
}

export const END = {
  rematch: { x: 48, y: 560, w: 294, h: 52 },
  menu: { x: 48, y: 624, w: 294, h: 46 },
};

export const CONFIRM = {
  yes: { x: 36, y: 430, w: 150, h: 48 },
  no: { x: 204, y: 430, w: 150, h: 48 },
};

export function hit(r: Rect, x: number, y: number): boolean {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}
