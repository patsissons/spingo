// End-of-game awards and numbers. Pure, so it can be tested.
//
// Each award goes to the player who leads on one thing they did, and only
// appears when the game supports it, so a busy game hands out many and a
// quiet one few. A player can win several. Anyone who wins none gets a
// consolation award, so nobody leaves empty-handed. Ties go to whoever
// joined first.

import { progress } from "./rules.js";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const secs = (ms) => (ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : ms < 90_000 ? `${Math.round(ms / 1000)}s` : clock(ms));
const least = (a, b) => (a === null ? b : Math.min(a, b));

/**
 * What each player did, replayed from the room's timeline.
 * players: [{ id, card, place, bingoAt, toGo, fx }], in joining order.
 */
export function tally({ players, timeline, votes = [], events = [], mode = "line", start = 0, end = start }) {
  const totals = new Map(
    players.map((p) => [
      p.id,
      {
        id: p.id, place: p.place ?? null, bingoMs: p.bingoAt ? p.bingoAt - start : null, toGo: p.toGo ?? null,
        spotted: 0, undos: 0, fastestUndoMs: null, sawToo: 0, echoed: 0,
        opened: 0, won: 0, wiped: 0, challenged: 0, stood: 0, coins: 0, fastestDisputeMs: null,
        falseCalls: 0, callMs: null,
        chats: 0, longest: 0, firstChatMs: null, lastChatMs: null,
        firstMarkMs: null, lastMarkMs: null, streak: 0, rapidMs: null, early: 0, late: 0,
        play: 0, announcer: 0, ad: 0, other: 0, kinds: 0,
        lostVotes: 0, votes: 0, lateMs: null,
        reacts: p.fx?.reacts ?? 0, pokes: p.fx?.pokes ?? 0, poked: p.fx?.poked ?? 0,
      },
    ]),
  );
  const get = (playerId) => totals.get(playerId);
  const kind = (idx) => events[idx]?.category ?? "play";
  const third = (end - start) / 3;
  const live = new Map(); // idx -> { by, at }, the marks that count right now
  const held = new Map(); // idx -> the mark, while it is disputed
  const readyAt = new Map(); // player -> when their card first had a bingo to call
  const drop = (mark, idx) => {
    const t = get(mark.by);
    if (!t) return;
    t.spotted -= 1;
    t[kind(idx)] -= 1;
  };
  let run = { by: null, n: 0 };
  let marks = 0;
  let lastMarkAt = start;
  let drought = 0;

  for (const e of timeline) {
    const ms = e.at - start;
    if (e.type === "mark") {
      live.set(e.idx, { by: e.by, at: e.at });
      marks += 1;
      drought = Math.max(drought, e.at - lastMarkAt);
      lastMarkAt = e.at;
      run = run.by === e.by ? { by: e.by, n: run.n + 1 } : { by: e.by, n: 1 };
      const t = get(e.by);
      if (t) {
        t.spotted += 1;
        t[kind(e.idx)] += 1;
        t.firstMarkMs ??= ms;
        if (t.lastMarkMs !== null) t.rapidMs = least(t.rapidMs, ms - t.lastMarkMs);
        t.lastMarkMs = ms;
        t.streak = Math.max(t.streak, run.n);
        if (ms <= third) t.early += 1;
        if (ms >= 2 * third) t.late += 1;
      }
    } else if (e.type === "unmark") {
      const mark = live.get(e.idx);
      live.delete(e.idx);
      marks -= 1;
      const t = get(e.by);
      if (t) {
        t.undos += 1;
        if (mark) t.fastestUndoMs = least(t.fastestUndoMs, e.at - mark.at);
      }
      if (mark) drop(mark, e.idx);
    } else if (e.type === "also") {
      if (get(e.player)) get(e.player).sawToo += 1;
      const owner = get(live.get(e.idx)?.by);
      if (owner) owner.echoed += 1;
    } else if (e.type === "dispute") {
      const mark = live.get(e.idx);
      if (mark) held.set(e.idx, mark);
      live.delete(e.idx);
      const t = get(e.openedBy);
      if (t) {
        t.opened += 1;
        if (mark) t.fastestDisputeMs = least(t.fastestDisputeMs, e.at - mark.at);
      }
      if (get(e.markedBy)) get(e.markedBy).challenged += 1;
    } else if (e.type === "resolve") {
      const mark = held.get(e.idx);
      held.delete(e.idx);
      if (e.result === "upheld") {
        if (mark) live.set(e.idx, mark);
        if (get(e.markedBy)) get(e.markedBy).stood += 1;
        if (e.tie && get(e.markedBy)) get(e.markedBy).coins += 1;
      } else {
        marks -= 1;
        if (get(e.openedBy)) get(e.openedBy).won += 1;
        if (e.tie && get(e.openedBy)) get(e.openedBy).coins += 1;
        if (get(e.markedBy)) get(e.markedBy).wiped += 1;
        if (mark) drop(mark, e.idx);
      }
    } else if (e.type === "false_bingo") {
      if (get(e.player)) get(e.player).falseCalls += 1;
    } else if (e.type === "bingo") {
      const t = get(e.player);
      if (t && readyAt.has(e.player)) t.callMs = e.at - readyAt.get(e.player);
    } else if (e.type === "chat") {
      const t = get(e.player);
      if (t) {
        t.chats += 1;
        t.longest = Math.max(t.longest, (e.text ?? "").length);
        t.firstChatMs ??= ms;
        t.lastChatMs = ms;
      }
    } else if (e.type === "join") {
      if (get(e.player) && ms > 0) get(e.player).lateMs = ms;
    }
    // When did each card first have a bingo sitting on it, uncalled?
    if (["mark", "unmark", "dispute", "resolve"].includes(e.type)) {
      const on = new Set(live.keys());
      for (const p of players) {
        if (!p.card) continue;
        const ready = progress(p.card, on, mode).toGo === 0;
        if (ready && !readyAt.has(p.id)) readyAt.set(p.id, e.at);
        else if (!ready && get(p.id).callMs === null) readyAt.delete(p.id);
      }
    }
  }
  for (const v of votes) {
    const t = get(v.player);
    if (!t) continue;
    t.votes += 1;
    if (v.vote !== v.result) t.lostVotes += 1;
  }
  const list = [...totals.values()];
  for (const t of list) t.kinds = ["play", "announcer", "ad", "other"].filter((k) => t[k] > 0).length;
  const sum = (key) => list.reduce((n, t) => n + t[key], 0);
  return {
    players: list,
    game: {
      durationMs: Math.max(0, end - start),
      marks,
      droughtMs: Math.max(drought, marks ? 0 : end - start),
      disputes: sum("opened"),
      coins: sum("coins"),
      falseCalls: sum("falseCalls"),
      chats: sum("chats"),
      chatters: list.filter((t) => t.chats > 0).length,
      reacts: sum("reacts"),
      pokes: sum("pokes"),
      sawToo: sum("sawToo"),
      bingos: list.filter((t) => t.place !== null).length,
      firstBingoMs: list.reduce((best, t) => (t.bingoMs === null ? best : least(best, t.bingoMs)), null),
    },
  };
}

