// Loading rooms, telling everyone in a room what happened, and the full
// picture of a room that a page draws from.

import { normaliseCode } from "../../site/js/rules.js";
import { now, sql } from "./core.js";

/** A player counts as online for this long after their last ping. */
export const ONLINE_MS = 45_000;
export const UNDO_MS = 10_000;
export const DISPUTE_WINDOW_MS = 120_000;
export const VOTE_MS = 30_000;
/** A fresh mark cannot win a bingo until others have had time to dispute. */
export const SETTLE_MS = 20_000;
export const FALSE_CALL_MS = 30_000;
export const MAX_PLAYERS = 40;
/** A live game nobody has dabbed in for this long is over. */
export const IDLE_MS = 24 * 60 * 60 * 1000;

/** Where a room's picture is served, or null. The version busts caches. */
export const imagePath = (room) =>
  room.image_at ? `/api/rooms/${room.code}/image?v=${room.image_at}` : null;

export async function loadRoom(ctx, rawCode = ctx.params.code) {
  const code = normaliseCode(rawCode);
  const room = code
    ? await sql(ctx, "SELECT * FROM rooms WHERE code = ?", code).first()
    : null;
  if (!room) ctx.error(404, "not_found", "No room with that code");
  // A game that started less than a day ago cannot have gone idle yet.
  if (room.status === "live" && room.started < now() - IDLE_MS && (await endIdleRooms(ctx, code)))
    return sql(ctx, "SELECT * FROM rooms WHERE code = ?", code).first();
  return room;
}

// When a live room last saw a dab: a mark or an "I saw it too", else its start.
const LAST_DAB = `COALESCE(
  (SELECT MAX(t.at) FROM timeline t WHERE t.room = rooms.code AND t.type IN ('mark', 'also')),
  rooms.started)`;

/**
 * Ends live games with no dab for IDLE_MS: this room, or every room.
 * Nothing on the server runs on a timer, so this runs when a room is
 * loaded and before rooms or scores are listed. A game ends at its last
 * dab, not at the moment someone happened to look. Returns how many ended.
 */
export async function endIdleRooms(ctx, code = null) {
  const done = await sql(
    ctx,
    `UPDATE rooms SET status = 'ended', ended = ${LAST_DAB}
     WHERE status = 'live' AND (?1 IS NULL OR code = ?1) AND ${LAST_DAB} < ?2
     RETURNING code, ended`,
    code,
    now() - IDLE_MS,
  ).all();
  for (const room of done.results)
    await emit(ctx, room.code, "end", { reason: "idle" }, { at: room.ended });
  return done.results.length;
}

export async function loadSeat(ctx, room, player) {
  const seat = await sql(
    ctx,
    "SELECT * FROM room_players WHERE room = ? AND player = ?",
    room.code,
    player.id,
  ).first();
  if (!seat) ctx.error(403, "not_in_room", "Join the room first");
  return seat;
}

/**
 * Records an event (unless `log` is false) and sends it to everyone
 * subscribed to the room. A failed send never fails the action: clients
 * resync from the snapshot.
 */
export async function emit(ctx, code, type, data = {}, options = {}) {
  const at = options.at ?? now();
  const payload = { ...data, at };
  if (options.log !== false) {
    await sql(
      ctx,
      "INSERT INTO timeline (room, at, type, player, data) VALUES (?, ?, ?, ?, ?)",
      code,
      at,
      type,
      options.player ?? null,
      JSON.stringify(data),
    ).run();
  }
  try {
    await ctx.realtime.publish(`room/${code}`, type, payload);
  } catch (err) {
    console.error("spingo: publish failed", type, err);
  }
  return payload;
}

