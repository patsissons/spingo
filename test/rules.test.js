import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CENTRE,
  CODE_ALPHABET,
  EVENTS_PER_GAME,
  FREE,
  MODES,
  dealCard,
  drawEvents,
  findBingo,
  isCard,
  normaliseCode,
  progress,
  roomCode,
  seededRandom,
  tallyVotes,
} from "../site/js/rules.js";

// A card whose event index equals its position (shifted past the centre),
// so tests can name squares by position.
const plain = Array.from({ length: 25 }, (_, i) =>
  i === CENTRE ? FREE : i < CENTRE ? i : i - 1,
);
const at = (...positions) =>
  new Set(positions.filter((p) => p !== CENTRE).map((p) => plain[p]));

test("every card holds the same 24 events and a free centre", () => {
  const random = seededRandom("room-ABCD");
  const a = dealCard(random);
  const b = dealCard(random);
  assert.ok(isCard(a) && isCard(b));
  assert.notDeepEqual(a, b);
  assert.deepEqual(
    a.filter((e) => e !== FREE).sort((x, y) => x - y),
    b.filter((e) => e !== FREE).sort((x, y) => x - y),
  );
});

test("a seed deals the same card every time", () => {
  assert.deepEqual(dealCard(seededRandom("x")), dealCard(seededRandom("x")));
  assert.notDeepEqual(dealCard(seededRandom("x")), dealCard(seededRandom("y")));
});

test("drawing takes 24 distinct events and refuses a short list", () => {
  const list = Array.from({ length: 40 }, (_, i) => `e${i}`);
  const drawn = drawEvents(list, seededRandom("s"));
  assert.equal(drawn.length, EVENTS_PER_GAME);
  assert.equal(new Set(drawn).size, EVENTS_PER_GAME);
  assert.ok(drawn.every((e) => list.includes(e)));
  assert.throws(() => drawEvents(list.slice(0, 23)), RangeError);
  assert.equal(drawEvents(list.slice(0, 24)).length, 24);
});

test("isCard rejects malformed cards", () => {
  assert.equal(isCard(plain), true);
  assert.equal(isCard(plain.slice(1)), false);
  assert.equal(isCard(plain.map((e) => (e === 3 ? 4 : e))), false);
  assert.equal(isCard(null), false);
});

test("line: rows, columns and diagonals win; the centre is free", () => {
  assert.equal(findBingo(plain, at(), "line"), null);
  assert.deepEqual(findBingo(plain, at(0, 1, 2, 3, 4), "line"), [0, 1, 2, 3, 4]);
  assert.deepEqual(findBingo(plain, at(1, 6, 11, 16, 21), "line"), [1, 6, 11, 16, 21]);
  assert.deepEqual(findBingo(plain, at(10, 11, 13, 14), "line"), [10, 11, 12, 13, 14]);
  assert.deepEqual(findBingo(plain, at(0, 6, 18, 24), "line"), [0, 6, 12, 18, 24]);
  assert.equal(findBingo(plain, at(0, 1, 2, 3), "line"), null);
});

test("the other modes", () => {
  assert.equal(findBingo(plain, at(0, 1, 2, 3, 4), "diagonal"), null);
  assert.ok(findBingo(plain, at(4, 8, 16, 20), "diagonal"));
  assert.ok(findBingo(plain, at(0, 4, 20, 24), "corners"));
  assert.equal(findBingo(plain, at(0, 4, 20), "corners"), null);
  assert.equal(findBingo(plain, at(0, 6, 18, 24), "x"), null);
  assert.ok(findBingo(plain, at(0, 6, 18, 24, 4, 8, 16, 20), "x"));
  assert.ok(findBingo(plain, at(2, 7, 17, 22, 10, 11, 13, 14), "plus"));
  const all = at(...plain.keys());
  assert.ok(findBingo(plain, all, "blackout"));
  all.delete(5);
  assert.equal(findBingo(plain, all, "blackout"), null);
});

test("every pattern stays on the card", () => {
  for (const mode of Object.values(MODES))
    for (const pattern of mode.patterns)
      assert.ok(pattern.every((i) => Number.isInteger(i) && i >= 0 && i < 25));
});

test("progress counts squares to go on the best pattern", () => {
  assert.deepEqual(progress(plain, at(), "line"), { have: 1, need: 5, toGo: 4, marked: 0 });
  assert.deepEqual(progress(plain, at(0, 1, 2), "line"), { have: 3, need: 5, toGo: 2, marked: 3 });
  assert.equal(progress(plain, at(0, 1, 2, 3, 4), "line").toGo, 0);
  assert.equal(progress(plain, at(), "blackout").toGo, 24);
  assert.equal(progress(plain, at(), "corners").toGo, 4);
});

test("votes: majority wins and a tie goes to the coin", () => {
  assert.equal(tallyVotes(["upheld", "upheld", "overturned"], "overturned").result, "upheld");
  assert.equal(tallyVotes(["overturned"], "upheld").result, "overturned");
  const tie = tallyVotes(["upheld", "overturned"], "overturned");
  assert.equal(tie.tie, true);
  assert.equal(tie.result, "overturned");
  assert.equal(tallyVotes([], "upheld").result, "upheld");
});

test("room codes", () => {
  const code = roomCode(seededRandom("c"));
  assert.match(code, /^[A-Z2-9]{4}$/);
  assert.ok([...code].every((c) => CODE_ALPHABET.includes(c)));
  assert.equal(normaliseCode(" ab-cd "), "ABCD");
  assert.equal(normaliseCode("abc"), null);
  assert.equal(normaliseCode("AB!D"), null);
});