const max = "max";
const min = "min";
const always = () => true;
const atLeast = (n) => (s) => s >= n;

// [id, emoji, title, score, best is, good enough? (score, game), the line under the title]
// A score of null means the award cannot apply to that player.
const AWARDS = [
  // How it ended
  ["calledit", "🏆", "Called It", (t) => (t.place === 1 ? 1 : null), max, always, (t) => (t.bingoMs === null ? "bingo!" : `bingo at ${clock(t.bingoMs)}`)],
  ["late", "🥈", "Fashionably Late", (t) => (t.place !== null && t.place > 1 ? -t.place : null), max, always, (t) => `got there eventually, in place ${t.place}`],
  ["soclose", "😩", "So Close", (t) => (t.place === null && t.toGo === 1 ? 1 : null), max, always, () => "finished one square short"],
  ["scenic", "🐢", "Scenic Route", (t) => (t.place === null ? t.toGo : null), max, atLeast(2), (t) => `still ${t.toGo} squares from bingo`],
  ["hairtrigger", "🚨", "Hair Trigger", (t) => t.callMs, min, (s) => s <= 30_000, (t) => `called bingo ${secs(t.callMs)} after it landed`],
  ["asleep", "😴", "Asleep at the Wheel", (t) => t.callMs, max, atLeast(45_000), (t) => `sat on a bingo for ${secs(t.callMs)}`],
  ["premature", "🙈", "Premature Celebration", (t) => t.falseCalls, max, atLeast(1), (t) => `called ${plural(t.falseCalls, "bingo")} that wasn't`],
  // Spotting
  ["quick", "⚡", "Quick Draw", (t) => t.firstMarkMs, min, always, (t) => `first on the board, ${clock(t.firstMarkMs)} in`],
  ["eagle", "🦅", "Eagle Eye", (t) => t.spotted, max, atLeast(2), (t) => `spotted ${t.spotted} events first`],
  ["hattrick", "🎩", "Hat Trick", (t) => t.streak, max, atLeast(3), (t) => `${t.streak} marks in a row`],
  ["rapid", "🔥", "Rapid Fire", (t) => t.rapidMs, min, (s) => s <= 15_000, (t) => `two marks ${secs(t.rapidMs)} apart`],
  ["starter", "🚀", "Fast Starter", (t) => t.early, max, atLeast(2), (t) => `${t.early} marks in the opening third`],
  ["garbage", "🧹", "Garbage Time Hero", (t) => t.late, max, atLeast(2), (t) => `${t.late} marks in the final third`],
  ["buzzer", "⏱️", "Buzzer Beater", (t) => t.lastMarkMs, max, always, (t) => `made the last mark of the game, at ${clock(t.lastMarkMs)}`],
  ["rainbow", "🌈", "Sees Everything", (t) => t.kinds, max, atLeast(4), () => "spotted a play, an announcer, an ad and the crowd"],
  ["ball", "🏟️", "Eyes on the Ball", (t) => t.play, max, atLeast(2), (t) => `spotted ${t.play} plays`],
  ["booth", "🎙️", "Booth Whisperer", (t) => t.announcer, max, atLeast(2), (t) => `caught ${t.announcer} announcer moments`],
  ["ads", "📺", "Stayed for the Ads", (t) => t.ad, max, atLeast(2), (t) => `spotted ${t.ad} commercials`],
  ["crowd", "👀", "People Watcher", (t) => t.other, max, atLeast(2), (t) => `spotted ${t.other} things off the field`],
  ["metoo", "🦜", "Me Too", (t) => t.sawToo, max, atLeast(1), (t) => `"saw it too" ${plural(t.sawToo, "time")}`],
  ["witnesses", "🤝", "Reliable Witness", (t) => t.echoed, max, atLeast(2), (t) => `${t.echoed} people backed up their marks`],
  ["butterfingers", "🧈", "Butterfingers", (t) => t.undos, max, atLeast(1), (t) => `took back ${plural(t.undos, "mark")}`],
  ["regret", "⏪", "Instant Regret", (t) => t.fastestUndoMs, min, (s) => s <= 4000, (t) => `took one back after ${secs(t.fastestUndoMs)}`],
  // Disputes
  ["ref", "🦓", "Armchair Ref", (t) => t.opened, max, atLeast(1), (t) => `threw ${plural(t.opened, "challenge flag")}`],
  ["review", "🧑‍⚖️", "Upon Further Review", (t) => t.won, max, atLeast(1), (t) => `won ${plural(t.won, "dispute")}`],
  ["replay", "📼", "Instant Replay", (t) => t.fastestDisputeMs, min, (s) => s <= 10_000, (t) => `challenged a mark ${secs(t.fastestDisputeMs)} after it went up`],
  ["wolf", "🐺", "Cried Wolf", (t) => t.wiped, max, atLeast(1), (t) => `${plural(t.wiped, "mark")} wiped off by the room`],
  ["wanted", "🚔", "Most Wanted", (t) => t.challenged, max, atLeast(2), (t) => `had ${t.challenged} marks challenged`],
  ["stood", "🧱", "Stood the Test", (t) => t.stood, max, atLeast(1), (t) => `${plural(t.stood, "mark")} survived a challenge`],
  ["clean", "🛡️", "Beyond Reproach", (t) => (t.challenged === 0 ? t.spotted : null), max, atLeast(4), (t) => `${t.spotted} marks, not one challenged`],
  ["coin", "🪙", "Heads I Win", (t) => t.coins, max, atLeast(1), (t) => `won ${plural(t.coins, "coin flip")}`],
  ["contrarian", "🙃", "Contrarian", (t) => t.lostVotes, max, atLeast(1), (t) => `on the losing side of ${plural(t.lostVotes, "vote")}`],
  // The room
  ["commentator", "🗣️", "Colour Commentator", (t) => t.chats, max, atLeast(3), (t) => `${t.chats} messages in the chat`],
  ["novelist", "📜", "Novelist", (t) => t.longest, max, atLeast(100), (t) => `one message ran to ${t.longest} characters`],
  ["firstword", "💬", "First Word", (t) => t.firstChatMs, min, (_, g) => g.chatters >= 2, (t) => `broke the silence at ${clock(t.firstChatMs)}`],
  ["lastword", "🎤", "Last Word", (t) => t.lastChatMs, max, (_, g) => g.chatters >= 2, () => "had the final say in the chat"],
  ["hype", "🎉", "Hype Machine", (t) => t.reacts, max, atLeast(3), (t) => `${t.reacts} reactions`],
  ["pest", "👉", "Certified Pest", (t) => t.pokes, max, atLeast(2), (t) => `poked people ${t.pokes} times`],
  ["target", "🥊", "Punching Bag", (t) => t.poked, max, atLeast(2), (t) => `got poked ${t.poked} times`],
  ["silent", "🤐", "Strong Silent Type", (t) => (t.chats === 0 && t.reacts === 0 && t.pokes === 0 ? 1 : null), max, (_, g) => g.chats + g.reacts > 0, () => "not one word, not one emoji"],
  ["tardy", "🚪", "Missed Kickoff", (t) => t.lateMs, max, atLeast(30_000), (t) => `walked in ${clock(t.lateMs)} after the start`],
];

