import './ai';
import { CARD_LIST, DEFAULT_DECK, STARTER_DECK, canAfford } from './cards';
import { explainPeerError, isCompleteRoom, makeRoomId, normalizeRoom, prettyCode } from './room';
import { parseManifest, parsePack, selectAssets } from './sheets';
import { decideOffer, pairRoom, pickOffer } from './lobby';
import { exportCode, importCode, isUnlocked, levelFor, unlockedCards } from './save';
import { DT, Sim } from './sim';
import { INPUT_DELAY, Session, type NetMsg } from './session';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

function fresh(countdown = 0, ai: (0 | 1)[] = []) {
  return new Sim(12345, DEFAULT_DECK, DEFAULT_DECK, ai, countdown);
}

function testPlainDeterminism() {
  const run = () => {
    const s = fresh();
    const idx = s.handIndex(0, 'soldier');
    for (let i = 0; i < 240; i++) {
      if (i === 5) s.step([{ owner: 0, cmd: { type: 'deploy', hand: idx, x: 90, y: 430 } }]);
      else s.step([]);
    }
    return s.hash();
  };
  assert(run() === run(), 'same seed same hash');
}

function testMergeAndMeteor() {
  const s = fresh();
  s.elixir[0] = 10;
  const a = s.hands[0][0];
  s.hands[0][1] = { card: a.card, tier: 1, uid: s.alloc() };
  s.queues[0].push({ card: 'archer', tier: 1, uid: s.alloc() });
  s.step([{ owner: 0, cmd: { type: 'mergeHand', from: 0, to: 1 } }]);
  assert(s.hands[0][1].tier === 2, 'hand merge tier');
  assert(s.hands[0][1].card === a.card, 'merged card stays');

  const soldier = s.handIndex(0, 'soldier');
  assert(soldier >= 0, 'soldier available');
  s.elixir[0] = 10;
  s.step([{ owner: 0, cmd: { type: 'deploy', hand: soldier, x: 100, y: 450 } }]);
  const unit = s.units.find((u) => u.alive && u.card === 'soldier');
  assert(unit, 'soldier spawned');
  const again = s.handIndex(0, 'soldier');
  if (again >= 0 && s.hands[0][again].tier === 1) {
    s.elixir[0] = 10;
    const before = unit!.maxHp;
    s.step([{ owner: 0, cmd: { type: 'deploy', hand: again, x: unit!.x, y: unit!.y } }]);
    const upgraded = s.units.find((u) => u.uid === unit!.uid);
    assert(upgraded && upgraded.tier === 2 && upgraded.maxHp > before, 'field merge upgrades');
  }

  const victimHand = s.handIndex(1, 'soldier');
  assert(victimHand >= 0, 'enemy soldier');
  s.elixir[1] = 10;
  s.step([{ owner: 1, cmd: { type: 'deploy', hand: victimHand, x: 180, y: 160 } }]);
  const victim = s.units.find((u) => u.alive && u.owner === 1);
  assert(victim, 'victim exists');
  const hp0 = victim!.hp;
  s.hands[0][0] = { card: 'meteor', tier: 1, uid: s.alloc() };
  s.elixir[0] = 10;
  s.step([{ owner: 0, cmd: { type: 'deploy', hand: 0, x: victim!.x, y: victim!.y } }]);
  let boom = false;
  for (let i = 0; i < 40; i++) {
    const ev = s.step([]);
    if (ev.some((e) => e.t === 'meteor')) boom = true;
  }
  assert(boom, 'meteor detonates');
  const still = s.units.find((u) => u.uid === victim!.uid);
  assert(!still || !still.alive || still.hp < hp0, 'meteor damages');
}

