import Peer, { type DataConnection, type PeerError } from 'peerjs';
import type { NetMsg } from './session';
import { explainPeerError, iceConfig } from './room';

const CONNECT_MS = 15000;

export class PeaLink {
  peer: Peer | null = null;
  conn: DataConnection | null = null;
  onMessage: (m: NetMsg) => void = () => {};
  onClose: () => void = () => {};
  onStatus: (s: string) => void = () => {};
  onBroker: () => void = () => {};
  private wantBroker = false;
  private reviving = false;
  private vis = () => {
    if (document.visibilityState === 'visible') this.revive();
  };

  async host(id: string): Promise<string> {
    const config = await iceConfig();
    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new Peer(id, { debug: 0, config, pingInterval: 4000 });
      this.attach(peer);
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('The PeerJS broker did not answer.'));
      }, 12000);
      peer.on('open', (openId) => {
        this.onBroker();
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(openId);
      });
      peer.on('connection', (conn) => this.accept(conn));
      peer.on('error', (err) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(new Error(explainPeerError(err)));
          return;
        }
        this.note(err);
      });
    });
  }

  /** Try the host a few times. Broker misses retry quickly; a silent NAT path gets the full 15s. */
  async join(id: string): Promise<void> {
    let last = 'Could not reach the host.';
    for (let attempt = 1; attempt <= 3; attempt++) {
      this.onStatus(attempt === 1 ? 'Connecting to the host...' : `Retrying the host (${attempt}/3)...`);
      const timeout = attempt === 1 ? CONNECT_MS : 5000;
      try {
        await this.once(id, timeout);
        return;
      } catch (err) {
        last = explainPeerError(err);
        const type = typeof err === 'object' && err && 'type' in err ? String((err as { type: string }).type) : '';
        const fast = type === 'peer-unavailable' || type === 'network' || type === 'socket-error' || type === 'server-error';
        this.dropPeer();
        if (!fast || attempt === 3) break;
        await wait(700);
      }
    }
    throw new Error(last);
  }

  private once(id: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (err) reject(err);
        else resolve();
      };
      const timer = window.setTimeout(() => finish(new Error('Timed out reaching the host.')), timeoutMs);
      void iceConfig()
        .then((config) => {
          if (settled) return;
          const peer = new Peer({ debug: 0, config, pingInterval: 4000 });
          this.attach(peer);
          peer.on('open', () => {
            if (settled) return;
            const conn = peer.connect(id, { reliable: true });
            this.watch(conn, finish);
          });
          peer.on('error', (err) => finish(err instanceof Error ? err : new Error(explainPeerError(err))));
        })
        .catch((err) => finish(err instanceof Error ? err : new Error('Could not prepare the network.')));
    });
  }

  private watch(conn: DataConnection, finish: (err?: Error) => void) {
    this.conn = conn;
    conn.on('open', () => finish());
    conn.on('data', (data) => {
      if (data && typeof data === 'object') this.onMessage(data as NetMsg);
    });
    conn.on('close', () => {
      if (conn.open) this.onClose();
    });
    conn.on('error', (err) => {
      if (!conn.open) finish(err instanceof Error ? err : new Error(explainPeerError(err)));
      else this.onClose();
    });
  }

  private accept(conn: DataConnection) {
    if (this.conn?.open) {
      conn.close();
      return;
    }
    try {
      this.conn?.close();
    } catch {
      /* half-open attempt */
    }
    this.conn = conn;
    conn.on('data', (data) => {
      if (data && typeof data === 'object') this.onMessage(data as NetMsg);
    });
    conn.on('close', () => this.onClose());
    conn.on('error', () => this.onClose());
  }

  private attach(peer: Peer) {
    this.dropPeer();
    this.peer = peer;
    this.wantBroker = true;
    peer.on('disconnected', () => this.revive());
    document.addEventListener('visibilitychange', this.vis);
  }

  private revive() {
    const peer = this.peer;
    if (this.reviving || !this.wantBroker || !peer || peer.destroyed || !peer.disconnected) return;
    this.reviving = true;
    window.setTimeout(() => {
      this.reviving = false;
    }, 2000);
    this.onStatus('Reconnecting to the pea broker...');
    try {
      peer.reconnect();
    } catch (err) {
      this.onStatus(explainPeerError(err));
    }
  }

  private note(err: PeerError<string>) {
    if (err.type === 'network' || err.type === 'socket-error' || err.type === 'disconnected') return;
    this.onStatus(explainPeerError(err));
  }

  private dropPeer() {
    document.removeEventListener('visibilitychange', this.vis);
    this.wantBroker = false;
    const peer = this.peer;
    this.peer = null;
    this.conn = null;
    try {
      peer?.destroy();
    } catch {
      /* already gone */
    }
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
    this.dropPeer();
  }
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
