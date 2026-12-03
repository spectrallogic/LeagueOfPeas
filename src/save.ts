import { CARD_LIST, STARTER_IDS, type CardId } from './cards';

/** Two new cards per level, after the starter eight. 40 XP is about one win. */
export const UNLOCK_TRACK: CardId[] = [
  'podlings',
  'fence',
  'turret',
  'compost',
  'berry',
  'snare',
  'rook',
  'whistle',
  'briar',
  'tomato',
  'bishop',
  'pickle',
  'pollen',
  'jester',
  'catapult',
  'beetle',
  'stretch',
  'glaze',
  'clerk',
  'thorn',
  'queen',
  'kinglet',
  'tank',
  'dizzy',
  'triblade',
  'box',
];

export const XP_PER_LEVEL = 40;

export interface Profile {
  v: 1;
  xp: number;
  wins: number;
  plays: number;
}

const LOCAL_KEY = 'lop-profile';
const DB_NAME = 'leagueofpeas';
const STORE = 'kv';

export function emptyProfile(): Profile {
  return { v: 1, xp: 0, wins: 0, plays: 0 };
}

export function levelFor(xp: number): number {
  return Math.max(0, Math.floor(xp / XP_PER_LEVEL));
}

export function unlockedCards(xp: number): CardId[] {
  const n = levelFor(xp) * 2;
  const ids = [...STARTER_IDS, ...UNLOCK_TRACK.slice(0, n)];
  return CARD_LIST.filter((id) => ids.includes(id));
}

export function isUnlocked(xp: number, id: CardId): boolean {
  return unlockedCards(xp).includes(id);
}

export function levelNeeded(id: CardId): number {
  const at = UNLOCK_TRACK.indexOf(id);
  if (at < 0) return 0;
  return Math.floor(at / 2) + 1;
}

export function loadLocal(): Profile {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null') as Profile | null;
    if (raw && raw.v === 1 && Number.isFinite(raw.xp)) return sanitize(raw);
  } catch {
    /* empty garden */
  }
  return emptyProfile();
}

export function writeLocal(profile: Profile) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(profile));
}

export function remember(profile: Profile): Promise<void> {
  const clean = sanitize(profile);
  writeLocal(clean);
  return writeIdb(clean);
}

/** Keep the richer of the two copies so a cleared site can still recover. */
export function hydrate(local: Profile): Promise<Profile> {
  return readIdb().then((saved) => {
    if (!saved) return local;
    if (saved.xp > local.xp || (saved.xp === local.xp && saved.plays > local.plays)) {
      writeLocal(saved);
      return saved;
    }
    if (local.xp > saved.xp) void writeIdb(local);
    return local;
  });
}

export function exportCode(profile: Profile): string {
  const body = btoa(JSON.stringify(sanitize(profile))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return `PEA1-${body}-${checksum(body)}`;
}

export function importCode(raw: string): Profile | null {
  const text = raw.trim().replace(/\s+/g, '');
  const match = /^PEA1-([A-Za-z0-9_-]+)-([0-9A-Fa-f]{4})$/.exec(text);
  if (!match) return null;
  const body = match[1];
  if (checksum(body) !== match[2].toLowerCase()) return null;
  try {
    const pad = body.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(pad + '==='.slice((pad.length + 3) % 4));
    const parsed = JSON.parse(json) as Profile;
    if (!parsed || parsed.v !== 1 || !Number.isFinite(parsed.xp)) return null;
    return sanitize(parsed);
  } catch {
    return null;
  }
}

function sanitize(profile: Profile): Profile {
  return {
    v: 1,
    xp: Math.max(0, Math.floor(profile.xp)),
    wins: Math.max(0, Math.floor(profile.wins || 0)),
    plays: Math.max(0, Math.floor(profile.plays || 0)),
  };
}

function checksum(body: string): string {
  let h = 2166136261;
  for (let i = 0; i < body.length; i++) {
    h ^= body.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0').slice(0, 4);
}

function idb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

function readIdb(): Promise<Profile | null> {
  return idb().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get('profile');
        req.onsuccess = () => {
          const value = req.result as Profile | undefined;
          resolve(value && value.v === 1 ? sanitize(value) : null);
        };
        req.onerror = () => resolve(null);
      }),
  );
}

function writeIdb(profile: Profile): Promise<void> {
  return idb().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) {
          resolve();
          return;
        }
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(profile, 'profile');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      }),
  );
}
