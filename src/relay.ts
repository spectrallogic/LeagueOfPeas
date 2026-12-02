import mqtt, { type MqttClient } from 'mqtt';
import type { NetMsg } from './session';

const BROKERS = [
  { url: 'wss://broker.hivemq.com:8884/mqtt', label: 'hivemq' },
  { url: 'wss://broker.emqx.io:8084/mqtt', label: 'emqx' },
];

type Envelope = { from: string; msg: NetMsg };

/** Public MQTT-over-WebSocket relay. Works through NAT, client isolation, and dead TURN. */
export class PeaRelay {
  label = '';
  connected = false;
  private client: MqttClient | null = null;
  private from = '';
  private topic = '';

  connect(roomId: string, onMessage: (msg: NetMsg) => void): Promise<void> {
    this.close();
    this.from = `p${Math.random().toString(36).slice(2, 10)}`;
    this.topic = `leagueofpeas/${roomId}`;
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
          return attempt(index + 1);
        });
    };
    return attempt(0);
  }

  private one(url: string, onMessage: (msg: NetMsg) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const client = mqtt.connect(url, {
        clientId: this.from,
        clean: true,
        reconnectPeriod: 2000,
        connectTimeout: 8000,
        protocolVersion: 4,
      });
      this.client = client;
      const timer = window.setTimeout(() => {
        client.end(true);
        reject(new Error('Relay timed out.'));
      }, 8000);
      client.on('error', (err) => {
        window.clearTimeout(timer);
        client.end(true);
        reject(err);
      });
      client.on('connect', () => {
        client.subscribe(this.topic, { qos: 0 }, (err) => {
          window.clearTimeout(timer);
          if (err) {
            client.end(true);
            reject(err);
            return;
          }
          this.connected = true;
          resolve();
        });
      });
      client.on('message', (topic, payload) => {
        if (topic !== this.topic) return;
        try {
          const body = JSON.parse(payload.toString()) as Envelope;
          if (!body || body.from === this.from || !body.msg) return;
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
    this.client.publish(this.topic, JSON.stringify(body), { qos: 0 });
  }

  close() {
    this.connected = false;
    const client = this.client;
    this.client = null;
    try {
      client?.end(true);
    } catch {
      /* already closed */
    }
  }
}
