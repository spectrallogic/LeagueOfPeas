import Peer, { type DataConnection, type PeerError } from 'peerjs';
import type { NetMsg } from './session';
import { explainPeerError, iceConfig } from './room';
import { PeaRelay } from './relay';

const WEBRTC_MS = 3000;

export type HostState = 'wait' | 'yes' | 'no';
export type TransportName = 'webrtc' | 'relay' | 'none';

/**
 * Game messages prefer WebRTC when it opens within 5s.
 * Otherwise they ride a public MQTT WebSocket, which does not care about NAT,
 * AP isolation, or mDNS candidates.
 */
export class PeaLink {
  peer: Peer | null = null;
  conn: DataConnection | null = null;
  onMessage: (m: NetMsg) => void = () => {};
  onClose: () => void = () => {};
  onStatus: (s: string) => void = () => {};
  onBroker: () => void = () => {};
  /** Fires after the relay socket drops and subscribes again. */
  onResub: () => void = () => {};
  lastRxTick = -1;
  transport: TransportName = 'none';
  hostState: HostState = 'wait';
  relayLabel = '';
  lastError = '';
  private relay = new PeaRelay();
  private locked = false;
  private wantBroker = false;
  private reviving = false;
  private role: 'host' | 'guest' = 'guest';
  private vis = () => {
    if (document.visibilityState === 'visible') this.revive();
  };

  private seq = 1;
  private seen = new Set<number>();
  /** Game traffic stays on the relay until a ping proves the data channel. */
  private webrtcLive = false;

  debugLine(): string {
    const relay = this.relayLabel || 'relay';
    const pipe = this.webrtcLive && this.conn?.open ? `webrtc+${relay}` : relay === 'relay' ? 'relay' : `relay ${relay}`;
    return `${pipe} / ${this.relay.state} / host ${this.hostState} / ${this.lastError || this.relay.lastError || 'ok'}`;
  }

  get brokerState() {
    return this.relay.state;
  }

  get rxCount() {
    return this.relay.rxCount;
  }

  get txCount() {
    return this.relay.txCount;
  }

  get lastRxAt() {
    return this.relay.lastRxAt;
  }

  get brokerError() {
    return this.relay.lastError;
  }

  private armRelay() {
    this.relay.onUp = (fresh) => {
      if (!fresh) this.onResub();
    };
  }

  async host(id: string): Promise<string> {
    this.role = 'host';
    this.transport = 'relay';
    this.armRelay();
    await this.relay.connect(id, (msg) => this.deliver(msg, 'relay'));
    this.relayLabel = this.relay.label;
    try {
      const openId = await this.openHostPeer(id);
      this.hostState = openId === id ? 'yes' : 'no';
      if (openId !== id) this.lastError = `peer id ${openId}`;
    } catch (err) {
      this.hostState = 'no';
      this.lastError = explainPeerError(err);
      this.dropPeer();
    }
    this.refresh();
    return id;
  }

  async join(id: string): Promise<void> {
    this.role = 'guest';
    this.onStatus('Connecting to the host...');
    this.armRelay();
    await this.relay.connect(id, (msg) => this.deliver(msg, 'relay'));
    this.relayLabel = this.relay.label;
    this.transport = 'relay';
    void this.tryWebRtc(id).then((ok) => {
      if (!ok) this.dropPeer();
      this.lastError = ok ? '' : this.lastError || 'webrtc missed, relay on';
      this.refresh();
    });
    this.onStatus('On the relay. WebRTC joins in if the networks allow it.');
    this.refresh();
  }

  private deliver(msg: NetMsg & { n?: number }, _via: 'webrtc' | 'relay') {
    if (msg.t === 'ping') {
      this.webrtcLive = true;
      this.hostState = 'yes';
      this.lastError = '';
      return;
    }
    if (msg.t === 'hb') this.lastRxTick = msg.through;
    else if (msg.t === 'in') this.lastRxTick = msg.tick;
    if (typeof msg.n === 'number') {
      if (this.seen.has(msg.n)) return;
      this.seen.add(msg.n);
      if (this.seen.size > 500) {
        const oldest = this.seen.values().next().value;
        if (oldest !== undefined) this.seen.delete(oldest);
      }
    }
    this.onMessage(msg);
  }

  send(msg: NetMsg) {
    const body = { ...msg, n: this.seq++ } as unknown as NetMsg;
    this.relay.send(body);
    if (this.webrtcLive && this.conn?.open) {
      try {
        this.conn.send(body);
      } catch {
        this.webrtcLive = false;
      }
    }
  }

