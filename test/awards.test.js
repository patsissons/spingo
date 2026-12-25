import assert from "node:assert/strict";
import { test } from "node:test";
import { gameAwards, gameFacts, tally } from "../site/js/awards.js";
import { CENTRE, FREE } from "../site/js/rules.js";

// A card whose event index is its position, so the top row is events 0-4.
const card = Array.from({ length: 25 }, (_, i) => (i === CENTRE ? FREE : i < CENTRE ? i : i - 1));
const players = (...ids) => ids.map((id) => ({ id, card, place: null, bingoAt: null, toGo: 3, fx: { reacts: 0, pokes: 0, poked: 0 } }));
const events = [{ category: "play" }, { category: "announcer" }, { category: "ad" }, { category: "announcer" }, { category: "other" }];
const won = (awards, playerId) => awards.filter((a) => a.playerId === playerId).map((a) => a.id);

test("a game where nothing happened still gives everyone an award", () => {
  const awards = gameAwards({ players: players("a", "b", "c", "d", "e", "f", "g"), timeline: [] });
  assert.equal(new Set(awards.map((a) => a.playerId)).size, 7);
  for (const a of awards) assert.ok(a.emoji && a.title && a.value);
});

test("tally counts what the timeline says", () => {
  const timeline = [
    { type: "mark", idx: 1, by: "a", at: 5000 },
    { type: "mark", idx: 3, by: "a", at: 9000 },
    { type: "mark", idx: 2, by: "b", at: 12000 },
    { type: "unmark", idx: 2, by: "b", at: 13500 },
    { type: "also", idx: 1, player: "b", at: 14000 },
    { type: "dispute", idx: 3, openedBy: "b", markedBy: "a", at: 15000 },
    { type: "resolve", idx: 3, openedBy: "b", markedBy: "a", result: "overturned", tie: true, at: 16000 },
    { type: "false_bingo", player: "a", at: 17000 },
    { type: "chat", player: "b", text: "hello", at: 18000 },
  ];
  const { players: [a, b], game } = tally({ players: players("a", "b"), timeline, events, end: 30000, votes: [{ player: "a", vote: "upheld", result: "overturned" }] });
  assert.deepEqual([a.spotted, a.announcer, a.wiped, a.challenged, a.falseCalls, a.firstMarkMs, a.rapidMs, a.streak, a.echoed, a.lostVotes], [1, 1, 1, 1, 1, 5000, 4000, 2, 1, 1]);
  assert.deepEqual([b.spotted, b.undos, b.fastestUndoMs, b.sawToo, b.opened, b.won, b.coins, b.fastestDisputeMs, b.chats, b.longest], [0, 1, 1500, 1, 1, 1, 1, 6000, 1, 5]);
  assert.deepEqual([game.marks, game.disputes, game.coins, game.falseCalls, game.droughtMs], [1, 1, 1, 1, 5000]);
});

test("a player can win several awards, and each award has one winner", () => {
  const timeline = [
    { type: "mark", idx: 0, by: "a", at: 1000 },
    { type: "mark", idx: 1, by: "a", at: 2000 },
    { type: "mark", idx: 3, by: "a", at: 3000 },
    { type: "false_bingo", player: "a", at: 3500 },
    { type: "mark", idx: 2, by: "b", at: 50000 },
  ];
  const awards = gameAwards({ players: players("a", "b", "c"), timeline, events, end: 60000 });
  const a = won(awards, "a");
  for (const id of ["premature", "quick", "eagle", "hattrick", "rapid", "starter", "booth"]) assert.ok(a.includes(id), id);
  assert.deepEqual(won(awards, "b"), ["buzzer"]);
  assert.equal(won(awards, "c").length, 1); // a consolation award
  assert.equal(new Set(awards.map((x) => x.id)).size, awards.length);
});

test("how long a bingo sat uncalled", () => {
  const ps = players("a", "b");
  Object.assign(ps[0], { place: 1, bingoAt: 100000, toGo: 0 });
  const timeline = [
    ...[0, 1, 2, 3, 4].map((idx, i) => ({ type: "mark", idx, by: "b", at: 1000 + i * 1000 })),
    { type: "bingo", player: "a", place: 1, at: 100000 },
  ];
  const { players: [a] } = tally({ players: ps, timeline, events, end: 120000 });
  assert.equal(a.callMs, 95000);
  const awards = gameAwards({ players: ps, timeline, events, end: 120000 });
  assert.ok(won(awards, "a").includes("asleep"));
  assert.ok(won(awards, "a").includes("calledit"));
  assert.ok(!awards.some((x) => x.id === "hairtrigger"));
});

test("placings, near misses and ties", () => {
  const ps = players("w", "s", "n", "far");
  Object.assign(ps[0], { place: 1, bingoAt: 61000, toGo: 0 });
  Object.assign(ps[1], { place: 2, bingoAt: 90000, toGo: 0 });
  Object.assign(ps[2], { toGo: 1 });
  Object.assign(ps[3], { toGo: 4, fx: { reacts: 5, pokes: 4, poked: 0 } });
  ps[2].fx.pokes = 4;
  const awards = gameAwards({ players: ps, timeline: [], start: 1000, end: 100000 });
  assert.deepEqual(won(awards, "w"), ["calledit", "silent"]);
  assert.deepEqual(won(awards, "s"), ["late"]);
  // n and far both poked 4 times: n joined first.
  assert.deepEqual(won(awards, "n"), ["soclose", "pest"]);
  assert.deepEqual(won(awards, "far"), ["scenic", "hype"]);
  assert.equal(awards[0].value, "bingo at 1:00");
});

test("facts list only what happened", () => {
  const quiet = gameFacts({ players: players("a"), timeline: [], end: 65000 });
  assert.deepEqual(quiet.map((f) => f.id), ["duration", "marks"]);
  assert.equal(quiet[0].value, "65s");
  const busy = gameFacts({ players: players("a", "b"), events, end: 600000, timeline: [
    { type: "mark", idx: 0, by: "a", at: 1000 }, { type: "mark", idx: 1, by: "b", at: 200000 }, { type: "chat", player: "a", text: "x", at: 5000 },
  ] });
  assert.deepEqual(busy.map((f) => f.id), ["duration", "marks", "drought", "chats"]);
  assert.equal(busy.find((f) => f.id === "drought").value, "3:19");
});
