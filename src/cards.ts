export type CardId =
  | 'soldier'
  | 'archer'
  | 'podlings'
  | 'knight'
  | 'rook'
  | 'bishop'
  | 'stretch'
  | 'triblade'
  | 'clerk'
  | 'meteor'
  | 'tank'
  | 'pawn'
  | 'queen'
  | 'kinglet'
  | 'butter'
  | 'jester'
  | 'fence'
  | 'whistle'
  | 'catapult'
  | 'pickle'
  | 'dizzy'
  | 'compost';

export type CardRole = 'melee' | 'ranged' | 'swarm' | 'chess' | 'tank' | 'support' | 'spell';

export interface CardDef {
  id: CardId;
  name: string;
  cost: number;
  kind: 'unit' | 'spell';
  role: CardRole;
  blurb: string;
  counter: string;
  quips: string[];
  hp: number;
  dmg: number;
  period: number;
  speed: number;
  range: number;
  radius: number;
  count: number;
}

export const TIER2 = {
  hp: 1.7,
  dmg: 1.45,
  speed: 1.06,
  range: 1.06,
  radius: 1.12,
  period: 0.9,
};

export const CARDS: Record<CardId, CardDef> = {
  soldier: {
    id: 'soldier',
    name: 'Pea Soldier',
    cost: 2,
    kind: 'unit',
    role: 'melee',
    blurb: 'A spear pea on a one-pea wage. Dies bravely, and often.',
    counter: 'Pair with Podlings so the tower shoots them first.',
    quips: ['For the garden!', 'I brought my own spear.', 'Is overtime edible?'],
    hp: 430,
    dmg: 68,
    period: 0.95,
    speed: 42,
    range: 28,
    radius: 13,
    count: 1,
  },
  archer: {
    id: 'archer',
    name: 'Pea Archer',
    cost: 3,
    kind: 'unit',
    role: 'ranged',
    blurb: 'Shoots peas at other peas. The ethics board is also a pea.',
    counter: 'Deletes Podlings. Hop Knight lands on its head.',
    quips: ['Loose the salad!', 'I never miss. I often fib.', 'Draw weight: one bean.'],
    hp: 250,
    dmg: 64,
    period: 0.85,
    speed: 34,
    range: 132,
    radius: 12,
    count: 1,
  },
  podlings: {
    id: 'podlings',
    name: 'Podlings',
    cost: 3,
    kind: 'unit',
    role: 'swarm',
    blurb: 'Three peas who failed the height check. Extremely committed.',
    counter: 'Swarm the Royal Pod and the Rook. Meteor ruins their day.',
    quips: ['We count as one!', 'Height is a social construct.', 'Boop.'],
    hp: 118,
    dmg: 30,
    period: 0.7,
    speed: 54,
    range: 20,
    radius: 8,
    count: 3,
  },
  knight: {
    id: 'knight',
    name: 'Hop Knight',
    cost: 4,
    kind: 'unit',
    role: 'chess',
    blurb: 'Hops in an L, over heads and bad ideas.',
    counter: 'Jumps swarm screens onto archers. Pin it with Triblade.',
    quips: ['Knight to pea-4.', 'I only move oddly.', 'Check, you legume.'],
    hp: 620,
    dmg: 96,
    period: 1.05,
    speed: 36,
    range: 30,
    radius: 14,
    count: 1,
  },
  rook: {
    id: 'rook',
    name: 'Rook Roller',
    cost: 5,
    kind: 'unit',
    role: 'chess',
    blurb: 'A castle with legs. Charges straight. Cannot parallel park.',
    counter: 'Tramples a lane. Podlings survive the bump and nibble it.',
    quips: ['Castle coming through!', 'I decline to turn.', 'File this lane under "yours".'],
    hp: 980,
    dmg: 74,
    period: 1.05,
    speed: 26,
    range: 32,
    radius: 16,
    count: 1,
  },
  bishop: {
    id: 'bishop',
    name: 'Bishop Pea',
    cost: 4,
    kind: 'unit',
    role: 'chess',
    blurb: 'Slides on diagonals and blesses enemies with blunt peas.',
    counter: 'Crosses lanes to punish a one-sided push.',
    quips: ['Diagonal absolution!', 'Your lane is merely a suggestion.', 'Amen, and ow.'],
    hp: 360,
    dmg: 62,
    period: 0.9,
    speed: 40,
    range: 124,
    radius: 12,
    count: 1,
  },
  stretch: {
    id: 'stretch',
    name: 'Stretchbeard',
    cost: 5,
    kind: 'unit',
    role: 'melee',
    blurb: 'Pirate captain. Arms like overcooked noodles. Wanted in four gardens.',
    counter: 'Slaps from a distance and yoinks tanks into the pile.',
    quips: ['Stretchy sprout punch!', 'My arms are al dente.', 'Hand over the garnish!'],
    hp: 860,
    dmg: 82,
    period: 1.12,
    speed: 30,
    range: 112,
    radius: 15,
    count: 1,
  },
  triblade: {
    id: 'triblade',
    name: 'Triblade Sprout',
    cost: 4,
    kind: 'unit',
    role: 'melee',
    blurb: 'Three swords. One pea. Zero depth perception.',
    counter: 'Shreds tanks and clerks. Fragile if a tower looks at it.',
    quips: ['Three blades, one pod.', 'Garden dojo, first in class.', 'I named them all Steve.'],
    hp: 410,
    dmg: 44,
    period: 0.2,
    speed: 50,
    range: 30,
    radius: 12,
    count: 1,
  },
  clerk: {
    id: 'clerk',
    name: 'Game Shop Clerk',
    cost: 4,
    kind: 'unit',
    role: 'support',
    blurb: 'Hurls discount cases. Asks enemies if they would like to pre-order.',
    counter: 'The pre-order shout stuns a clump. Archers outrange the pitch.',
    quips: ['Would you like to pre-order?', 'That is full price, sir.', 'Trade-in value: one pea.'],
    hp: 500,
    dmg: 56,
    period: 1.15,
    speed: 30,
    range: 126,
    radius: 13,
    count: 1,
  },
  meteor: {
    id: 'meteor',
    name: 'Fart Meteor',
    cost: 4,
    kind: 'spell',
    role: 'spell',
    blurb: 'A rude green comet. The circle is the warning. Walking out is allowed.',
    counter: 'Punishes clumps and Podlings. Friendly peas are not exempt.',
    quips: ['Incoming bouquet!', 'Hold your nose.', 'This one cleared the break room.'],
    hp: 0,
    dmg: 250,
    period: 1.15,
    speed: 0,
    range: 82,
    radius: 82,
    count: 1,
  },
  tank: {
    id: 'tank',
    name: 'Royal Pod',
    cost: 6,
    kind: 'unit',
    role: 'tank',
    blurb: 'Promoted from side dish to siege engine. Slow, huge, lightly buttered.',
    counter: 'Soaks a tower. Swarm and Triblade melt the butter.',
    quips: ['Bow to the entree.', 'I am lightly buttered.', 'Do not carve yet.'],
    hp: 1680,
    dmg: 78,
    period: 1.25,
    speed: 22,
    range: 34,
    radius: 18,
    count: 1,
  },
  pawn: {
    id: 'pawn',
    name: 'Pea Pawn',
    cost: 1,
    kind: 'unit',
    role: 'chess',
    blurb: 'Marches straight forward. Promotion is a rumor started by the pawn.',
    counter: 'The cheapest merge fodder. A tower still deletes one alone.',
    quips: ['One square. Maybe two.', 'I am the whole army.', 'File closed.'],
    hp: 240,
    dmg: 42,
    period: 0.9,
    speed: 40,
    range: 24,
    radius: 11,
    count: 1,
  },
  queen: {
    id: 'queen',
    name: 'Pea Queen',
    cost: 6,
    kind: 'unit',
    role: 'chess',
    blurb: 'Slides any direction and fires royal peas. The board files a complaint.',
    counter: 'Costs a fortune. Swarm her or meteor the parade.',
    quips: ['Every file is mine.', 'Check, darling.', 'Kneel, or be salad.'],
    hp: 720,
    dmg: 70,
    period: 0.8,
    speed: 38,
    range: 130,
    radius: 14,
    count: 1,
  },
  kinglet: {
    id: 'kinglet',
    name: 'Kinglet',
    cost: 5,
    kind: 'unit',
    role: 'chess',
    blurb: 'Steps one square and pats nearby peas back to health.',
    counter: 'Slow. Focus him before the hug radius matters.',
    quips: ['A tiny crown.', 'Group hug, medically.', 'I brought bandages.'],
    hp: 900,
    dmg: 48,
    period: 1.2,
    speed: 24,
    range: 32,
    radius: 15,
    count: 1,
  },
  butter: {
    id: 'butter',
    name: 'Butter Pat',
    cost: 2,
    kind: 'spell',
    role: 'spell',
    blurb: 'A smaller, faster splat. Still rude. Still dodgeable.',
    counter: 'Chips swarms. Does not delete a Royal Pod.',
    quips: ['Lightly buttered!', 'Slippery justice.', 'Table six is ready.'],
    hp: 0,
    dmg: 140,
    period: 0.7,
    speed: 0,
    range: 56,
    radius: 56,
    count: 1,
  },
  jester: {
    id: 'jester',
    name: 'Jester Pod',
    cost: 3,
    kind: 'unit',
    role: 'chess',
    blurb: 'Hops in an L, but picks the funny one. Sometimes the useful one.',
    counter: 'Unreliable knight. Archers laugh, then get sat on.',
    quips: ['Ta-da, wrong square.', 'The joke is you.', 'Encore in the moat.'],
    hp: 420,
    dmg: 70,
    period: 1,
    speed: 36,
    range: 28,
    radius: 12,
    count: 1,
  },
  fence: {
    id: 'fence',
    name: 'Garden Fence',
    cost: 3,
    kind: 'unit',
    role: 'tank',
    blurb: 'A pea nailed to a picket. Walks like it pays rent by the year.',
    counter: 'Soaks a push. Dizzy Pod and Triblade chew lumber.',
    quips: ['Posted.', 'No ball games.', 'I am load-bearing.'],
    hp: 1100,
    dmg: 36,
    period: 1.3,
    speed: 16,
    range: 28,
    radius: 16,
    count: 1,
  },
  whistle: {
    id: 'whistle',
    name: 'Whistle Pea',
    cost: 3,
    kind: 'unit',
    role: 'support',
    blurb: 'Tweets a foul that makes friends hurry. The referee is also a pea.',
    counter: 'Squishy. Remove it and the parade slows down.',
    quips: ['On your marks!', 'That was offside.', 'I only know one note.'],
    hp: 320,
    dmg: 34,
    period: 1.1,
    speed: 34,
    range: 26,
    radius: 12,
    count: 1,
  },
  catapult: {
    id: 'catapult',
    name: 'Cabbage Toss',
    cost: 4,
    kind: 'unit',
    role: 'ranged',
    blurb: 'Lobs produce in a high arc. The cabbage did not consent.',
    counter: 'Slow shots. Hop on it or walk out of the splash.',
    quips: ['Incoming grocery!', 'Five a day, violently.', 'Catch.'],
    hp: 460,
    dmg: 64,
    period: 1.35,
    speed: 26,
    range: 140,
    radius: 14,
    count: 1,
  },
  pickle: {
    id: 'pickle',
    name: 'Pickle Guard',
    cost: 4,
    kind: 'unit',
    role: 'tank',
    blurb: 'Brined, bitter, and hard to chew. Not a Royal Pod, but close.',
    counter: 'Holds a lane. Swarm still wins the marinade.',
    quips: ['Dill or die.', 'I am the spear.', 'Extra sour.'],
    hp: 980,
    dmg: 55,
    period: 1.15,
    speed: 26,
    range: 30,
    radius: 15,
    count: 1,
  },
  dizzy: {
    id: 'dizzy',
    name: 'Dizzy Pod',
    cost: 4,
    kind: 'unit',
    role: 'melee',
    blurb: 'Spins and clips everyone nearby. Friend or foe is a suggestion.',
    counter: 'Hurts clumps, including yours. Do not stack on it.',
    quips: ['Wheee!', 'The room is moving.', 'I meant to do that.'],
    hp: 480,
    dmg: 50,
    period: 0.85,
    speed: 36,
    range: 30,
    radius: 13,
    count: 1,
  },
  compost: {
    id: 'compost',
    name: 'Compost',
    cost: 2,
    kind: 'spell',
    role: 'spell',
    blurb: 'A small rude pile. Hurts a little and hands you two elixir back.',
    counter: 'Cycle tool. Not a meteor. Do not expect a deleted tank.',
    quips: ['Waste not.', 'Smell you later.', 'This is recycling.'],
    hp: 0,
    dmg: 90,
    period: 0.55,
    speed: 0,
    range: 48,
    radius: 48,
    count: 1,
  },
};

