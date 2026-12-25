// POST /api/rooms/:code/:action. Every move in a game comes through here:
// the route checks it, writes it, then tells the room.

import {
  dealCard,
  drawEvents,
  EVENTS_PER_GAME,
  findBingo,
  tallyVotes,
} from "../../../site/js/rules.js";
import { clean, id, now, readBody, secureRandom, sql } from "../../_lib/core.js";
import { requirePlayer } from "../../_lib/player.js";
import {
  DISPUTE_WINDOW_MS,
  FALSE_CALL_MS,
  MAX_PLAYERS,
  ONLINE_MS,
  SETTLE_MS,
  UNDO_MS,
  VOTE_MS,
  emit,
  loadRoom,
  loadSeat,
} from "../../_lib/room.js";
import { readSettings } from "../index.js";

export const REACTIONS = ["🔥", "😂", "😱", "👏", "🙄", "💀", "🎉", "🍺"];

const need = (ctx, ok, status, code, message) => {
  if (!ok) ctx.error(status, code, message);
};
const live = (ctx, room) =>
  need(ctx, room.status === "live", 409, "not_live", "The game is not being played right now");
const host = (ctx, room, player) =>
  need(ctx, room.host === player.id, 403, "host_only", "Only the host can do that");

function eventIndex(ctx, value) {
  need(
    ctx,
    Number.isInteger(value) && value >= 0 && value < EVENTS_PER_GAME,
    400,
    "invalid_request",
    "idx must be an event on the card",
  );
  return value;
}

async function endRoom(ctx, room, reason) {
  const time = now();
  const done = await sql(
    ctx,
    "UPDATE rooms SET status = 'ended', ended = ? WHERE code = ? AND status = 'live'",
    time,
    room.code,
  ).run();
  if (done.meta.changes) await emit(ctx, room.code, "end", { reason }, { at: time });
}

/** Settles a dispute once. `force` closes it even if some have not voted. */
async function settle(ctx, room, dispute, force) {
  const [votes, seats] = await Promise.all([
    sql(ctx, "SELECT vote FROM votes WHERE dispute = ?", dispute.id).all(),
    sql(ctx, "SELECT COUNT(*) AS n FROM room_players WHERE room = ?", room.code).first(),
  ]);
  if (!force && votes.results.length < seats.n) return null;
  const coin = secureRandom() < 0.5 ? "upheld" : "overturned";
  const tally = tallyVotes(votes.results.map((v) => v.vote), coin);
  const time = now();
  const closed = await sql(
    ctx,
    "UPDATE disputes SET result = ?, tie = ?, coin = ?, resolved_at = ? WHERE id = ? AND result IS NULL",
    tally.result,
    tally.tie ? 1 : 0,
    tally.tie ? coin : null,
    time,
    dispute.id,
  ).run();
  if (!closed.meta.changes) return null;
  if (tally.result === "upheld") {
    await sql(
      ctx,
      "UPDATE marks SET state = 'upheld' WHERE room = ? AND idx = ? AND state = 'disputed'",
      room.code,
      dispute.idx,
    ).run();
  } else {
    await sql(
      ctx,
      "DELETE FROM marks WHERE room = ? AND idx = ? AND state = 'disputed'",
      room.code,
      dispute.idx,
    ).run();
  }
  return emit(
    ctx,
    room.code,
    "resolve",
    {
      dispute: dispute.id,
      idx: dispute.idx,
      result: tally.result,
      tie: tally.tie,
      upheld: tally.upheld,
      overturned: tally.overturned,
      markedBy: dispute.marked_by,
      openedBy: dispute.opened_by,
    },
    { at: time },
  );
}