/** Everything a page needs to draw a room for `me` (who may be null). */
export async function snapshot(ctx, room, me) {
  const code = room.code;
  const [players, events, marks, disputes, chat, list, rulings] = await Promise.all([
    sql(
      ctx,
      `SELECT rp.player AS id, p.name, p.picture, p.kind, rp.ready, rp.card,
              rp.place, rp.bingo_at, rp.cooldown_until, rp.seen, rp.joined,
              rp.reacts, rp.pokes, rp.poked,
              (SELECT COUNT(*) FROM disputes d WHERE d.room = rp.room AND d.opened_by = rp.player) AS disputes_used
       FROM room_players rp JOIN players p ON p.id = rp.player
       WHERE rp.room = ? ORDER BY rp.joined`,
      code,
    ).all(),
    sql(ctx, "SELECT idx, text, category FROM room_events WHERE room = ? ORDER BY idx", code).all(),
    sql(ctx, "SELECT idx, by, at, state, also FROM marks WHERE room = ?", code).all(),
    sql(
      ctx,
      `SELECT d.id, d.idx, d.marked_by, d.opened_by, d.opened_at, d.closes_at,
              (SELECT COUNT(*) FROM votes v WHERE v.dispute = d.id) AS votes,
              (SELECT vote FROM votes v WHERE v.dispute = d.id AND v.player = ?) AS mine
       FROM disputes d WHERE d.room = ? AND d.result IS NULL ORDER BY d.opened_at`,
      me?.id ?? "",
      code,
    ).all(),
    sql(
      ctx,
      "SELECT id, at, player, data FROM timeline WHERE room = ? AND type = 'chat' ORDER BY id DESC LIMIT 200",
      code,
    ).all(),
    room.list_id
      ? sql(
          ctx,
          "SELECT l.id, l.name, l.sport, (SELECT COUNT(*) FROM list_events e WHERE e.list_id = l.id) AS count FROM lists l WHERE l.id = ?",
          room.list_id,
        ).first()
      : null,
    sql(ctx, "SELECT idx, result, marked_by FROM disputes WHERE room = ? AND result IS NOT NULL", code).all(),
  ]);
  const time = now();
  return {
    now: time,
    me: me?.id ?? null,
    room: {
      code,
      host: room.host,
      status: room.status,
      title: room.title,
      home: room.home,
      away: room.away,
      logo: room.logo,
      image: imagePath(room),
      mode: room.mode,
      afterBingo: room.after_bingo,
      disputeLimit: room.dispute_limit,
      groupId: room.group_id,
      list,
      created: room.created,
      started: room.started,
      ended: room.ended,
    },
    players: players.results.map((p) => ({
      id: p.id,
      name: p.name,
      picture: p.picture,
      kind: p.kind,
      ready: Boolean(p.ready),
      card: p.card ? JSON.parse(p.card) : null,
      place: p.place,
      bingoAt: p.bingo_at,
      cooldownUntil: p.id === me?.id ? p.cooldown_until : 0,
      online: time - p.seen < ONLINE_MS,
      fx: { reacts: p.reacts, pokes: p.pokes, poked: p.poked },
      disputesUsed: p.disputes_used,
    })),
    events: events.results,
    marks: marks.results.map((m) => ({ ...m, also: JSON.parse(m.also) })),
    disputes: disputes.results.map((d) => ({
      id: d.id,
      idx: d.idx,
      markedBy: d.marked_by,
      openedBy: d.opened_by,
      openedAt: d.opened_at,
      closesAt: d.closes_at,
      votes: d.votes,
      mine: d.mine,
    })),
    // Squares a dispute has settled. A ruling is final: no second dispute.
    rulings: rulings.results.map((r) => ({ idx: r.idx, result: r.result, markedBy: r.marked_by })),
    chat: chat.results
      .reverse()
      .map((c) => ({ id: c.id, at: c.at, player: c.player, text: JSON.parse(c.data).text })),
    rules: {
      undoMs: UNDO_MS,
      disputeWindowMs: DISPUTE_WINDOW_MS,
      voteMs: VOTE_MS,
      settleMs: SETTLE_MS,
    },
  };
}