  private openHostPeer(id: string): Promise<string> {
    return new Promise((resolve, reject) => {
      let settled = false;
      void iceConfig()
        .then((config) => {
          let peer: Peer;
          try {
            peer = new Peer(id, { debug: 0, config, pingInterval: 4000 });
          } catch (err) {
            reject(err instanceof Error ? err : new Error('webrtc blocked'));
            return;
          }
          this.attach(peer);
          const timer = window.setTimeout(() => finish(new Error('The PeerJS broker did not answer.')), 8000);
          const finish = (err?: Error, openId?: string) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            if (err || !openId) reject(err ?? new Error('PeerJS did not open.'));
            else resolve(openId);
          };
          peer.on('open', (openId) => {
            this.onBroker();
            finish(undefined, openId);
          });
          peer.on('connection', (conn) => this.accept(conn));
          peer.on('error', (err) => {
            this.wantBroker = false;
            this.note(err);
            if (!settled) finish(err instanceof Error ? err : new Error(explainPeerError(err)));
          });
        })
        .catch((err) => reject(err instanceof Error ? err : new Error('Could not prepare WebRTC.')));
    });
  }

  /** Returns true only if a data channel opens within 5s. peer-unavailable fails fast. */
  private tryWebRtc(id: string): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(ok);
      };
      const timer = window.setTimeout(() => {
        this.wantBroker = false;
        if (this.webrtcLive) {
          done(true);
          return;
        }
        this.dropPeer();
        if (this.hostState === 'wait') this.hostState = 'yes';
        this.lastError = 'webrtc missed, relay on';
        this.refresh();
        done(false);
      }, WEBRTC_MS);
      void iceConfig()
        .then((config) => {
          if (settled) return;
          let peer: Peer;
          try {
            peer = new Peer({ debug: 0, config, pingInterval: 4000 });
          } catch (err) {
            this.lastError = err instanceof Error ? err.message : 'webrtc blocked';
            done(false);
            return;
          }
          this.attach(peer);
          peer.on('open', () => {
            const conn = peer.connect(id, { reliable: true });
            this.watch(conn, done);
          });
          peer.on('error', (err) => {
            this.wantBroker = false;
            const type = typeof err === 'object' && err && 'type' in err ? String((err as { type?: string }).type) : '';
            this.lastError = explainPeerError(err);
            if (type === 'peer-unavailable') this.hostState = 'no';
            this.refresh();
            done(false);
          });
        })
        .catch((err) => {
          this.lastError = err instanceof Error ? err.message : 'webrtc unavailable';
          done(false);
        });
    });
  }

  private watch(conn: DataConnection, done: (ok: boolean) => void) {
    this.conn = conn;
    conn.on('open', () => {
      try {
        conn.send({ t: 'ping' });
      } catch {
        /* the relay still carries the match */
      }
    });
    conn.on('data', (data) => {
      if (!data || typeof data !== 'object') return;
      const body = data as NetMsg;
      if (body.t === 'ping') {
        this.webrtcLive = true;
        this.hostState = 'yes';
        this.lastError = '';
        done(true);
        return;
      }
      this.deliver(body, 'webrtc');
      done(true);
    });
    conn.on('close', () => this.onPipeClosed('webrtc'));
    conn.on('error', (err) => {
      if (!conn.open) {
        this.lastError = explainPeerError(err);
        done(false);
      } else this.onPipeClosed('webrtc');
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
      /* half-open */
    }
    this.conn = conn;
    conn.on('data', (data) => {
      if (data && typeof data === 'object') this.deliver(data as NetMsg, 'webrtc');
    });
    conn.on('open', () => {
      try {
        conn.send({ t: 'ping' });
      } catch {
        /* relay remains the path until a ping comes back */
      }
      this.refresh();
    });
    conn.on('close', () => this.onPipeClosed('webrtc'));
    conn.on('error', () => this.onPipeClosed('webrtc'));
  }

  private onPipeClosed(via: 'webrtc' | 'relay') {
    if (this.transport === via && this.relay.connected) {
      this.transport = 'relay';
      this.locked = true;
      this.lastError = 'webrtc closed, relay on';
      this.refresh();
      return;
    }
    if (this.transport === via) this.onClose();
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
    this.lastError = 'peerjs reconnecting';
    this.refresh();
    try {
      peer.reconnect();
    } catch (err) {
      this.lastError = explainPeerError(err);
      this.refresh();
    }
  }

  private note(err: PeerError<string>) {
    if (err.type === 'peer-unavailable') this.hostState = 'no';
    if (err.type === 'network' || err.type === 'socket-error' || err.type === 'disconnected') {
      this.lastError = explainPeerError(err);
      this.refresh();
      return;
    }
    this.lastError = explainPeerError(err);
    this.refresh();
  }

  private refresh() {
    /* The game reads debugLine() each frame. Do not overwrite the status text. */
  }

  private dropPeer() {
    document.removeEventListener('visibilitychange', this.vis);
    this.wantBroker = false;
    this.webrtcLive = false;
    const peer = this.peer;
    this.peer = null;
    this.conn = null;
    try {
      peer?.destroy();
    } catch {
      /* already gone */
    }
  }

  destroy() {
    this.relay.close();
    this.dropPeer();
  }
}
