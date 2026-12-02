import Peer, { type DataConnection, type PeerError } from 'peerjs';
import type { NetMsg } from './session';
import { explainPeerError, iceConfig } from './room';
import { PeaRelay } from './relay';

const WEBRTC_MS = 5000;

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

  debugLine(): string {
    return `${this.transport} ${this.relayLabel || 'relay'} / host ${this.hostState} / ${this.lastError || 'ok'}`;
  }

  async host(id: string): Promise<string> {
    this.role = 'host';
    this.transport = 'relay';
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
    await this.relay.connect(id, (msg) => this.deliver(msg, 'relay'));
    this.relayLabel = this.relay.label;
    this.transport = 'relay';
    const webrtc = await this.tryWebRtc(id);
    if (!webrtc) this.dropPeer();
    if (!this.locked) this.transport = webrtc ? 'webrtc' : 'relay';
    this.locked = true;
    if (!webrtc) this.lastError = this.lastError || 'webrtc timed out';
    this.onStatus(this.transport === 'webrtc' ? 'Connected over WebRTC.' : 'WebRTC missed. Using the relay.');
    this.refresh();
  }

  private deliver(msg: NetMsg, via: 'webrtc' | 'relay') {
    if (this.locked && via !== this.transport) return;
    if (!this.locked) {
      this.transport = via;
      this.locked = true;
      this.refresh();
    }
    this.onMessage(msg);
  }

  send(msg: NetMsg) {
    if (!this.locked) {
      this.relay.send(msg);
      if (this.conn?.open) this.conn.send(msg);
      return;
    }
    if (this.transport === 'webrtc' && this.conn?.open) {
      this.conn.send(msg);
      return;
    }
    this.transport = 'relay';
    this.relay.send(msg);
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
        if (this.hostState === 'wait') this.hostState = 'yes';
        this.lastError = 'webrtc timed out';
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
      this.hostState = 'yes';
      this.lastError = '';
      done(true);
    });
    conn.on('data', (data) => {
      if (data && typeof data === 'object') this.deliver(data as NetMsg, 'webrtc');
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