// For anyone the game gave nothing else to.
const CONSOLATION = [
  ["couch", "🛋️", "Couch Anchor", "kept the couch from floating away"],
  ["snacks", "🍿", "Snack Captain", "was probably in the kitchen for all of it"],
  ["vibes", "✨", "Good Vibes Only", "here for the company"],
  ["bench", "🪑", "Bench Depth", "ready to go in if needed"],
  ["mascot", "🦆", "Team Mascot", "morale was never higher"],
];

/**
 * Every award the game supports, in the order above, then a consolation
 * award for each player who won none: [{ id, emoji, title, playerId, value }]
 */
export function gameAwards(input) {
  const { players, game } = tally(input);
  const awards = [];
  for (const [id, emoji, title, score, better, ok, value] of AWARDS) {
    let best = null;
    let bestScore = null;
    for (const t of players) {
      const s = score(t);
      if (s === null || s === undefined) continue;
      if (best === null || (better === max ? s > bestScore : s < bestScore)) { best = t; bestScore = s; }
    }
    if (best && ok(bestScore, game)) awards.push({ id, emoji, title, playerId: best.id, value: value(best) });
  }
  const winners = new Set(awards.map((a) => a.playerId));
  let spare = 0;
  for (const t of players) {
    if (winners.has(t.id)) continue;
    const [id, emoji, title, value] = CONSOLATION[spare++ % CONSOLATION.length];
    awards.push({ id, emoji, title, playerId: t.id, value });
  }
  return awards;
}