export const CARD_LIST: CardId[] = [
  'soldier',
  'archer',
  'podlings',
  'knight',
  'rook',
  'bishop',
  'stretch',
  'triblade',
  'clerk',
  'meteor',
  'tank',
  'pawn',
  'queen',
  'kinglet',
  'butter',
  'jester',
  'fence',
  'whistle',
  'catapult',
  'pickle',
  'dizzy',
  'compost',
];

/** Showcase deck: duplicate soldier so a hand-merge is possible on game one. */
export const DEFAULT_DECK: CardId[] = [
  'soldier',
  'soldier',
  'archer',
  'knight',
  'rook',
  'stretch',
  'clerk',
  'meteor',
];

export const PRESETS: { name: string; deck: CardId[] }[] = [
  { name: 'Garden Raid', deck: DEFAULT_DECK },
  {
    name: 'Chess Box',
    deck: ['pawn', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'kinglet', 'meteor'],
  },
  {
    name: 'Rude Kitchen',
    deck: ['podlings', 'butter', 'compost', 'dizzy', 'pickle', 'catapult', 'whistle', 'clerk'],
  },
];

/** Dropping on a twin is cheaper, so the hand comes back around faster. */
export const MERGE_RADIUS = 58;

export function playCost(id: CardId, merging: boolean): number {
  const cost = CARDS[id].cost;
  return merging ? Math.max(1, Math.ceil(cost * 0.5)) : cost;
}

