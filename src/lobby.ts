import mqtt, { type MqttClient } from 'mqtt';
import { freshClientId } from './relay';

const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
const TOPIC = 'leagueofpeas/lobby';
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

type Seek = { t: 'seek'; id: string };
type Offer = { t: 'offer'; id: string; to: string; room: string };
type Accept = { t: 'accept'; id: string; to: string; room: string };
type Cancel = { t: 'cancel'; id: string };
type LobbyMsg = Seek | Offer | Accept | Cancel;

export interface Pair {
  room: string;
  host: boolean;
}

/**
 * The lowest id among the searchers this client can see offers the second-lowest.
 * Everyone else waits. A player only accepts the lowest offer addressed to them.
 */
export function decideOffer(self: string, others: string[]): { to: string; room: string } | null {
  const all = [...new Set(others.filter((id) => id && id !== self))].sort();
  if (!all.length) return null;
  if (self > all[0]) return null;
  const to = all[0];
  return { to, room: pairRoom(self, to) };
}

export function pickOffer(self: string, offers: { from: string; room: string }[]): { from: string; room: string } | null {
  const mine = offers.filter((o) => o.from && o.from < self && o.room);
  if (!mine.length) return null;
  mine.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  return mine[0];
}

export function pairRoom(a: string, b: string): string {
  const key = [a, b].sort().join('|');
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let x = h >>> 0;
  let body = '';
  for (let i = 0; i < 5; i++) {
    body += ALPHABET[x % ALPHABET.length];
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
  }
  return `lop${body}`;
}

/** Random public-lobby pairing. Room codes stay available for friends. */
export class PeaLobby {
  private client: MqttClient | null = null;
  private id = '';
  private stopped = false;
  private paired = false;
  private seekers = new Map<string, number>();
  private offers: { from: string; room: string; at: number }[] = [];
  private began = 0;
  private offeredTo = '';
  private timer = 0;
  private resolve: ((pair: Pair | null) => void) | null = null;

  start(onStatus: (s: string) => void): Promise<Pair | null> {
    this.cancel();
    this.stopped = false;
    this.paired = false;
    this.id = freshClientId('q');
    const started = Date.now();
    this.began = started;
    return new Promise((resolve) => {
      this.resolve = resolve;
      const attempt = (index: number) => {
        if (this.stopped) return;
        if (index >= BROKERS.length) {
          onStatus('The lobby did not answer. Tap cancel and try again.');
          this.finish(null);
          return;
        }
        const client = mqtt.connect(BROKERS[index], {
          clientId: this.id,
          clean: true,
          reconnectPeriod: 1500,
          connectTimeout: 8000,
          keepalive: 20,
          protocolVersion: 4,
          queueQoSZero: false,
        });
        this.client = client;
        let up = false;
        const fail = () => {
          if (up || this.stopped) return;
          up = true;
          client.end(true);
          if (this.client === client) this.client = null;
          attempt(index + 1);
        };
        client.on('error', () => {
          if (!up) fail();
        });
        client.on('connect', () => {
          client.subscribe(TOPIC, { qos: 1 }, (err) => {
            if (err) {
              fail();
              return;
            }
            up = true;
            onStatus('Searching for a match...');
            this.publish({ t: 'seek', id: this.id });
            this.timer = window.setInterval(() => {
              if (this.stopped || this.paired) return;
              const age = Date.now() - started;
              const others = this.seekers.size;
              onStatus(
                others > 0
                  ? `Pairing ${others} gardener${others === 1 ? '' : 's'}...`
                  : age > 8000
                    ? 'Still searching...'
                    : 'Searching for a match...',
              );
              this.seekers.forEach((at, id) => {
                if (Date.now() - at > 2500) this.seekers.delete(id);
              });
              this.publish({ t: 'seek', id: this.id });
              if (this.offeredTo && !this.seekers.has(this.offeredTo)) this.offeredTo = '';
              if (!this.paired && !this.offeredTo && Date.now() - this.began > 1200) {
                const offer = decideOffer(this.id, [...this.seekers.keys()]);
                if (offer) {
                  this.offeredTo = offer.to;
                  this.paired = true;
                  this.publish({ t: 'offer', id: this.id, to: offer.to, room: offer.room }, () => {
                    window.setTimeout(() => this.finish({ room: offer.room, host: true }), 250);
                  });
                }
              }
              if (!this.paired && Date.now() - this.began > 1200) {
                const picked = pickOffer(this.id, this.offers);
                if (picked) {
                  this.paired = true;
                  this.publish({ t: 'accept', id: this.id, to: picked.from, room: picked.room }, () => {
                    window.setTimeout(() => this.finish({ room: picked.room, host: false }), 100);
                  });
                }
              }
            }, 700);
          });
        });
        client.on('message', (_topic, payload) => {
          if (this.stopped || this.paired) return;
          try {
            const body = JSON.parse(payload.toString()) as { from?: string; msg?: LobbyMsg };
            const msg = body?.msg;
            if (!msg || msg.id === this.id) return;
            if (msg.t === 'cancel') {
              this.seekers.delete(msg.id);
              if (this.offeredTo === msg.id) this.offeredTo = '';
              return;
            }
            if (msg.t === 'seek') {
              this.seekers.set(msg.id, Date.now());
              return;
            }
            if (msg.t === 'offer' && msg.to === this.id) {
              this.offers.push({ from: msg.id, room: msg.room, at: Date.now() });
              return;
            }
            if (msg.t === 'accept' && msg.to === this.id && msg.id === this.offeredTo) {
              this.paired = true;
              this.finish({ room: msg.room, host: true });
              return;
            }
            if (msg.t === 'accept') {
              this.seekers.delete(msg.id);
              this.seekers.delete(msg.to);
              this.offers = this.offers.filter((o) => o.from !== msg.id && o.from !== msg.to);
              if (this.offeredTo === msg.id || this.offeredTo === msg.to) this.offeredTo = '';
            }
          } catch {
            /* junk on a public topic */
          }
        });
      };
      attempt(0);
    });
  }

  cancel() {
    if (!this.stopped && this.client) this.publish({ t: 'cancel', id: this.id });
    this.finish(null);
  }

  private publish(msg: LobbyMsg, done?: () => void) {
    if (!this.client || this.id === '') {
      done?.();
      return;
    }
    this.client.publish(TOPIC, JSON.stringify({ from: this.id, msg }), { qos: 1, retain: false }, () => done?.());
  }

  private finish(pair: Pair | null) {
    if (this.stopped && !pair) return;
    this.stopped = true;
    window.clearInterval(this.timer);
    const done = this.resolve;
    this.resolve = null;
    try {
      this.client?.end(true);
    } catch {
      /* already closed */
    }
    this.client = null;
    done?.(pair);
  }
}
