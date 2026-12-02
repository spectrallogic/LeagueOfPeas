import type { CardId } from './cards';

/** One horizontal strip in public/sprites. Optional extra rows: see bootSheets. */
export interface SheetDef {
  file: string;
  frameW: number;
  frameH: number;
  frames: number;
}

const loaded = new Map<string, { img: HTMLImageElement; def: SheetDef }>();
const frames = new Map<string, HTMLCanvasElement>();

/**
 * Accepts either `{ "soldier": { file, frameW, frameH, frames } }`
 * or `{ "sheets": { ...same } }`. Bad rows are skipped.
 */
function isSheet(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && typeof (value as { file?: unknown }).file === 'string';
}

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
    if (!/^[a-z0-9][a-z0-9_-]*\.png$/i.test(file)) continue;
    if (frameW < 1 || frameH < 1 || count < 1) continue;
    if (frameW > 1024 || frameH > 1024 || count > 64) continue;
    out[id] = { file, frameW, frameH, frames: count };
  }
  return out;
}

/** Load public/sprites/manifest.json. Missing files keep the procedural sprite. */
export function bootSheets(): void {
  const base = import.meta.env.BASE_URL;
  void fetch(`${base}sprites/manifest.json`)
    .then((res) => (res.ok ? res.json() : {}))
    .then((raw) => {
      for (const [id, def] of Object.entries(parseManifest(raw))) {
        const img = new Image();
        img.onload = () => {
          if (img.naturalWidth < def.frameW || img.naturalHeight < def.frameH) return;
          loaded.set(id, { img, def });
        };
        img.src = `${base}sprites/${def.file}`;
      }
    })
    .catch(() => {
      /* procedural art stays on */
    });
}

/**
 * Frame `n` is column n. Row 0 is your team. A second row is the opponent.
 * Rows 2 and 3 are the merged tier of those two teams. One row is flipped
 * when the unit faces down.
 */
export function sheetFrame(
  card: CardId,
  team: 0 | 1,
  frame: number,
  tier: 1 | 2,
  aimUp: boolean,
): HTMLCanvasElement | null {
  const hit = loaded.get(card);
  if (!hit) return null;
  const { img, def } = hit;
  const rows = Math.max(1, Math.floor(img.naturalHeight / def.frameH));
  const row = rows >= 4 ? (tier === 2 ? 2 : 0) + team : rows >= 2 ? team : 0;
  const col = ((frame % def.frames) + def.frames) % def.frames;
  const flip = rows < 2 && !aimUp;
  const key = `${card}:${row}:${col}:${flip ? 1 : 0}`;
  const cached = frames.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = def.frameW;
  canvas.height = def.frameH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  const sx = col * def.frameW;
  const sy = row * def.frameH;
  if (flip) {
    ctx.translate(def.frameW / 2, def.frameH / 2);
    ctx.scale(1, -1);
    ctx.drawImage(img, sx, sy, def.frameW, def.frameH, -def.frameW / 2, -def.frameH / 2, def.frameW, def.frameH);
  } else {
    ctx.drawImage(img, sx, sy, def.frameW, def.frameH, 0, 0, def.frameW, def.frameH);
  }
  frames.set(key, canvas);
  return canvas;
}
