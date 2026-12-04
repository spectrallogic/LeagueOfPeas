/**
 * Two OS processes, one public HiveMQ socket each.
 * Proves a Find Match style lockstep gets past the countdown, survives a dropped
 * websocket, and does not leave a retained message on the room topic.
 */
import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import mqtt from 'mqtt';
import { DEFAULT_DECK } from '../src/cards';
import { freshClientId, PeaRelay } from '../src/relay';
import { Session, type NetMsg } from '../src/session';
import { Sim } from '../src/sim';

const ROOM = `live${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TOPIC = `leagueofpeas/${ROOM}`;
const SEED = 99;

type Cmd = { t: 'start' } | { t: 'freeze' } | { t: 'resume' } | { t: 'drop' } | { t: 'report' } | { t: 'stop' };
type Report = {
  t: 'report';
  tick: number;
  hash: number;
  state: string;
  rx: number;
  tx: number;
  id: string;
  hashes: [number, number][];
};

if (process.env.PEA_CHILD === '1') {
  const seat = process.env.PEA_SEAT === '0' ? 0 : 1;
  const relay = new PeaRelay();
  const inbox: NetMsg[] = [];
  let run = false;
  await relay.connect(process.env.PEA_ROOM || ROOM, (msg) => inbox.push(msg));
  const sim = new Sim(SEED, DEFAULT_DECK, DEFAULT_DECK, [], 3);
  const session = new Session(sim, seat, (msg) => relay.send(msg));
  const timer = setInterval(() => {
    while (inbox.length) {
      const msg = inbox.shift();
      if (msg) session.onMsg(msg);
    }
    if (run) session.update(0.05);
    else session.resendHb();
  }, 50);
  const send = (msg: Report | { t: 'ready'; id: string }) => {
    if (process.send) process.send(msg);
  };
  send({ t: 'ready', id: relay.clientId });
  process.on('message', (cmd: Cmd) => {
    if (cmd.t === 'start' || cmd.t === 'resume') run = true;
    if (cmd.t === 'freeze') run = false;
    if (cmd.t === 'drop') {
      const client = (relay as unknown as { client: { stream?: { destroy?: () => void } } | null }).client;
      client?.stream?.destroy?.();
    }
    if (cmd.t === 'report') {
      send({
        t: 'report',
        tick: sim.tick,
        hash: sim.hash(),
        state: relay.state,
        rx: relay.rxCount,
        tx: relay.txCount,
        id: relay.clientId,
        hashes: [...session.hashes.entries()].slice(-40),
      });
    }
    if (cmd.t === 'stop') {
      clearInterval(timer);
      relay.close();
      setTimeout(() => process.exit(0), 30);
    }
  });
} else {
  const failures: string[] = [];
  const fail = (msg: string) => {
    failures.push(msg);
    console.error('FAIL', msg);
  };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const child = (seat: '0' | '1') =>
    fork(fileURLToPath(import.meta.url), [], {
      env: { ...process.env, PEA_CHILD: '1', PEA_ROOM: ROOM, PEA_SEAT: seat, PEA_SEED: String(SEED) },
      execArgv: process.execArgv,
    });
  const a = child('0');
  const b = child('1');
  const waitReady = (proc: ChildProcess) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('child did not connect')), 20000);
      const on = (msg: { t?: string }) => {
        if (msg?.t === 'ready') {
          clearTimeout(timer);
          proc.off('message', on);
          resolve();
        }
      };
      proc.on('message', on);
    });
  const report = (proc: ChildProcess) =>
    new Promise<Report>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no report')), 5000);
      const on = (msg: Report) => {
        if (msg?.t === 'report') {
          clearTimeout(timer);
          proc.off('message', on);
          resolve(msg);
        }
      };
      proc.on('message', on);
      proc.send({ t: 'report' });
    });
  const stop = () => {
    a.send({ t: 'stop' });
    b.send({ t: 'stop' });
  };

  try {
    await Promise.all([waitReady(a), waitReady(b)]);
    console.log('connected', { topic: TOPIC });
    a.send({ t: 'start' });
    b.send({ t: 'start' });
    await sleep(5000);
    a.send({ t: 'freeze' });
    b.send({ t: 'freeze' });
    await sleep(1200);
    const firstA = await report(a);
    const firstB = await report(b);
    console.log('after countdown', summarize(firstA), summarize(firstB));
    const sync = shared(firstA, firstB);
    if (firstA.tick < 70 || firstB.tick < 70) fail(`countdown did not finish ${firstA.tick}/${firstB.tick}`);
    if (!sync.ok) fail(`desync ${sync.reason}`);
    if (firstA.tx > 60 || firstB.tx > 60) fail(`heartbeat flood tx ${firstA.tx}/${firstB.tx}`);
    if (firstA.tx < 8 || firstB.tx < 8) fail(`too few sends ${firstA.tx}/${firstB.tx}`);
    if (firstA.rx < 4 || firstB.rx < 4) fail(`peer messages missing rx ${firstA.rx}/${firstB.rx}`);

    a.send({ t: 'resume' });
    b.send({ t: 'resume' });
    await sleep(400);
    a.send({ t: 'drop' });
    await sleep(4000);
    a.send({ t: 'freeze' });
    b.send({ t: 'freeze' });
    await sleep(1500);
    const midA = await report(a);
    const midB = await report(b);
    console.log('after socket drop', summarize(midA), summarize(midB));
    if (midA.state !== 'up') fail(`host did not resubscribe, state ${midA.state}`);
    if (midA.tick <= firstA.tick || midB.tick <= firstB.tick) fail(`ticks did not advance after reconnect ${midA.tick}/${midB.tick}`);
    const again = shared(midA, midB);
    if (!again.ok) fail(`desync after reconnect ${again.reason}`);

    const kicked = await collide(firstA.id, a);
    console.log('clientId collision', kicked);
    if (!kicked.back) fail(`relay stayed down after its clientId was taken: ${kicked.state}`);

    stop();
    await sleep(600);
    const retained = await retainedCount();
    console.log('retained on new subscriber', retained);
    if (retained !== 0) fail(`room topic replayed ${retained} retained message(s)`);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
    stop();
  }

  await sleep(400);
  a.kill();
  b.kill();
  if (failures.length) {
    console.log(JSON.stringify({ ok: false, room: ROOM, failures }, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, room: ROOM, broker: 'wss://broker.hivemq.com:8884/mqtt' }));
  process.exit(0);
}

function summarize(r: Report) {
  return { tick: r.tick, state: r.state, rx: r.rx, tx: r.tx, hash: r.hash };
}

function shared(a: Report, b: Report): { ok: boolean; reason: string } {
  const map = new Map(b.hashes);
  let same = 0;
  for (const [tick, hash] of a.hashes) {
    const other = map.get(tick);
    if (other === undefined) continue;
    if (other !== hash) return { ok: false, reason: `tick ${tick} ${hash} vs ${other}` };
    same++;
  }
  if (same < 5) return { ok: false, reason: `only ${same} shared ticks` };
  return { ok: true, reason: `${same} ticks` };
}

async function collide(id: string, owner: ChildProcess): Promise<{ back: boolean; state: string }> {
  const thief = mqtt.connect('wss://broker.hivemq.com:8884/mqtt', {
    clientId: id,
    clean: true,
    reconnectPeriod: 0,
    connectTimeout: 8000,
    protocolVersion: 4,
  });
  const up = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 8000);
    thief.on('connect', () => {
      clearTimeout(timer);
      resolve(true);
    });
    thief.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
  if (!up) {
    try {
      thief.end(true);
    } catch {
      /* closed */
    }
    return { back: false, state: 'thief-failed' };
  }
  await new Promise((r) => setTimeout(r, 400));
  try {
    thief.end(true);
  } catch {
    /* closed */
  }
  let state = 'down';
  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const rep = await new Promise<Report>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('collision report')), 4000);
      const on = (msg: Report) => {
        if (msg?.t === 'report') {
          clearTimeout(timer);
          owner.off('message', on);
          resolve(msg);
        }
      };
      owner.on('message', on);
      owner.send({ t: 'report' });
    });
    state = rep.state;
    if (state === 'up' && rep.rx > 0) return { back: true, state };
  }
  return { back: state === 'up', state };
}

async function retainedCount(): Promise<number> {
  const watcher = mqtt.connect('wss://broker.hivemq.com:8884/mqtt', {
    clientId: freshClientId('w'),
    clean: true,
    reconnectPeriod: 0,
    connectTimeout: 8000,
    protocolVersion: 4,
  });
  let got = 0;
  watcher.on('message', () => {
    got++;
  });
  const subscribed = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 8000);
    watcher.on('connect', () => {
      watcher.subscribe(TOPIC, { qos: 1 }, (err) => {
        clearTimeout(timer);
        resolve(!err);
      });
    });
  });
  if (!subscribed) {
    watcher.end(true);
    throw new Error('retain watcher failed to subscribe');
  }
  await new Promise((r) => setTimeout(r, 1200));
  watcher.end(true);
  return got;
}