function testKnightAndRook() {
  const s = fresh();
  s.elixir[0] = 10;
  const k = s.handIndex(0, 'knight');
  s.step([{ owner: 0, cmd: { type: 'deploy', hand: k, x: 120, y: 450 } }]);
  const knight = s.units.find((u) => u.card === 'knight');
  assert(knight, 'knight spawned');
  const y0 = knight!.y;
  for (let i = 0; i < 80; i++) s.step([]);
  const knight2 = s.units.find((u) => u.uid === knight!.uid);
  assert(knight2 && knight2.y < y0 - 20, `knight advanced ${y0} -> ${knight2?.y}`);

  s.elixir[0] = 10;
  s.hands[0][0] = { card: 'rook', tier: 1, uid: s.alloc() };
  const r = 0;
  s.step([{ owner: 0, cmd: { type: 'deploy', hand: r, x: 69, y: 430 } }]);
  const rook = s.units.find((u) => u.alive && u.card === 'rook');
  assert(rook?.charging, 'rook charges');
  const ry = rook!.y;
  for (let i = 0; i < 20; i++) s.step([]);
  const rook2 = s.units.find((u) => u.uid === rook!.uid);
  assert(rook2 && ry - rook2.y > 40, 'rook charges forward');
}

function testAiMatch() {
  const wins = [0, 0, 0];
  for (let seed = 1; seed <= 6; seed++) {
    const s = new Sim(seed * 97 + 3, DEFAULT_DECK, DEFAULT_DECK, [0, 1], 0);
    let guard = 0;
    while (s.phase !== 'end' && guard < 12000) {
      s.step([]);
      guard++;
      for (const u of s.units) {
        assert(Number.isFinite(u.x) && Number.isFinite(u.y) && Number.isFinite(u.hp), 'finite unit');
      }
    }
    assert(s.phase === 'end', `match ${seed} ended in ${guard} ticks phase ${s.phase}`);
    if (s.winner === null) wins[2]++;
    else wins[s.winner]++;
  }
  console.log('ai results p0/p1/draw', wins.join('/'));
  assert(wins[0] + wins[1] + wins[2] === 6, 'six matches');
}

function testLockstep() {
  const left: NetMsg[] = [];
  const right: NetMsg[] = [];
  const a = new Session(fresh(0), 0, (m) => right.push(m));
  const b = new Session(fresh(0), 1, (m) => left.push(m));
  const pump = () => {
    for (let g = 0; g < 80 && (left.length || right.length); g++) {
      const m1 = left.shift();
      if (m1) a.onMsg(m1);
      const m2 = right.shift();
      if (m2) b.onMsg(m2);
    }
  };
  pump();
  for (let i = 0; i < 40; i++) {
    a.update(DT);
    b.update(DT);
    pump();
  }
  assert(a.sim.tick === b.sim.tick && a.sim.tick > 10, `ticks ${a.sim.tick}/${b.sim.tick}`);
  assert(a.sim.hash() === b.sim.hash(), 'lockstep hash');
  const idx = a.sim.handIndex(0, 'soldier');
  a.schedule({ type: 'deploy', hand: idx, x: 100, y: 440 });
  for (let i = 0; i < 40; i++) {
    a.update(DT);
    b.update(DT);
    pump();
  }
  const ua = a.sim.units.some((u) => u.card === 'soldier');
  const ub = b.sim.units.some((u) => u.card === 'soldier');
  assert(ua && ub, 'deploy replicated');
  assert(a.sim.hash() === b.sim.hash(), 'hash after deploy');
}

function testSnapRoundtrip() {
  const s = fresh(0, [1]);
  for (let i = 0; i < 100; i++) s.step([]);
  const snap = s.toSnap();
  const t = fresh();
  t.restore(snap);
  assert(t.hash() === s.hash(), 'snap restores hash');
}

