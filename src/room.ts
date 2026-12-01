/** Peer id is always `lop` plus the 5 characters printed on the lobby (dash optional). */

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const PREFIX = 'lop';

export function makeRoomId(): string {
  let body = '';
  for (let i = 0; i < 5; i++) body += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return PREFIX + body;
}

/**
 * Accepts the on-screen code (`RB8-QN`), the same code without a dash, the full
 * peer id (`loprb8qn`), or a share URL. A displayed code may itself start with
 * "LOP"; that is not the peer-id prefix.
 */
export function normalizeRoom(raw: string): string {
  let text = raw.trim().toLowerCase();
  const query = text.match(/[?&]room=([^&#\s]+)/);
  if (query) text = decodeURIComponent(query[1]).toLowerCase();
  text = text.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[^a-z0-9]/g, '');
  if (!text) return '';
  // Full ids are `lop` + 5. Anything shorter is the printed body, even if it begins with "lop".
  if (text.startsWith(PREFIX) && text.length >= PREFIX.length + 5) {
    return PREFIX + text.slice(PREFIX.length, PREFIX.length + 5);
  }
  return PREFIX + text.slice(0, 5);
}

export function isCompleteRoom(id: string): boolean {
  return /^lop[a-z0-9]{5}$/.test(id);
}

export function roomUrl(id: string): string {
  const url = new URL(import.meta.env.BASE_URL, window.location.href);
  url.searchParams.set('room', normalizeRoom(id));
  return url.toString();
}

export function prettyCode(id: string): string {
  const body = normalizeRoom(id).slice(PREFIX.length).toUpperCase();
  if (body.length <= 3) return body;
  return `${body.slice(0, 3)}-${body.slice(3)}`;
}

export function explainPeerError(err: unknown): string {
  const type = typeof err === 'object' && err && 'type' in err ? String((err as { type: string }).type) : '';
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (type === 'peer-unavailable' || /could not connect to peer/i.test(message)) {
    return 'That room is not open. Check the code, and leave the host on the QR screen.';
  }
  if (type === 'unavailable-id') return 'That room code is already taken. Ask the host to create a new match.';
  if (type === 'network' || type === 'socket-error' || type === 'socket-closed' || type === 'server-error') {
    return 'Lost the pea broker. Check your signal and tap Retry.';
  }
  if (type === 'webrtc' || type === 'negotiation-failed') {
    return 'The phones could not open a path. Tap Retry.';
  }
  if (type === 'invalid-id') return 'That room code is not valid.';
  if (/timed out|could not reach/i.test(message)) {
    return 'Timed out reaching the host. Tap Retry. The room code is the five characters on their screen.';
  }
  return message || 'Could not connect. Tap Retry.';
}

const TURN_SECRET = 'openrelayprojectsecret';
// openrelay.metered.ca itself now resolves to 192.0.2.1 (a documentation blackhole).
// The live Open Relay endpoint from Metered's static-auth docs is staticauth.
const TURN_HOST = 'staticauth.openrelay.metered.ca';
const TURN_URLS = [
  `turn:${TURN_HOST}:80`,
  `turn:${TURN_HOST}:80?transport=tcp`,
  `turn:${TURN_HOST}:443`,
  `turn:${TURN_HOST}:443?transport=tcp`,
  `turns:${TURN_HOST}:443?transport=tcp`,
];

async function turnPassword(username: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(TURN_SECRET), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(username)));
  let binary = '';
  for (const byte of sig) binary += String.fromCharCode(byte);
  return btoa(binary);
}

let iceCache: Promise<RTCConfiguration> | null = null;

/** STUN plus public TURN on 80/443, including TLS, so cellular NAT can relay. */
export function iceConfig(): Promise<RTCConfiguration> {
  if (!iceCache) {
    iceCache = buildIce().catch((err) => {
      iceCache = null;
      throw err;
    });
  }
  return iceCache;
}

async function buildIce(): Promise<RTCConfiguration> {
  const username = `${Math.floor(Date.now() / 1000) + 24 * 60 * 60}:peas`;
  const credential = await turnPassword(username);
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
  ];
  iceServers.push({ urls: TURN_URLS, username, credential });
  // Older shared login, still published alongside the static-auth secret.
  iceServers.push({ urls: TURN_URLS, username: 'openrelayproject', credential: 'openrelayproject' });
  return { iceServers };
}