/** The game in numbers: [{ id, label, value }]. Only what happened is listed. */
export function gameFacts(input) {
  const { game } = tally(input);
  const facts = [
    { id: "duration", label: "Played for", value: secs(game.durationMs) },
    { id: "marks", label: "Squares marked", value: `${game.marks} of 24` },
  ];
  const add = (show, id, label, value) => { if (show) facts.push({ id, label, value }); };
  add(game.firstBingoMs !== null, "firstbingo", "First bingo", clock(game.firstBingoMs ?? 0));
  add(game.bingos > 1, "bingos", "Bingos", `${game.bingos}`);
  add(game.marks > 1, "drought", "Longest dry spell", secs(game.droughtMs));
  add(game.disputes > 0, "disputes", "Disputes", `${game.disputes}`);
  add(game.coins > 0, "coins", "Coin flips", `${game.coins}`);
  add(game.falseCalls > 0, "false", "False bingos", `${game.falseCalls}`);
  add(game.sawToo > 0, "sawtoo", "“Saw it too”", `${game.sawToo}`);
  add(game.chats > 0, "chats", "Messages", `${game.chats}`);
  add(game.reacts > 0, "reacts", "Reactions", `${game.reacts}`);
  add(game.pokes > 0, "pokes", "Pokes", `${game.pokes}`);
  return facts;
}