function testRooms() {
  for (let i = 0; i < 100; i++) {
    const id = makeRoomId();
    assert(isCompleteRoom(id), id);
    assert(normalizeRoom(prettyCode(id)) === id, `${prettyCode(id)} did not map back to ${id}`);
    assert(normalizeRoom(id.toUpperCase()) === id, 'uppercase peer id');
    assert(normalizeRoom(`https://spectrallogic.github.io/LeagueOfPeas/?room=${id}`) === id, 'share url');
  }
  assert(normalizeRoom('RB8-QN') === 'loprb8qn', 'printed code');
  assert(normalizeRoom('rb8 qn') === 'loprb8qn', 'spaces');
  assert(normalizeRoom('LOP-2M') === 'loplop2m', 'printed code that starts with LOP');
  assert(normalizeRoom('loplop2m') === 'loplop2m', 'full id whose body starts with lop');
  assert(prettyCode('loplop2m') === 'LOP-2M', 'pretty form');
  assert(explainPeerError({ type: 'peer-unavailable' }).includes('not open'), 'peer-unavailable');
  assert(explainPeerError(new Error('Timed out reaching the host.')).includes('Retry'), 'timeout copy');
}

function testSheets() {
  const parsed = parseManifest({
    _readme: 'ignore me',
    soldier: { file: 'soldier.png', frameW: 64, frameH: 72, frames: 8 },
    nope: { file: '../secret.png', frameW: 8, frameH: 8, frames: 1 },
    bad: { file: 'bad.png', frameW: 0, frameH: 8, frames: 1 },
    sheets: { soldier: { file: 'nested.png', frameW: 8, frameH: 8, frames: 1 } },
  });
  assert(parsed.soldier?.file === 'soldier.png', 'sheet file');
  assert(parsed.soldier?.frames === 8, 'sheet frames');
  assert(!parsed.nope, 'reject paths outside the sprites folder');
  assert(!parsed.bad, 'reject empty frames');
  assert(!parsed.sheets, 'a sheets key is not itself a sprite');
  const wrapped = parseManifest({
    sheets: { jester: { file: 'jester.png', frameW: 32, frameH: 32, frames: 4 } },
  });
  assert(wrapped.jester?.frameW === 32, 'wrapped manifest');
  assert(CARD_LIST.length === 34, 'card count');
  assert(unlockedCards(520).length === CARD_LIST.length, 'level 13 unlocks the full garden');
  assert(STARTER_DECK.length === 8, 'starter deck');
  const code = exportCode({ v: 1, xp: 80, wins: 2, plays: 3 });
  const back = importCode(code);
  assert(back?.xp === 80 && back.wins === 2, 'save code roundtrip');
  assert(importCode(code.slice(0, -1) + '0') === null, 'bad checksum rejected');
  assert(levelFor(0) === 0 && isUnlocked(0, 'soldier') && !isUnlocked(0, 'queen'), 'starters only at level 0');
  assert(unlockedCards(80).includes('turret'), 'level 2 unlocks the turret');
  const planted = fresh();
  planted.elixir[0] = 10;
  planted.hands[0][0] = { card: 'turret', tier: 1, uid: planted.alloc() };
  planted.step([{ owner: 0, cmd: { type: 'deploy', hand: 0, x: 180, y: 420 } }]);
  const turret = planted.units.find((u) => u.card === 'turret');
  assert(turret, 'turret deployed');
  const spot = turret ? { x: turret.x, y: turret.y } : { x: 0, y: 0 };
  for (let i = 0; i < 30; i++) planted.step([]);
  assert(turret && turret.x === spot.x && turret.y === spot.y, 'building does not walk');
  assert(!canAfford(2, 4) && canAfford(4, 4) && !canAfford(3.5, 4), 'full elixir, not the merge discount');
  const south = fresh(0);
  south.elixir[0] = 10;
  south.hands[0][0] = { card: 'soldier', tier: 1, uid: south.alloc() };
  south.step([{ owner: 0, cmd: { type: 'deploy', hand: 0, x: 184, y: 450 } }]);
  const walker = south.units.find((u) => u.owner === 0 && u.card === 'soldier');
  assert(walker, 'walker deployed');
  for (let i = 0; i < 280 && walker && walker.y > 300; i++) south.step([]);
  if (walker && walker.y < 282) {
    const near = Math.min(Math.abs(walker.x - 69), Math.abs(walker.x - 299));
    assert(near < 40, `crossed off a bridge at x ${walker.x}`);
  } else if (walker) {
    assert(Math.abs(walker.x - 184) > 20, 'walker heads for a bridge');
  }
  const gift = fresh(0);
  gift.elixir[0] = 10;
  gift.hands[0][0] = { card: 'butter', tier: 1, uid: gift.alloc() };
  const home = gift.towers.find((t) => t.owner === 0 && t.kind === 'princess');
  assert(home, 'home tower');
  gift.step([{ owner: 0, cmd: { type: 'deploy', hand: 0, x: home!.x, y: home!.y } }]);
  assert(home!.enchant === 'butter' && home!.enchantLeft > 0, 'butter enchants the tower');
  assert(gift.elixir[0] < 10, 'empower spends elixir');
  const qa = 'qaaa';
  const qb = 'qbbb';
  const qc = 'qccc';
  const offer = decideOffer(qa, [qb, qc]);
  assert(offer?.to === qb && offer.room === pairRoom(qa, qb), 'lowest searcher offers the next id');
  assert(decideOffer(qb, [qa, qc]) === null, 'a higher id waits for an offer');
  assert(pickOffer(qb, [{ from: qc, room: 'lopxxxxx' }, { from: qa, room: pairRoom(qa, qb) }])?.from === qa, 'accept the lowest offer');
  assert(pairRoom(qa, qb) === pairRoom(qb, qa), 'pair room ignores order');
  assert(new Set(CARD_LIST).size === CARD_LIST.length, 'card ids are unique');
  const pack = parsePack({
    assets: [
      { file: 'units/soldier.png', kind: 'unit', frame_w: 64, frame_h: 64, frames: 4, card_id: 'soldier' },
      { file: 'units_hd/soldier@2x.png', kind: 'unit_hd', frame_w: 128, frame_h: 128, frames: 4, card_id: 'soldier' },
      { file: 'cards/soldier.png', kind: 'card_portrait', frame_w: 96, frame_h: 96, frames: 1, card_id: 'soldier' },
      { file: 'towers/tower_archer.png', kind: 'tower_archer', frame_w: 48, frame_h: 48, frames: 4 },
      { file: '../secret.png', kind: 'unit', frame_w: 64, frame_h: 64, frames: 4, card_id: 'pawn' },
    ],
  });
  assert(pack.length === 4, 'pack skips paths that leave the sprites folder');
  const hi = selectAssets(pack, true).map((a) => a.file);
  assert(hi.includes('units_hd/soldier@2x.png') && !hi.includes('units/soldier.png'), 'hd phones skip the 1x unit');
  assert(hi.includes('cards/soldier.png'), 'card portraits have no hd twin');
  assert(!hi.some((f) => f.includes('tower_archer')), 'archer strip is not drawn on top of the tower');
  const lo = selectAssets(pack, false).map((a) => a.file);
  assert(lo.includes('units/soldier.png') && !lo.includes('units_hd/soldier@2x.png'), 'low dpr uses the 64px strip');
}