const actions = {
  async join(ctx, room, player) {
    need(ctx, room.status !== "ended", 409, "ended", "That game is over");
    const time = now();
    const count = await sql(ctx, "SELECT COUNT(*) AS n FROM room_players WHERE room = ?", room.code).first();
    const card = room.status === "live" ? JSON.stringify(dealCard(secureRandom)) : null;
    const seat = await sql(
      ctx,
      `INSERT INTO room_players (room, player, ready, card, joined, seen)
       SELECT ?, ?, 0, ?, ?, ? WHERE ? < ?
       ON CONFLICT (room, player) DO NOTHING`,
      room.code, player.id, card, time, time, count.n, MAX_PLAYERS,
    ).run();
    if (seat.meta.changes) {
      await emit(ctx, room.code, "join", { name: player.name }, { player: player.id, at: time });
    } else {
      const existing = await sql(
        ctx,
        "SELECT 1 FROM room_players WHERE room = ? AND player = ?",
        room.code, player.id,
      ).first();
      need(ctx, existing, 409, "room_full", "That room is full");
    }
    return { ok: true };
  },

  async settings(ctx, room, player, body) {
    host(ctx, room, player);
    need(ctx, room.status === "lobby", 409, "started", "Settings are locked once the game starts");
    const s = await readSettings(ctx, body, player, room);
    await sql(
      ctx,
      "UPDATE rooms SET title = ?, home = ?, away = ?, logo = ?, list_id = ?, mode = ?, after_bingo = ?, dispute_limit = ?, group_id = ? WHERE code = ?",
      s.title, s.home, s.away, s.logo, s.list_id, s.mode, s.after_bingo, s.dispute_limit, s.group_id, room.code,
    ).run();
    await emit(ctx, room.code, "settings", {}, { log: false });
    return { ok: true };
  },

  async ready(ctx, room, player, body) {
    await loadSeat(ctx, room, player);
    need(ctx, room.status === "lobby", 409, "started", "The game has already started");
    const ready = body.ready ? 1 : 0;
    await sql(ctx, "UPDATE room_players SET ready = ? WHERE room = ? AND player = ?", ready, room.code, player.id).run();
    await emit(ctx, room.code, "ready", { player: player.id, ready: Boolean(ready) }, { log: false });
    return { ok: true };
  },

  async start(ctx, room, player) {
    host(ctx, room, player);
    need(ctx, room.status === "lobby", 409, "started", "The game has already started");
    const [seats, list] = await Promise.all([
      sql(ctx, "SELECT player, ready FROM room_players WHERE room = ?", room.code).all(),
      sql(ctx, "SELECT text, category FROM list_events WHERE list_id = ? ORDER BY position", room.list_id ?? "").all(),
    ]);
    const waiting = seats.results.filter((s) => !s.ready && s.player !== room.host);
    need(ctx, waiting.length === 0, 409, "not_ready", "Not everyone is ready yet");
    need(
      ctx,
      list.results.length >= EVENTS_PER_GAME,
      409,
      "list_too_short",
      `The event list needs at least ${EVENTS_PER_GAME} events`,
    );
    const time = now();
    const claimed = await sql(
      ctx,
      "UPDATE rooms SET status = 'live', started = ? WHERE code = ? AND status = 'lobby'",
      time, room.code,
    ).run();
    need(ctx, claimed.meta.changes, 409, "started", "The game has already started");
    const events = drawEvents(list.results, secureRandom);
    await ctx.db.batch([
      ...events.map((e, idx) =>
        sql(ctx, "INSERT INTO room_events (room, idx, text, category) VALUES (?, ?, ?, ?)", room.code, idx, e.text, e.category),
      ),
      ...seats.results.map((s) =>
        sql(
          ctx,
          "UPDATE room_players SET card = ? WHERE room = ? AND player = ?",
          JSON.stringify(dealCard(secureRandom)), room.code, s.player,
        ),
      ),
    ]);
    await emit(ctx, room.code, "start", {}, { player: player.id, at: time });
    return { ok: true };
  },

  async end(ctx, room, player) {
    host(ctx, room, player);
    live(ctx, room);
    await endRoom(ctx, room, "host");
    return { ok: true };
  },

  async ping(ctx, room, player) {
    const time = now();
    await sql(ctx, "UPDATE room_players SET seen = ? WHERE room = ? AND player = ?", time, room.code, player.id).run();
    const online = await sql(
      ctx,
      "SELECT player FROM room_players WHERE room = ? AND seen > ?",
      room.code, time - ONLINE_MS,
    ).all();
    return { online: online.results.map((r) => r.player), now: time };
  },

  async mark(ctx, room, player, body) {
    live(ctx, room);
    await loadSeat(ctx, room, player);
    const idx = eventIndex(ctx, body.idx);
    const time = now();
    // A mark the room voted off cannot simply be put back by its maker:
    // someone else has to see it happen.
    const wiped = await sql(
      ctx,
      "SELECT 1 FROM disputes WHERE room = ? AND idx = ? AND result = 'overturned' AND marked_by = ?",
      room.code, idx, player.id,
    ).first();
    need(ctx, !wiped, 409, "ruled_out", "The room ruled against your mark there. Someone else has to mark it.");
    const made = await sql(
      ctx,
      "INSERT INTO marks (room, idx, by, at, state) VALUES (?, ?, ?, ?, 'marked') ON CONFLICT (room, idx) DO NOTHING",
      room.code, idx, player.id, time,
    ).run();
    if (!made.meta.changes) {
      // Someone got there first: add this player to the square as having
      // seen it too. It changes nothing else about the mark.
      const added = await sql(
        ctx,
        `UPDATE marks SET also = json_insert(also, '$[#]', ?3)
         WHERE room = ?1 AND idx = ?2 AND by != ?3
           AND NOT EXISTS (SELECT 1 FROM json_each(marks.also) WHERE value = ?3)`,
        room.code, idx, player.id,
      ).run();
      if (added.meta.changes)
        await emit(ctx, room.code, "also", { idx, player: player.id }, { player: player.id, at: time });
      return { ok: true, also: true };
    }
    await emit(ctx, room.code, "mark", { idx, by: player.id }, { player: player.id, at: time });
    return { ok: true };
  },

  async unmark(ctx, room, player, body) {
    live(ctx, room);
    const idx = eventIndex(ctx, body.idx);
    const time = now();
    const gone = await sql(
      ctx,
      "DELETE FROM marks WHERE room = ? AND idx = ? AND by = ? AND state = 'marked' AND at > ?",
      room.code, idx, player.id, time - UNDO_MS,
    ).run();
    need(ctx, gone.meta.changes, 409, "too_late", "It is too late to undo that");
    await emit(ctx, room.code, "unmark", { idx, by: player.id }, { player: player.id, at: time });
    return { ok: true };
  },

  async dispute(ctx, room, player, body) {
    live(ctx, room);
    await loadSeat(ctx, room, player);
    const idx = eventIndex(ctx, body.idx);
    const time = now();
    const mark = await sql(ctx, "SELECT * FROM marks WHERE room = ? AND idx = ?", room.code, idx).first();
    need(ctx, mark, 409, "not_marked", "That square is not marked");
    need(ctx, mark.by !== player.id, 409, "own_mark", "Undo your own mark instead");
    need(ctx, !JSON.parse(mark.also).includes(player.id), 409, "own_mark", "You said you saw that too");
    need(ctx, mark.state === "marked", 409, "settled", "That square has already been ruled on");
    need(ctx, time - mark.at <= DISPUTE_WINDOW_MS, 409, "too_late", "It is too late to dispute that");
    need(ctx, room.dispute_limit > 0, 409, "disputes_off", "Disputes are turned off for this game");
    const [ruled, used] = await Promise.all([
      sql(ctx, "SELECT 1 FROM disputes WHERE room = ? AND idx = ?", room.code, idx).first(),
      sql(ctx, "SELECT COUNT(*) AS n FROM disputes WHERE room = ? AND opened_by = ?", room.code, player.id).first(),
    ]);
    // One dispute per square, ever: the room's ruling is final.
    need(ctx, !ruled, 409, "final", "That square has already been disputed, and the ruling is final");
    need(ctx, used.n < room.dispute_limit, 409, "no_disputes_left", "You have used all your disputes");
    const claimed = await sql(
      ctx,
      "UPDATE marks SET state = 'disputed' WHERE room = ? AND idx = ? AND state = 'marked'",
      room.code, idx,
    ).run();
    need(ctx, claimed.meta.changes, 409, "settled", "Someone else just disputed that");
    const dispute = {
      id: id(),
      idx,
      marked_by: mark.by,
      opened_by: player.id,
      closes_at: time + VOTE_MS,
    };
    // The two people involved have already said what they think.
    await ctx.db.batch([
      sql(
        ctx,
        "INSERT INTO disputes (id, room, idx, marked_by, opened_by, opened_at, closes_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        dispute.id, room.code, idx, mark.by, player.id, time, dispute.closes_at,
      ),
      sql(ctx, "INSERT INTO votes (dispute, player, vote) VALUES (?, ?, 'overturned')", dispute.id, player.id),
      sql(
        ctx,
        "INSERT INTO votes (dispute, player, vote) SELECT ?, ?, 'upheld' WHERE EXISTS (SELECT 1 FROM room_players WHERE room = ? AND player = ?)",
        dispute.id, mark.by, room.code, mark.by,
      ),
    ]);
    await emit(
      ctx,
      room.code,
      "dispute",
      { dispute: dispute.id, idx, markedBy: mark.by, openedBy: player.id, closesAt: dispute.closes_at },
      { player: player.id, at: time },
    );
    await settle(ctx, room, dispute, false);
    return { ok: true, dispute: dispute.id };
  },

  async vote(ctx, room, player, body) {
    await loadSeat(ctx, room, player);
    need(ctx, ["upheld", "overturned"].includes(body.vote), 400, "invalid_request", "vote must be upheld or overturned");
    const dispute = await sql(ctx, "SELECT * FROM disputes WHERE id = ? AND room = ?", String(body.dispute ?? ""), room.code).first();
    need(ctx, dispute, 404, "not_found", "No such dispute");
    need(ctx, !dispute.result, 409, "settled", "That vote is over");
    await sql(
      ctx,
      "INSERT INTO votes (dispute, player, vote) VALUES (?, ?, ?) ON CONFLICT (dispute, player) DO UPDATE SET vote = excluded.vote",
      dispute.id, player.id, body.vote,
    ).run();
    const count = await sql(ctx, "SELECT COUNT(*) AS n FROM votes WHERE dispute = ?", dispute.id).first();
    await emit(ctx, room.code, "vote", { dispute: dispute.id, votes: count.n }, { log: false });
    await settle(ctx, room, dispute, now() >= dispute.closes_at);
    return { ok: true };
  },

  // Nothing on the server runs on a timer, so each page asks for the
  // result when its countdown ends. Only the first request settles it.
  async resolve(ctx, room, _player, body) {
    const dispute = await sql(ctx, "SELECT * FROM disputes WHERE id = ? AND room = ?", String(body.dispute ?? ""), room.code).first();
    need(ctx, dispute, 404, "not_found", "No such dispute");
    if (!dispute.result && now() >= dispute.closes_at) await settle(ctx, room, dispute, true);
    return { ok: true };
  },

  async bingo(ctx, room, player) {
    live(ctx, room);
    const seat = await loadSeat(ctx, room, player);
    need(ctx, seat.place === null, 409, "already_won", "You already have bingo");
    const time = now();
    need(ctx, time >= seat.cooldown_until, 429, "cooldown", "Wait before calling bingo again");
    const marks = (await sql(ctx, "SELECT idx, at, state FROM marks WHERE room = ?", room.code).all()).results;
    const card = JSON.parse(seat.card);
    const settled = marks.filter((m) => m.state === "upheld" || (m.state === "marked" && time - m.at >= SETTLE_MS));
    const pattern = findBingo(card, settled.map((m) => m.idx), room.mode);

    if (!pattern) {
      // A line that is complete but too fresh is not a false call: tell
      // the player when to try again.
      const standing = marks.filter((m) => m.state !== "disputed");
      const soon = findBingo(card, standing.map((m) => m.idx), room.mode);
      if (soon) {
        const fresh = standing.filter((m) => m.state === "marked" && soon.includes(card.indexOf(m.idx)));
        return { status: "wait", until: Math.max(...fresh.map((m) => m.at)) + SETTLE_MS };
      }
      await sql(
        ctx,
        "UPDATE room_players SET cooldown_until = ? WHERE room = ? AND player = ?",
        time + FALSE_CALL_MS, room.code, player.id,
      ).run();
      await emit(ctx, room.code, "false_bingo", { player: player.id }, { player: player.id, at: time });
      return { status: "false", cooldownUntil: time + FALSE_CALL_MS };
    }

    // Calls in the same second share a place.
    const second = Math.floor(time / 1000) * 1000;
    const ahead = await sql(
      ctx,
      "SELECT COUNT(*) AS n FROM room_players WHERE room = ? AND bingo_at IS NOT NULL AND bingo_at < ?",
      room.code, second,
    ).first();
    const place = ahead.n + 1;
    const won = await sql(
      ctx,
      "UPDATE room_players SET place = ?, bingo_at = ? WHERE room = ? AND player = ? AND place IS NULL",
      place, time, room.code, player.id,
    ).run();
    need(ctx, won.meta.changes, 409, "already_won", "You already have bingo");
    // Squares that won a bingo can no longer be disputed.
    const winning = pattern.map((position) => card[position]).filter((idx) => idx >= 0);
    await sql(
      ctx,
      `UPDATE marks SET state = 'upheld' WHERE room = ? AND state = 'marked' AND idx IN (${winning.map(() => "?").join(",")})`,
      room.code, ...winning,
    ).run();
    await emit(ctx, room.code, "bingo", { player: player.id, place, pattern }, { player: player.id, at: time });
    const left = await sql(ctx, "SELECT COUNT(*) AS n FROM room_players WHERE room = ? AND place IS NULL", room.code).first();
    if (room.after_bingo === "end" || left.n === 0) await endRoom(ctx, room, "bingo");
    return { status: "bingo", place };
  },

  async chat(ctx, room, player, body) {
    const seat = await loadSeat(ctx, room, player);
    const text = clean(body.text, 280);
    need(ctx, text, 400, "invalid_request", "Say something");
    const time = now();
    need(ctx, time - seat.last_chat >= 700, 429, "rate_limited", "Slow down a little");
    await sql(ctx, "UPDATE room_players SET last_chat = ? WHERE room = ? AND player = ?", time, room.code, player.id).run();
    const sent = await sql(
      ctx,
      "INSERT INTO timeline (room, at, type, player, data) VALUES (?, ?, 'chat', ?, ?)",
      room.code, time, player.id, JSON.stringify({ text }),
    ).run();
    await emit(ctx, room.code, "chat", { id: sent.meta.last_row_id, player: player.id, text }, { log: false, at: time });
    return { ok: true };
  },

  async react(ctx, room, player, body) {
    const seat = await loadSeat(ctx, room, player);
    need(ctx, REACTIONS.includes(body.emoji), 400, "invalid_request", "Unknown reaction");
    const time = now();
    need(ctx, time - seat.last_fx >= 300, 429, "rate_limited", "Slow down a little");
    await sql(ctx, "UPDATE room_players SET last_fx = ?, reacts = reacts + 1 WHERE room = ? AND player = ?", time, room.code, player.id).run();
    await emit(ctx, room.code, "react", { player: player.id, emoji: body.emoji }, { log: false, at: time });
    return { ok: true };
  },

  async poke(ctx, room, player, body) {
    const seat = await loadSeat(ctx, room, player);
    const time = now();
    need(ctx, time - seat.last_fx >= 3000, 429, "rate_limited", "Give them a moment");
    const target = await sql(ctx, "SELECT 1 FROM room_players WHERE room = ? AND player = ?", room.code, String(body.to ?? "")).first();
    need(ctx, target && body.to !== player.id, 400, "invalid_request", "Poke someone else in the room");
    await ctx.db.batch([
      sql(ctx, "UPDATE room_players SET last_fx = ?, pokes = pokes + 1 WHERE room = ? AND player = ?", time, room.code, player.id),
      sql(ctx, "UPDATE room_players SET poked = poked + 1 WHERE room = ? AND player = ?", room.code, body.to),
    ]);
    await emit(ctx, room.code, "poke", { from: player.id, to: body.to }, { log: false, at: time });
    return { ok: true };
  },
};

export async function POST(ctx) {
  const action = actions[ctx.params.action];
  if (!action || !Object.hasOwn(actions, ctx.params.action))
    ctx.error(404, "not_found", "No such action");
  const player = await requirePlayer(ctx);
  const room = await loadRoom(ctx);
  return action(ctx, room, player, await readBody(ctx));
}
