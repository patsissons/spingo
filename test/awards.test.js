import assert from "node:assert/strict";
import { test } from "node:test";
import { gameAwards, tally } from "../site/js/awards.js";

const players = (...ids) => ids.map((id) => ({ id, place: null, bingoAt: null, toGo: 3, fx: { reacts: 0, pokes: 0, poked: 0 } }));
const events = [{ category: "play" }, { category: "announcer" }, { category: "ad" }, { category: "announcer" }, { category: "other" }];
const by = (awards) => Object.fromEntries(awards.map((a) => [a.playerId, a.id]));

test("everyone gets exactly one award, even in a game where nothing happened", () => {
  const awards = gameAwards({ players: players("a", "b", "c", "d", "e", "f", "g"), timeline: [] });
  assert.equal(awards.length, 7);
  assert.deepEqual(awards.map((a) => a.playerId), ["a", "b", "c", "d", "e", "f", "g"]);
  for (const a of awards) assert.ok(a.emoji && a.title && a.value);
});

test("tally counts what the timeline says", () => {
  const timeline = [
    { type: "mark", idx: 1, by: "a", at: 5000 },
    { type: "mark", idx: 3, by: "a", at: 9000 },
    { type: "mark", idx: 2, by: "b", at: 12000 },
    { type: "unmark", idx: 2, by: "b", at: 13000 },
    { type: "also", idx: 1, player: "b", at: 14000 },
    { type: "dispute", idx: 3, openedBy: "b", markedBy: "a", at: 15000 },
    { type: "resolve", idx: 3, openedBy: "b", markedBy: "a", result: "overturned", at: 16000 },
    { type: "false_bingo", player: "a", at: 17000 },
    { type: "chat", player: "b", text: "hello", at: 18000 },
  ];
  const [a, b] = tally({ players: players("a", "b"), timeline, events, votes: [{ player: "a", vote: "upheld", result: "overturned" }] });
  assert.deepEqual([a.spotted, a.announcer, a.wiped, a.falseCalls, a.firstMarkMs, a.lostVotes], [1, 1, 1, 1, 5000, 1]);
  assert.deepEqual([b.spotted, b.undos, b.sawToo, b.opened, b.won, b.chats, b.longest], [0, 1, 1, 1, 1, 1, 5]);
});

test("the funnier award wins, and nobody gets two", () => {
  const timeline = [
    { type: "mark", idx: 0, by: "a", at: 1000 },
    { type: "mark", idx: 1, by: "a", at: 2000 },
    { type: "false_bingo", player: "a", at: 3000 },
    { type: "mark", idx: 2, by: "b", at: 4000 },
  ];
  const awards = by(gameAwards({ players: players("a", "b", "c"), timeline, events }));
  // a leads on false calls, first mark and most spotted: only the first counts.
  assert.equal(awards.a, "premature");
  // b made the last mark. Quick Draw and Eagle Eye belong to a, so they are not handed down.
  assert.equal(awards.b, "buzzer");
  assert.equal(new Set(Object.values(awards)).size, 3);
});

test("placings and near misses", () => {
  const ps = players("w", "s", "n", "far");
  Object.assign(ps[0], { place: 1, bingoAt: 61000, toGo: 0 });
  Object.assign(ps[1], { place: 2, bingoAt: 90000, toGo: 0 });
  Object.assign(ps[2], { toGo: 1 });
  Object.assign(ps[3], { toGo: 4, fx: { reacts: 5, pokes: 0, poked: 0 } });
  const awards = gameAwards({ players: ps, timeline: [], start: 1000 });
  assert.deepEqual(by(awards), { w: "calledit", s: "podium", n: "soclose", far: "hype" });
  assert.equal(awards[0].value, "bingo at 1:00");
});

test("ties go to whoever joined first", () => {
  const ps = players("a", "b");
  ps[0].fx.pokes = ps[1].fx.pokes = 4;
  assert.equal(by(gameAwards({ players: ps, timeline: [] })).a, "pest");
});