function deliver(a: Session, b: Session, toA: NetMsg[], toB: NetMsg[]) {
  for (let g = 0; g < 80 && (toA.length || toB.length); g++) {
    const m1 = toA.shift();
    if (m1) a.onMsg(m1);
    const m2 = toB.shift();
    if (m2) b.onMsg(m2);
  }
}

function testLossyLockstep() {
  const a = new Sim(99, DEFAULT_DECK, DEFAULT_DECK, [], 3);
  const b = new Sim(99, DEFAULT_DECK, DEFAULT_DECK, [], 3);
  const toA: NetMsg[] = [];
  const toB: NetMsg[] = [];
  let n = 0;
  const keep = (bag: NetMsg[], m: NetMsg) => {
    n++;
    if (n % 5 === 0) bag.push(m);
  };
  const sa = new Session(a, 0, (m) => keep(toB, m));
  const sb = new Session(b, 1, (m) => keep(toA, m));
  for (let i = 0; i < 50; i++) {
    if (i % 3 === 0) {
      sa.resendHb(true);
      sb.resendHb(true);
    }
    deliver(sa, sb, toA, toB);
    sa.update(0.05);
    sb.update(0.05);
  }
  assert(a.tick > 30 && b.tick > 30, `lossy lockstep stalled at ${a.tick}/${b.tick}`);
  assert(Math.abs(a.tick - b.tick) <= INPUT_DELAY, `peers drifted ${a.tick} ${b.tick}`);
  assert(sa.hbSends < 80, `heartbeats still flooding ${sa.hbSends}`);
}

