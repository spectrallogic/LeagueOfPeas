import { CARDS, type CardId } from './cards';
import { Sim, type Cmd } from './sim';
import {
  ARENA_H,
  ARENA_W,
  LANE_X,
  RIVER_Y0,
  RIVER_Y1,
  nearestLegal,
  ownHalf,
  type PlayerId,
} from './world';

const COUNTER: Partial<Record<CardId, CardId[]>> = {
  soldier: ['archer', 'triblade', 'podlings'],
  archer: ['knight', 'rook', 'triblade', 'stretch'],
  podlings: ['archer', 'meteor', 'clerk'],
  knight: ['podlings', 'triblade', 'soldier'],
  rook: ['podlings', 'knight', 'meteor', 'bishop'],
  bishop: ['knight', 'triblade', 'rook'],
  stretch: ['podlings', 'triblade', 'meteor'],
  triblade: ['soldier', 'podlings', 'archer'],
  clerk: ['knight', 'triblade', 'meteor'],
  tank: ['podlings', 'triblade', 'meteor', 'stretch'],
};

function backY(p: PlayerId): number {
  return p === 0 ? ARENA_H - 78 : 78;
}
function frontY(p: PlayerId): number {
  return p === 0 ? RIVER_Y1 + 46 : RIVER_Y0 - 46;
}

Sim.decide = function pick(sim: Sim, p: PlayerId): Cmd | null {
  const roll = sim.rand();
  if (sim.phase === 'countdown' || sim.phase === 'end') return null;
  const elixir = sim.elixir[p];
  const hand = sim.hands[p];
  const playable = hand
    .map((c, i) => ({ c, i, cost: CARDS[c.card].cost }))
    .filter((x) => x.cost <= elixir + 0.001);
  if (!playable.length) return null;

  const enemies = sim.units.filter((u) => u.alive && u.owner !== p);
  const friends = sim.units.filter((u) => u.alive && u.owner === p);
  const threats = enemies.filter((e) => (p === 0 ? e.y > RIVER_Y1 + 28 : e.y < RIVER_Y0 - 28));

  if (sim.queues[p].length && elixir < 3 && roll < 0.55) {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        if (i === j) continue;
        const a = hand[i];
        const b = hand[j];
        if (a.card === b.card && a.tier === 1 && b.tier === 1) {
          return { type: 'mergeHand', from: i, to: j };
        }
      }
    }
  }

  if (threats.length >= 3) {
    const met = playable.find((x) => x.c.card === 'meteor');
    if (met) {
      const cx = threats.reduce((s, u) => s + u.x, 0) / threats.length;
      const cy = threats.reduce((s, u) => s + u.y, 0) / threats.length;
      return { type: 'deploy', hand: met.i, x: cx, y: cy };
    }
  }

  if (!threats.length && elixir < 5.4 && roll < 0.12) return null;

  if (threats.length) {
    const depth = (y: number) => (p === 0 ? y : ARENA_H - y);
    const threat = threats.slice().sort((a, b) => depth(b.y) - depth(a.y) || b.hp - a.hp)[0];
    const prefer = COUNTER[threat.card] ?? ['soldier', 'archer', 'podlings'];
    const choice =
      playable.find((x) => prefer.includes(x.c.card)) ??
      playable.find((x) => x.c.card !== 'meteor' && x.c.card !== 'tank') ??
      playable[0];
    if (choice.c.card === 'meteor') {
      return { type: 'deploy', hand: choice.i, x: threat.x, y: threat.y };
    }
    const lane = threat.x < ARENA_W / 2 ? 0 : 1;
    const y = p === 0 ? Math.min(ARENA_H - 86, threat.y + 64) : Math.max(86, threat.y - 64);
    const spot = nearestLegal(p, choice.c.card, LANE_X[lane], y);
    if (spot) return { type: 'deploy', hand: choice.i, x: spot.x, y: spot.y };
  }

  if (elixir > 6) {
    for (const fr of friends) {
      if (fr.tier !== 1 || !ownHalf(p, fr.y)) continue;
      const hc = playable.find((x) => x.c.card === fr.card && x.c.tier === 1);
      if (hc && elixir >= hc.cost + 2) {
        return { type: 'deploy', hand: hc.i, x: fr.x, y: fr.y };
      }
    }
  }

  const clump = cluster(enemies.filter((e) => !ownHalf(p, e.y)));
  if (clump && clump.n >= 3) {
    const met = playable.find((x) => x.c.card === 'meteor');
    const friendsIn = friends.filter((f) => Math.hypot(f.x - clump.x, f.y - clump.y) < 90).length;
    if (met && friendsIn <= 1 && roll < 0.8) {
      return { type: 'deploy', hand: met.i, x: clump.x, y: clump.y };
    }
  }

  const lane = threats.length ? bestLane(sim, p, friends) : sim.favLane[p];
  const x = LANE_X[lane] + (roll - 0.5) * 24;
  const building = friends.length < 2;
  const order: CardId[] = building
    ? ['tank', 'stretch', 'rook', 'knight', 'clerk', 'soldier', 'archer', 'bishop', 'podlings', 'triblade']
    : ['meteor', 'podlings', 'soldier', 'triblade', 'knight', 'archer', 'clerk', 'bishop', 'stretch', 'rook', 'tank'];
  let choice: (typeof playable)[number] | null = null;
  for (const id of order) {
    if (id === 'meteor') continue;
    const hit = playable.find((c) => c.c.card === id);
    if (hit) {
      choice = hit;
      break;
    }
  }
  if (!choice) choice = playable.find((c) => c.c.card !== 'meteor') ?? null;
  if (!choice) return null;
  const back = ['tank', 'stretch', 'archer', 'clerk', 'bishop', 'rook'].includes(choice.c.card);
  const y = back || building ? backY(p) : frontY(p);
  const spot = nearestLegal(p, choice.c.card, x, y);
  if (!spot) return null;
  return { type: 'deploy', hand: choice.i, x: spot.x, y: spot.y };
};

function cluster(units: { x: number; y: number }[]): { x: number; y: number; n: number } | null {
  if (units.length < 3) return null;
  let best: { x: number; y: number; n: number } | null = null;
  for (const u of units) {
    const near = units.filter((o) => Math.hypot(o.x - u.x, o.y - u.y) < 70);
    if (!best || near.length > best.n) {
      const x = near.reduce((s, o) => s + o.x, 0) / near.length;
      const y = near.reduce((s, o) => s + o.y, 0) / near.length;
      best = { x, y, n: near.length };
    }
  }
  return best;
}

function bestLane(sim: Sim, p: PlayerId, friends: { x: number }[]): 0 | 1 {
  const enemyPrincess = sim.towers.filter((t) => t.owner !== p && t.kind === 'princess' && t.alive);
  if (enemyPrincess.length === 1) return enemyPrincess[0].x < ARENA_W / 2 ? 0 : 1;
  const left = friends.filter((f) => f.x < ARENA_W / 2).length;
  const right = friends.length - left;
  if (left !== right) return left > right ? 0 : 1;
  let best: 0 | 1 = 0;
  let bestHp = Infinity;
  for (const lane of [0, 1] as const) {
    const t = enemyPrincess.find((tw) => (tw.x < ARENA_W / 2 ? 0 : 1) === lane);
    const hp = t ? t.hp : 0;
    if (hp < bestHp) {
      bestHp = hp;
      best = lane;
    }
  }
  return best;
}
