import Peer, { type DataConnection } from 'peerjs';
import type { NetMsg } from './session';

const ICE: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function makeRoomId(): string {
  let s = 'lop';
  for (let i = 0; i < 5; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

export function normalizeRoom(raw: string): string {
  let t = raw.trim().toLowerCase();
  const found = t.match(/room=([a-z0-9]+)/);
  if (found) t = found[1];
  t = t.replace(/[^a-z0-9]/g, '');
  if (!t) return '';
  if (!t.startsWith('lop')) t = `lop${t}`;
  return t.slice(0, 8);
}

export function prettyCode(id: string): string {
  const body = id.replace(/^lop/i, '').toUpperCase();
  if (body.length <= 3) return body;
  return `${body.slice(0, 3)}-${body.slice(3)}`;
}

export function roomUrl(id: string): string {
  const url = new URL(import.meta.env.BASE_URL, window.location.href);
  url.searchParams.set('room', id);
  return url.toString();
}

export class PeaLink {
  peer: Peer | null = null;
  conn: DataConnection | null = null;
  onMessage: (m: NetMsg) => void = () => {};
  onClose: () => void = () => {};
  onStatus: (s: string) => void = () => {};

  host(id: string): Promise<string> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new Peer(id, { debug: 0, config: ICE });
      this.peer = peer;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('The PeerJS broker did not answer.'));
      }, 12000);
      peer.on('open', (openId) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(openId);
      });
      peer.on('connection', (conn) => {
        if (this.conn) {
          conn.close();
          return;
        }
        this.bind(conn);
      });
      peer.on('error', (err) => {
        const message = err.type === 'unavailable-id' ? 'That room code is taken. Try again.' : err.message || err.type;
        this.onStatus(message);
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(err);
        }
      });
    });
  }

  join(id: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new Peer({ debug: 0, config: ICE });
      this.peer = peer;
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      const timer = window.setTimeout(() => fail(new Error('Could not reach that room. Same Wi-Fi helps, and some networks block WebRTC without TURN.')), 14000);
      peer.on('open', () => {
        const conn = peer.connect(id, { reliable: true });
        this.bind(conn);
        conn.on('open', () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve();
        });
      });
      peer.on('error', (err) => {
        window.clearTimeout(timer);
        const message =
          err.type === 'peer-unavailable'
            ? 'That room is not open. Ask the host to tap Create Match again.'
            : err.message || err.type;
        this.onStatus(message);
        fail(err instanceof Error ? err : new Error(message));
      });
    });
  }

  private bind(conn: DataConnection) {
    this.conn = conn;
    conn.on('data', (data) => {
      if (data && typeof data === 'object') this.onMessage(data as NetMsg);
    });
    conn.on('close', () => this.onClose());
    conn.on('error', () => this.onClose());
  }

  send(msg: NetMsg) {
    if (this.conn?.open) this.conn.send(msg);
  }

  destroy() {
    try {
      this.conn?.close();
    } catch {
      /* already gone */
    }
    try {
      this.peer?.destroy();
    } catch {
      /* already gone */
    }
    this.conn = null;
    this.peer = null;
  }
}