function testGapThenRecover() {
  const toA: NetMsg[] = [];
  const toB: NetMsg[] = [];
  const sa = new Session(fresh(3), 0, (m) => toB.push(m));
  const sb = new Session(fresh(3), 1, (m) => toA.push(m));
  deliver(sa, sb, toA, toB);
  for (let i = 0; i < 8; i++) {
    sa.update(0.05);
    sb.update(0.05);
    deliver(sa, sb, toA, toB);
  }
  const moved = sa.sim.tick;
  assert(moved > 4, `countdown did not move ${moved}`);
  toA.length = 0;
  toB.length = 0;
  for (let i = 0; i < 40; i++) {
    sa.update(0.05);
    sb.update(0.05);
  }
  const stalled = sa.sim.tick;
  assert(stalled < moved + INPUT_DELAY + 2, `blackout ran away to ${stalled} from ${moved}`);
  deliver(sa, sb, toA, toB);
  for (let i = 0; i < 20; i++) {
    sa.resendHb(true);
    sb.resendHb(true);
    deliver(sa, sb, toA, toB);
    sa.update(0.05);
    sb.update(0.05);
  }
  assert(sa.sim.tick > stalled + 5 && sb.sim.tick > stalled + 5, `late window did not unstick ${sa.sim.tick}/${sb.sim.tick}`);
  assert(sa.sim.hash() === sb.sim.hash(), 'hash after the gap');
}

function testHeartbeatCarriesDeploy() {
  const toA: NetMsg[] = [];
  const toB: NetMsg[] = [];
  const sa = new Session(fresh(0), 0, (m) => {
    if (m.t !== 'in') toB.push(m);
  });
  const sb = new Session(fresh(0), 1, (m) => {
    if (m.t !== 'in') toA.push(m);
  });
  deliver(sa, sb, toA, toB);
  for (let i = 0; i < 4; i++) {
    sa.update(DT);
    sb.update(DT);
    deliver(sa, sb, toA, toB);
  }
  const idx = sa.sim.handIndex(0, 'soldier');
  sa.schedule({ type: 'deploy', hand: idx, x: 100, y: 440 });
  for (let i = 0; i < 40; i++) {
    sa.update(DT);
    sb.update(DT);
    deliver(sa, sb, toA, toB);
  }
  assert(sa.sim.units.some((u) => u.card === 'soldier') && sb.sim.units.some((u) => u.card === 'soldier'), 'deploy rode the heartbeat');
  assert(sa.sim.hash() === sb.sim.hash(), 'hash after heartbeat deploy');
}

async function main() {
  testRooms();
  testSheets();
  testPlainDeterminism();
  testMergeAndMeteor();
  testKnightAndRook();
  testSnapRoundtrip();
  testLockstep();
  testLossyLockstep();
  testGapThenRecover();
  testHeartbeatCarriesDeploy();
  testAiMatch();
  console.log('selftest ok');
}

void main();
