// End-of-game awards: one for every player. Pure, so it can be tested.
//
// Each award ranks the players by one thing they did. Awards are handed
// out in the order below, each to its best-scoring player who has not won
// one yet and has still earned it, so nobody gets two and the funnier ones
// go first. Anyone left
// over gets a consolation award. Ties go to whoever joined first.

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** What each player did, counted from the room's timeline. */
export function tally({ players, timeline, votes = [], events = [], start = 0 }) {
  const totals = new Map(
    players.map((p) => [
      p.id,
      {
        id: p.id, place: p.place ?? null, bingoMs: p.bingoAt ? p.bingoAt - start : null, toGo: p.toGo ?? null,
        spotted: 0, undos: 0, sawToo: 0, opened: 0, won: 0, wiped: 0, falseCalls: 0,
        chats: 0, longest: 0, firstMarkMs: null, lastMarkMs: null,
        play: 0, announcer: 0, ad: 0, other: 0, lostVotes: 0, votes: 0,
        reacts: p.fx?.reacts ?? 0, pokes: p.fx?.pokes ?? 0, poked: p.fx?.poked ?? 0,
      },
    ]),
  );
  const get = (playerId) => totals.get(playerId);
  const kind = (idx) => events[idx]?.category ?? "play";
  for (const e of timeline) {
    if (e.type === "mark") {
      const t = get(e.by);
      if (!t) continue;
      t.spotted += 1;
      t[kind(e.idx)] += 1;
      t.firstMarkMs ??= e.at - start;
      t.lastMarkMs = e.at - start;
    } else if (e.type === "unmark") {
      const t = get(e.by);
      if (!t) continue;
      t.undos += 1;
      t.spotted -= 1;
      t[kind(e.idx)] -= 1;
    } else if (e.type === "also") {
      if (get(e.player)) get(e.player).sawToo += 1;
    } else if (e.type === "dispute") {
      if (get(e.openedBy)) get(e.openedBy).opened += 1;
    } else if (e.type === "resolve" && e.result === "overturned") {
      if (get(e.openedBy)) get(e.openedBy).won += 1;
      const t = get(e.markedBy);
      if (t) { t.wiped += 1; t.spotted -= 1; t[kind(e.idx)] -= 1; }
    } else if (e.type === "false_bingo") {
      if (get(e.player)) get(e.player).falseCalls += 1;
    } else if (e.type === "chat") {
      const t = get(e.player);
      if (!t) continue;
      t.chats += 1;
      t.longest = Math.max(t.longest, (e.text ?? "").length);
    }
  }
  for (const v of votes) {
    const t = get(v.player);
    if (!t) continue;
    t.votes += 1;
    if (v.vote !== v.result) t.lostVotes += 1;
  }
  return [...totals.values()];
}

