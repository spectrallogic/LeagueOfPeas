import type { CardId } from './cards';
import { ARENA_H, ARENA_W, LANE_X, RIVER_Y0, RIVER_Y1 } from './world';

/** One strip in public/sprites. The drawn sprites stay on if the file is missing. */
export interface SheetDef {
  file: string;
  frameW: number;
  frameH: number;
  frames: number;
}

export interface SheetAsset {
  file: string;
  kind: string;
  frameW: number;
  frameH: number;
  frames: number;
  cardId?: string;
  faceId?: string;
  team?: string;
  tower?: string;
  tile?: string;
}

export interface Bitmap {
  img: CanvasImageSource;
  frameW: number;
  frameH: number;
  frames: number;
}

const units = new Map<string, Bitmap>();
const cards = new Map<string, Bitmap>();
const spells = new Map<string, Bitmap>();
const towers = new Map<string, Bitmap>();
const tiles = new Map<string, Bitmap>();
const faces = new Map<string, Bitmap>();
let logo: Bitmap | null = null;
let arena: HTMLCanvasElement | null = null;
let hd = false;

let done = 0;
let total = 1;
let ready = false;

export function sheetProgress(): { done: number; total: number } {
  return { done, total };
}

export function sheetsReady(): boolean {
  return ready;
}

export function useHdSprites(): boolean {
  return hd;
}

function isSheet(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && typeof (value as { file?: unknown }).file === 'string';
}

function safeFile(file: string): boolean {
  if (!file || file.includes('..') || file.startsWith('/') || file.includes('\\')) return false;
  return /^[a-z0-9_@./-]+\.png$/i.test(file);
}

/** Flat `{ id: { file, frameW, frameH, frames } }` maps, used if a pack manifest is absent. */
export function parseManifest(raw: unknown): Record<string, SheetDef> {
  if (!raw || typeof raw !== 'object') return {};
  const root = raw as Record<string, unknown>;
  const flat = Object.entries(root).some(([id, value]) => !id.startsWith('_') && isSheet(value));
  const table =
    !flat && root.sheets && typeof root.sheets === 'object' ? (root.sheets as Record<string, unknown>) : root;
  const out: Record<string, SheetDef> = {};
  for (const [id, value] of Object.entries(table)) {
    if (id.startsWith('_') || !value || typeof value !== 'object') continue;
    const row = value as Record<string, unknown>;
    const file = typeof row.file === 'string' ? row.file : '';
    const frameW = Math.floor(Number(row.frameW));
    const frameH = Math.floor(Number(row.frameH));
    const count = Math.floor(Number(row.frames));
    if (!safeFile(file) || file.includes('/')) continue;
    if (frameW < 1 || frameH < 1 || count < 1) continue;
    if (frameW > 1024 || frameH > 1024 || count > 64) continue;
    out[id] = { file, frameW, frameH, frames: count };
  }
  return out;
}

/** Pack manifest: `{ assets: [{ file, kind, frame_w, frame_h, frames, card_id, ... }] }`. */
export function parsePack(raw: unknown): SheetAsset[] {
  if (!raw || typeof raw !== 'object') return [];
  const list = (raw as { assets?: unknown }).assets;
  if (!Array.isArray(list)) return [];
  const out: SheetAsset[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const file = typeof row.file === 'string' ? row.file : '';
    const frameW = Math.floor(Number(row.frame_w ?? row.frameW));
    const frameH = Math.floor(Number(row.frame_h ?? row.frameH));
    const frames = Math.floor(Number(row.frames));
    const kind = typeof row.kind === 'string' ? row.kind : '';
    if (!safeFile(file) || !kind) continue;
    if (frameW < 1 || frameH < 1 || frames < 1) continue;
    if (frameW > 1024 || frameH > 1024 || frames > 64) continue;
    out.push({
      file,
      kind,
      frameW,
      frameH,
      frames,
      cardId: typeof row.card_id === 'string' ? row.card_id : undefined,
      faceId: typeof row.face_id === 'string' ? row.face_id : undefined,
      team: typeof row.team === 'string' ? row.team : undefined,
      tower: typeof row.tower === 'string' ? row.tower : undefined,
      tile: typeof row.tile === 'string' ? row.tile : undefined,
    });
  }
  return out;
}

function isHdAsset(asset: SheetAsset): boolean {
  return asset.kind.endsWith('_hd') || asset.file.includes('@2x');
}

function pairKey(asset: SheetAsset): string {
  const kind = asset.kind.replace(/_hd$/, '');
  return [kind, asset.cardId ?? '', asset.faceId ?? '', asset.tower ?? '', asset.team ?? '', asset.tile ?? ''].join(':');
}

/** High-DPR phones get the @2x strips. Everyone else gets the 64px strips. */
export function selectAssets(all: SheetAsset[], wantHd: boolean): SheetAsset[] {
  const hdKeys = new Set(all.filter(isHdAsset).map(pairKey));
  return all.filter((asset) => {
    if (asset.kind === 'tower_archer') return false;
    const high = isHdAsset(asset);
    if (wantHd) return high || !hdKeys.has(pairKey(asset));
    return !high;
  });
}

