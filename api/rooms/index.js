// POST: make a room. The maker is its host and first player.
// GET: rooms I am in, newest first.

import { MODES, isMode, roomCode } from "../../site/js/rules.js";
import { clean, now, readBody, secureRandom, sql } from "../_lib/core.js";
import { isMember, visibleList } from "../_lib/lists.js";
import { requirePlayer } from "../_lib/player.js";
import { endIdleRooms } from "../_lib/room.js";

export const MAX_DISPUTES = 20;

/** Checks the settings a host may choose; used at creation and in the lobby. */
export async function readSettings(ctx, body, player, current = {}) {
  const out = {
    title: "title" in body ? clean(body.title, 60) : (current.title ?? ""),
    home: "home" in body ? clean(body.home, 30) : (current.home ?? ""),
    away: "away" in body ? clean(body.away, 30) : (current.away ?? ""),
    logo: "logo" in body ? clean(body.logo, 8) : (current.logo ?? ""),
    mode: "mode" in body ? body.mode : (current.mode ?? "line"),
    after_bingo:
      "afterBingo" in body ? body.afterBingo : (current.after_bingo ?? "continue"),
    dispute_limit:
      "disputeLimit" in body ? Number(body.disputeLimit) : (current.dispute_limit ?? 3),
    list_id: "listId" in body ? body.listId : (current.list_id ?? "builtin-hockey"),
    group_id: "groupId" in body ? body.groupId || null : (current.group_id ?? null),
  };
  if (!isMode(out.mode))
    ctx.error(400, "invalid_request", `Mode must be one of ${Object.keys(MODES).join(", ")}`);
  if (!Number.isInteger(out.dispute_limit) || out.dispute_limit < 0 || out.dispute_limit > MAX_DISPUTES)
    ctx.error(400, "invalid_request", `disputeLimit must be a whole number from 0 to ${MAX_DISPUTES}`);
  if (!["end", "continue"].includes(out.after_bingo))
    ctx.error(400, "invalid_request", "afterBingo must be end or continue");
  const list = await visibleList(ctx, String(out.list_id), player);
  if (!list) ctx.error(400, "invalid_request", "You cannot use that event list");
  out.list_id = list.id;
  if (out.group_id && !(await isMember(ctx, out.group_id, player)))
    ctx.error(403, "forbidden", "You are not in that group");
  return out;
}

export async function POST(ctx) {
  const player = await requirePlayer(ctx);
  const s = await readSettings(ctx, await readBody(ctx), player);
  const time = now();
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = roomCode(secureRandom);
    const made = await sql(
      ctx,
      `INSERT INTO rooms (code, host, status, title, home, away, logo, list_id, mode, after_bingo, dispute_limit, group_id, created)
       VALUES (?, ?, 'lobby', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (code) DO NOTHING`,
      code, player.id, s.title, s.home, s.away, s.logo, s.list_id, s.mode, s.after_bingo, s.dispute_limit, s.group_id, time,
    ).run();
    if (!made.meta.changes) continue;
    await sql(
      ctx,
      "INSERT INTO room_players (room, player, ready, joined, seen) VALUES (?, ?, 1, ?, ?)",
      code, player.id, time, time,
    ).run();
    return { code };
  }
  ctx.error(503, "busy", "Could not find a free room code, try again");
}

export async function GET(ctx) {
  const player = await requirePlayer(ctx);
  await endIdleRooms(ctx);
  const rooms = await sql(
    ctx,
    `SELECT r.code, r.status, r.title, r.home, r.away, r.mode, r.created, r.started, r.ended,
            rp.place, (SELECT COUNT(*) FROM room_players x WHERE x.room = r.code) AS players
     FROM room_players rp JOIN rooms r ON r.code = rp.room
     WHERE rp.player = ? ORDER BY r.created DESC LIMIT 50`,
    player.id,
  ).all();
  return { rooms: rooms.results };
}
