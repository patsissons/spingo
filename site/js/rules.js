// Pure game rules. Imported by the pages and by the API routes, so nothing
// here may touch the DOM, the network or the clock.

export const SIZE = 5;
export const CELLS = SIZE * SIZE;
export const CENTRE = 12;
export const EVENTS_PER_GAME = CELLS - 1;
/** What a card holds at the centre instead of an event index. */
export const FREE = -1;

const range = (n) => Array.from({ length: n }, (_, i) => i);
const rows = range(SIZE).map((r) => range(SIZE).map((c) => r * SIZE + c));
const cols = range(SIZE).map((c) => range(SIZE).map((r) => r * SIZE + c));
const diagDown = range(SIZE).map((i) => i * SIZE + i);
const diagUp = range(SIZE).map((i) => i * SIZE + (SIZE - 1 - i));
const union = (...lists) => [...new Set(lists.flat())].sort((a, b) => a - b);

/** Each mode is won by filling any one of its patterns. */
export const MODES = {
  line: {
    name: "Line",
    blurb: "Any row, column or diagonal",
    patterns: [...rows, ...cols, diagDown, diagUp],
  },
  diagonal: {
    name: "Diagonal",
    blurb: "Either diagonal",
    patterns: [diagDown, diagUp],
  },
  corners: {
    name: "Four corners",
    blurb: "All four corner squares",
    patterns: [[0, SIZE - 1, CELLS - SIZE, CELLS - 1]],
  },
  x: {
    name: "X",
    blurb: "Both diagonals",
    patterns: [union(diagDown, diagUp)],
  },
  plus: {
    name: "Plus",
    blurb: "The middle row and the middle column",
    patterns: [union(rows[2], cols[2])],
  },
  blackout: {
    name: "Blackout",
    blurb: "Every square",
    patterns: [range(CELLS)],
  },
};

export const isMode = (mode) => Object.hasOwn(MODES, mode);

/** A repeatable random number generator in [0, 1) from any string. */
export function seededRandom(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(items, random = Math.random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The events one game uses: a random subset of the list. */
export function drawEvents(list, random = Math.random) {
  if (list.length < EVENTS_PER_GAME)
    throw new RangeError(`A list needs at least ${EVENTS_PER_GAME} events`);
  return shuffle(list, random).slice(0, EVENTS_PER_GAME);
}

/**
 * One player's card: 25 cells holding event indexes 0..23 in a random
 * order, with FREE at the centre. Every card has the same events.
 */
export function dealCard(random = Math.random) {
  const card = shuffle(range(EVENTS_PER_GAME), random);
  card.splice(CENTRE, 0, FREE);
  return card;
}

export function isCard(card) {
  return (
    Array.isArray(card) &&
    card.length === CELLS &&
    card[CENTRE] === FREE &&
    [...card].sort((a, b) => a - b).join() ===
      [FREE, ...range(EVENTS_PER_GAME)].join()
  );
}

/** `marked` is a Set (or array) of event indexes that count as marked. */
function filled(card, marked) {
  const set = marked instanceof Set ? marked : new Set(marked);
  return card.map((event) => event === FREE || set.has(event));
}

/** The positions of a completed pattern, or null. */
export function findBingo(card, marked, mode) {
  const on = filled(card, marked);
  return MODES[mode].patterns.find((p) => p.every((i) => on[i])) ?? null;
}

/** How close a card is: squares still needed on its best pattern. */
export function progress(card, marked, mode) {
  const on = filled(card, marked);
  let best = null;
  for (const pattern of MODES[mode].patterns) {
    const have = pattern.filter((i) => on[i]).length;
    if (!best || pattern.length - have < best.toGo)
      best = { have, need: pattern.length, toGo: pattern.length - have };
  }
  return { ...best, marked: on.filter(Boolean).length - 1 };
}

/**
 * A dispute's outcome. `votes` are "upheld" (it happened) or "overturned".
 * A tie goes to `coin` ("upheld" or "overturned"), flipped by the server.
 */
export function tallyVotes(votes, coin) {
  const upheld = votes.filter((v) => v === "upheld").length;
  const overturned = votes.filter((v) => v === "overturned").length;
  const tie = upheld === overturned;
  return {
    upheld,
    overturned,
    tie,
    result: tie ? coin : upheld > overturned ? "upheld" : "overturned",
  };
}

/** Room codes leave out letters and digits that are easy to misread. */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 4;

export function roomCode(random = Math.random) {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++)
    code += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  return code;
}

export function normaliseCode(text) {
  const code = String(text ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return code.length === CODE_LENGTH &&
    [...code].every((c) => CODE_ALPHABET.includes(c))
    ? code
    : null;
}
