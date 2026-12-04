import mqtt, { type MqttClient } from 'mqtt';
import type { NetMsg } from './session';

const BROKERS = [
  { url: 'wss://broker.hivemq.com:8884/mqtt', label: 'hivemq' },
  { url: 'wss://broker.emqx.io:8084/mqtt', label: 'emqx' },
];

type Envelope = { from: string; msg: NetMsg };

export type BrokerState = 'off' | 'connecting' | 'up' | 'reconnecting' | 'down';

type Timer = ReturnType<typeof globalThis.setTimeout>;
const later = (fn: () => void, ms: number): Timer => globalThis.setTimeout(fn, ms);
const cancel = (id: Timer) => globalThis.clearTimeout(id);

/** Fresh id every connection. A reused id makes the public broker kick the older socket. */
export function freshClientId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const stamp = Date.now().toString(36).slice(-6);
  return `${prefix}${rand}${stamp}`;
}

/**
 * Public MQTT-over-WebSocket relay. Works through NAT, client isolation, and dead TURN.
 * After the first connect, socket errors must not call end(): mqtt.js reconnects on its own,
 * and end() is what left phones "up" in the UI while the socket was already gone.
 */
export class PeaRelay {
  label = '';
  connected = false;
  state: BrokerState = 'off';
  lastError = '';
  rxCount = 0;
  txCount = 0;
  lastRxAt = 0;
  /** First argument is true only for the initial subscribe, false after a reconnect. */
  onUp: (fresh: boolean) => void = () => {};
  private client: MqttClient | null = null;
  private from = '';
  private topic = '';
  private generation = 0;

  get clientId(): string {
    return this.from;
  }

  connect(roomId: string, onMessage: (msg: NetMsg) => void): Promise<void> {
    this.close();
    this.from = freshClientId('p');
    this.topic = `leagueofpeas/${roomId}`;
    this.state = 'connecting';
    let last = 'Relay brokers did not answer.';
    const attempt = (index: number): Promise<void> => {
      if (index >= BROKERS.length) return Promise.reject(new Error(last));
      const broker = BROKERS[index];
      return this.one(broker.url, onMessage)
        .then(() => {
          this.label = broker.label;
        })
        .catch((err: unknown) => {
          last = err instanceof Error ? err.message : 'Relay failed.';
          this.lastError = last;
          return attempt(index + 1);
        });
    };
    return attempt(0);
  }

  private one(url: string, onMessage: (msg: NetMsg) => void): Promise<void> {
    this.generation++;
    const gen = this.generation;
    return new Promise((resolve, reject) => {
      const client = mqtt.connect(url, {
        clientId: this.from,
        clean: true,
        reconnectPeriod: 1500,
        connectTimeout: 8000,
        keepalive: 20,
        protocolVersion: 4,
        queueQoSZero: false,
      });
      this.client = client;
      let opened = false;
      let settled = false;
      const fail = (err: unknown) => {
        if (settled || opened || gen !== this.generation) return;
        settled = true;
        cancel(timer);
        try {
          client.end(true);
        } catch {
          /* already closed */
        }
        reject(err instanceof Error ? err : new Error('Relay failed.'));
      };
      const timer = later(() => fail(new Error('Relay timed out.')), 8000);
      const down = () => {
        if (gen !== this.generation || !opened) return;
        this.connected = false;
        if (this.state !== 'off') this.state = 'reconnecting';
      };
      client.on('error', (err) => {
        this.lastError = err instanceof Error ? err.message : 'relay error';
        // Once the broker has accepted us, mqtt.js reconnects after an error.
        // end() here is what left a phone frozen with the relay marked up.
        if (!opened) fail(err);
      });
      client.on('offline', down);
      client.on('close', down);
      client.on('connect', () => {
        if (gen !== this.generation) return;
        client.subscribe(this.topic, { qos: 1 }, (err) => {
          if (gen !== this.generation) return;
          if (err) {
            this.lastError = err instanceof Error ? err.message : 'subscribe failed';
            if (!opened) fail(err);
            return;
          }
          const fresh = !opened;
          opened = true;
          cancel(timer);
          this.connected = true;
          this.state = 'up';
          this.lastError = '';
          this.onUp(fresh);
          if (fresh && !settled) {
            settled = true;
            resolve();
          }
        });
      });
      client.on('message', (topic, payload) => {
        if (gen !== this.generation || topic !== this.topic) return;
        try {
          const body = JSON.parse(payload.toString()) as Envelope;
          if (!body || body.from === this.from || !body.msg) return;
          this.rxCount++;
          this.lastRxAt = Date.now();
          onMessage(body.msg);
        } catch {
          /* ignore junk on a public topic */
        }
      });
    });
  }

  send(msg: NetMsg) {
    if (!this.client || !this.connected) return;
    const body: Envelope = { from: this.from, msg };
    this.txCount++;
    // QoS 1 so a blip is retried. retain stays false: a retained packet would replay into the next match.
    this.client.publish(this.topic, JSON.stringify(body), { qos: 1, retain: false });
  }

  close() {
    this.generation++;
    this.connected = false;
    this.state = 'off';
    const client = this.client;
    this.client = null;
    try {
      client?.end(true);
    } catch {
      /* already closed */
    }
  }
}