function store(asset: SheetAsset, bmp: Bitmap) {
  const kind = asset.kind.replace(/_hd$/, '');
  if ((kind === 'unit' || kind === 'spell') && asset.cardId) {
    (kind === 'spell' ? spells : units).set(asset.cardId, bmp);
    return;
  }
  if (kind === 'card_portrait' && asset.cardId) {
    cards.set(asset.cardId, bmp);
    return;
  }
  if (kind === 'tower' && asset.tower && asset.team) {
    towers.set(`${asset.tower}:${asset.team}`, bmp);
    return;
  }
  if (kind === 'tile' && asset.tile) {
    tiles.set(asset.tile, bmp);
    return;
  }
  if (kind === 'rival_portrait' && asset.faceId) {
    faces.set(asset.faceId, bmp);
    return;
  }
  if (kind === 'logo') logo = bmp;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = window.setTimeout(() => reject(new Error('timeout')), 12000);
    img.onload = () => {
      window.clearTimeout(timer);
      if (img.decode) img.decode().then(() => resolve(img)).catch(() => resolve(img));
      else resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('img'));
    };
    img.src = url;
  });
}

function bitmapOf(img: HTMLImageElement, frames: number): Bitmap | null {
  if (img.naturalWidth < 8 || img.naturalHeight < 8) return null;
  return {
    img,
    frameW: Math.max(1, Math.round(img.naturalWidth / frames)),
    frameH: img.naturalHeight,
    frames,
  };
}

export function blit(
  ctx: CanvasRenderingContext2D,
  bmp: Bitmap,
  frame: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.imageSmoothingEnabled = false;
  const count = bmp.frames;
  const col = ((frame % count) + count) % count;
  ctx.drawImage(bmp.img, col * bmp.frameW, 0, bmp.frameW, bmp.frameH, x, y, w, h);
}

export function unitBitmap(card: CardId): Bitmap | null {
  return units.get(card) ?? null;
}

export function cardBitmap(card: CardId): Bitmap | null {
  return cards.get(card) ?? null;
}

export function spellBitmap(card: CardId): Bitmap | null {
  return spells.get(card) ?? null;
}

export function towerBitmap(kind: 'princess' | 'king', owner: 0 | 1): Bitmap | null {
  const team = owner === 0 ? 'red' : 'blue';
  const name = kind === 'king' ? 'king_tower' : 'princess_tower';
  return towers.get(`${name}:${team}`) ?? null;
}

export function faceBitmap(face: string): Bitmap | null {
  return faces.get(face) ?? null;
}

export function logoBitmap(): Bitmap | null {
  return logo;
}

function hash(x: number, y: number): number {
  return Math.abs((x * 374761393 + y * 668265263) | 0);
}

/** Bake the garden once. Tiles overlap and shift so the grid does not show. */
export function tiledArena(): HTMLCanvasElement | null {
  if (arena) return arena;
  if (!tiles.get('grass')) return null;
  const scale = hd ? 2 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = ARENA_W * scale;
  canvas.height = ARENA_H * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#3a5a28';
  ctx.fillRect(0, 0, ARENA_W, ARENA_H);
  const cell = 32;
  const step = 28;
  for (let y = -4; y < ARENA_H; y += step) {
    const row = Math.floor((y + 4) / step);
    for (let x = -4; x < ARENA_W; x += step) {
      const cx = x + cell / 2;
      const cy = y + cell / 2;
      const lane = LANE_X.some((lx) => Math.abs(cx - lx) < 24);
      const river = cy >= RIVER_Y0 - 4 && cy < RIVER_Y1 + 4;
      let tile = tiles.get('grass');
      let ox = row % 2 === 0 ? 0 : Math.floor(step / 2);
      if (lane) {
        tile = tiles.get('path') ?? tile;
        ox = 0;
      }
      if (river) {
        tile = tiles.get('river') ?? tile;
        ox = 0;
      }
      if (lane && river) {
        tile = tiles.get('bridge') ?? tile;
        ox = 0;
      }
      if (!tile) continue;
      const jx = (hash(x + 20, y + 7) % 3) - 1;
      const jy = (hash(y + 3, x + 11) % 3) - 1;
      blit(ctx, tile, 0, x + ox + jx, y + jy, cell + 2, cell + 2);
    }
  }
  if (bakeIsBlank(canvas)) return null;
  arena = canvas;
  return canvas;
}

function bakeIsBlank(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx) return true;
  try {
    const pixel = ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
    return pixel[3] < 16;
  } catch {
    return false;
  }
}

/** Load the pack. A missing file leaves that sprite on the procedural drawing. */
export function preloadSheets(): Promise<void> {
  hd = (window.devicePixelRatio || 1) >= 2;
  const base = import.meta.env.BASE_URL;
  const finish = () => {
    ready = true;
    tiledArena();
  };
  return fetch(`${base}sprites/manifest.json`)
    .then((res) => (res.ok ? res.json() : {}))
    .then((raw) => {
      const pack = parsePack(raw);
      const chosen = pack.length ? selectAssets(pack, hd) : legacyAssets(parseManifest(raw));
      total = Math.max(1, chosen.length);
      done = 0;
      const jobs = chosen.map((asset) =>
        loadImage(`${base}sprites/${asset.file}`)
          .catch(() => {
            const fallback = asset.file.includes('@2x') ? asset.file.replace('@2x', '').replace('units_hd/', 'units/') : '';
            return fallback && fallback !== asset.file ? loadImage(`${base}sprites/${fallback}`) : Promise.reject();
          })
          .then((img) => {
            const bmp = bitmapOf(img, asset.frames);
            if (bmp) store(asset, bmp);
          })
          .catch(() => undefined)
          .then(() => {
            done += 1;
          }),
      );
      return Promise.all(jobs).then(finish);
    })
    .catch(() => {
      finish();
    });
}

function legacyAssets(table: Record<string, SheetDef>): SheetAsset[] {
  return Object.entries(table).map(([cardId, def]) => ({
    file: def.file,
    kind: 'unit',
    frameW: def.frameW,
    frameH: def.frameH,
    frames: def.frames,
    cardId,
  }));
}
