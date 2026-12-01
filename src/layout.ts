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
  battle: { x: 48, y: 508, w: 294, h: 54 },
  host: { x: 48, y: 572, w: 294, h: 48 },
  join: { x: 48, y: 630, w: 294, h: 46 },
  deck: { x: 48, y: 688, w: 140, h: 46 },
  help: { x: 202, y: 688, w: 140, h: 46 },
  mute: { x: 338, y: 12, w: 40, h: 36 },
};

export const HELP = {
  next: { x: 48, y: 700, w: 294, h: 50 },
  back: { x: 48, y: 760, w: 294, h: 42 },
};

export function deckCell(i: number): Rect {
  const col = i % 2;
  const row = Math.floor(i / 2);
  return { x: 10 + col * 186, y: 58 + row * 78, w: 178, h: 72 };
}

export const DECK = {
  detail: { x: 10, y: 530, w: 370, h: 150 },
  presets: [
    { x: 10, y: 690, w: 118, h: 36 },
    { x: 136, y: 690, w: 118, h: 36 },
    { x: 262, y: 690, w: 118, h: 36 },
  ] as Rect[],
  back: { x: 10, y: 740, w: 370, h: 48 },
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
  mute: { x: 330, y: 6, w: 52, h: 28 },
  next: { x: 6, y: 656, w: 50, h: 88 },
  elixir: { x: 8, y: 778, w: 374, h: 32 },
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