export interface ResolvedStats {
  hp: number;
  dmg: number;
  speed: number;
  range: number;
  radius: number;
  period: number;
  count: number;
}

export function statFor(id: CardId, tier: 1 | 2): ResolvedStats {
  const c = CARDS[id];
  const t = tier === 2;
  return {
    hp: Math.round(c.hp * (t ? TIER2.hp : 1)),
    dmg: Math.round(c.dmg * (t ? TIER2.dmg : 1)),
    speed: c.speed * (t ? TIER2.speed : 1),
    range: c.range * (t ? TIER2.range : 1),
    radius: c.radius * (t ? TIER2.radius : 1),
    period: c.period * (t ? TIER2.period : 1),
    count: c.count,
  };
}

export function averageCost(deck: CardId[]): number {
  if (!deck.length) return 0;
  let s = 0;
  for (const id of deck) s += CARDS[id].cost;
  return s / deck.length;
}

export function sanitizeDeck(input: unknown): CardId[] {
  if (!Array.isArray(input) || input.length !== 8) return [...DEFAULT_DECK];
  const counts: Partial<Record<CardId, number>> = {};
  const out: CardId[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string' || !(raw in CARDS)) return [...DEFAULT_DECK];
    const id = raw as CardId;
    const n = (counts[id] ?? 0) + 1;
    if (n > 2) return [...DEFAULT_DECK];
    counts[id] = n;
    out.push(id);
  }
  return out;
}