// [id, emoji, title, score, "max" | "min", is this score good enough?, the line under the title,
//  leader only: true when the award is only true of whoever leads everyone]
const AWARDS = [
  ["premature", "🙈", "Premature Celebration", (t) => t.falseCalls, "max", (s) => s >= 1, (t) => `called ${plural(t.falseCalls, "bingo")} that wasn't`],
  ["wolf", "🐺", "Cried Wolf", (t) => t.wiped, "max", (s) => s >= 1, (t) => `${plural(t.wiped, "mark")} wiped off by the room`],
  ["review", "🧑‍⚖️", "Upon Further Review", (t) => t.won, "max", (s) => s >= 1, (t) => `won ${plural(t.won, "dispute")}`],
  ["ref", "🦓", "Armchair Ref", (t) => t.opened, "max", (s) => s >= 1, (t) => `threw ${plural(t.opened, "challenge flag")}`],
  ["contrarian", "🙃", "Contrarian", (t) => t.lostVotes, "max", (s) => s >= 1, (t) => `on the losing side of ${plural(t.lostVotes, "vote")}`],
  ["pest", "👉", "Certified Pest", (t) => t.pokes, "max", (s) => s >= 2, (t) => `poked people ${t.pokes} times`],
  ["target", "🎯", "Poke Magnet", (t) => t.poked, "max", (s) => s >= 2, (t) => `got poked ${t.poked} times`],
  ["butterfingers", "🧈", "Butterfingers", (t) => t.undos, "max", (s) => s >= 1, (t) => `took back ${plural(t.undos, "mark")}`],
  ["metoo", "🦜", "Me Too", (t) => t.sawToo, "max", (s) => s >= 1, (t) => `"saw it too" ${plural(t.sawToo, "time")}`],
  ["hype", "🎉", "Hype Machine", (t) => t.reacts, "max", (s) => s >= 3, (t) => `${t.reacts} reactions`],
  ["commentator", "🗣️", "Colour Commentator", (t) => t.chats, "max", (s) => s >= 3, (t) => `${t.chats} messages in the chat`],
  ["novelist", "📜", "Novelist", (t) => t.longest, "max", (s) => s >= 100, (t) => `one message ran to ${t.longest} characters`],
  ["booth", "🎙️", "Booth Whisperer", (t) => t.announcer, "max", (s) => s >= 2, (t) => `caught ${t.announcer} announcer moments`],
  ["ads", "📺", "Stayed for the Ads", (t) => t.ad, "max", (s) => s >= 2, (t) => `spotted ${t.ad} commercials`],
  ["crowd", "👀", "People Watcher", (t) => t.other, "max", (s) => s >= 2, (t) => `spotted ${t.other} things off the field`],
  ["quick", "⚡", "Quick Draw", (t) => t.firstMarkMs, "min", () => true, (t) => `first on the board, ${clock(t.firstMarkMs)} in`, true],
  ["eagle", "🦅", "Eagle Eye", (t) => t.spotted, "max", (s) => s >= 2, (t) => `spotted ${t.spotted} events first`],
  ["buzzer", "⏱️", "Buzzer Beater", (t) => t.lastMarkMs, "max", () => true, (t) => `made the last mark of the game, at ${clock(t.lastMarkMs)}`, true],
  ["ball", "🏟️", "Eyes on the Ball", (t) => t.play, "max", (s) => s >= 2, (t) => `spotted ${t.play} plays`],
  ["soclose", "😩", "So Close", (t) => (t.place === null && t.toGo === 1 ? 1 : null), "max", () => true, () => "finished one square short"],
  ["calledit", "🏆", "Called It", (t) => (t.place === 1 ? 1 : null), "max", () => true, (t) => (t.bingoMs === null ? "bingo!" : `bingo at ${clock(t.bingoMs)}`)],
  ["podium", "🥈", "Fashionably Late", (t) => (t.place !== null && t.place > 1 ? -t.place : null), "max", () => true, (t) => `got there eventually, in place ${t.place}`],
  ["scenic", "🐢", "Scenic Route", (t) => (t.place === null ? t.toGo : null), "max", (s) => s >= 2, (t) => `still ${t.toGo} squares from bingo`],
  ["silent", "🤐", "Strong Silent Type", (t) => (t.chats === 0 && t.reacts === 0 ? 1 : null), "max", () => true, () => "not one word, not one emoji"],
];

// For anyone the game gave nothing else to: always available.
const CONSOLATION = [
  ["couch", "🛋️", "Couch Anchor", "kept the couch from floating away"],
  ["snacks", "🍿", "Snack Captain", "was probably in the kitchen for all of it"],
  ["vibes", "✨", "Good Vibes Only", "here for the company"],
  ["bench", "🪑", "Bench Depth", "ready to go in if needed"],
  ["mascot", "🦆", "Team Mascot", "morale was never higher"],
];

/**
 * One award per player, in the players' own order:
 * [{ playerId, id, emoji, title, value }]
 */
export function gameAwards(input) {
  const totals = tally(input);
  const won = new Map();
  for (const [id, emoji, title, score, better, ok, value, leaderOnly] of AWARDS) {
    let best = null;
    let bestScore = null;
    let top = null; // the best score among everyone, taken or not
    for (const t of totals) {
      const s = score(t);
      if (s === null || s === undefined) continue;
      if (top === null || (better === "max" ? s > top : s < top)) top = s;
      if (won.has(t.id)) continue;
      if (best === null || (better === "max" ? s > bestScore : s < bestScore)) { best = t; bestScore = s; }
    }
    // If the leader already holds an award, the next best takes this one,
    // as long as it is still true of them.
    if (best && ok(bestScore) && (!leaderOnly || bestScore === top)) won.set(best.id, { playerId: best.id, id, emoji, title, value: value(best) });
  }
  let spare = 0;
  for (const t of totals) {
    if (won.has(t.id)) continue;
    const [id, emoji, title, value] = CONSOLATION[spare++ % CONSOLATION.length];
    won.set(t.id, { playerId: t.id, id, emoji, title, value });
  }
  return totals.map((t) => won.get(t.id));
}
