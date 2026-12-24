// GET: event lists I can use.  POST: make one.

import { EVENTS_PER_GAME } from "../../site/js/rules.js";
import { clean, id, now, readBody, sql } from "../_lib/core.js";
import { VISIBLE, isMember } from "../_lib/lists.js";
import { currentPlayer, requirePlayer } from "../_lib/player.js";

export const CATEGORIES = ["play", "announcer", "ad", "other"];
export const MAX_EVENTS = 200;

/** Checks a list sent by a page and returns it ready to store. */
export async function readList(ctx, body, player) {
  const name = clean(body.name, 60);
  if (!name) ctx.error(400, "invalid_request", "Give the list a name");
  const visibility = body.visibility ?? "private";
  if (!["public", "private", "group"].includes(visibility))
    ctx.error(400, "invalid_request", "visibility must be public, private or group");
  const groupId = visibility === "group" ? String(body.groupId ?? "") : null;
  if (groupId !== null && !(await isMember(ctx, groupId, player)))
    ctx.error(403, "forbidden", "You are not in that group");
  const seen = new Set();
  const events = [];
  for (const raw of Array.isArray(body.events) ? body.events : []) {
    const text = clean(raw?.text, 80);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    events.push({
      text,
      category: CATEGORIES.includes(raw?.category) ? raw.category : "play",
    });
  }
  if (events.length < EVENTS_PER_GAME)
    ctx.error(400, "list_too_short", `A list needs at least ${EVENTS_PER_GAME} different events (this one has ${events.length})`);
  if (events.length > MAX_EVENTS)
    ctx.error(400, "invalid_request", `A list can hold at most ${MAX_EVENTS} events`);
  return { name, sport: clean(body.sport, 30), visibility, groupId, events };
}

export const eventRows = (ctx, listId, events) =>
  events.map((e, position) =>
    sql(
      ctx,
      "INSERT INTO list_events (list_id, position, text, category) VALUES (?, ?, ?, ?)",
      listId, position, e.text, e.category,
    ),
  );

export async function GET(ctx) {
  const player = await currentPlayer(ctx);
  const lists = await sql(
    ctx,
    `SELECT l.id, l.name, l.sport, l.visibility, l.group_id AS groupId,
            l.owner = ?1 AS mine, g.name AS groupName, p.name AS ownerName,
            (SELECT COUNT(*) FROM list_events e WHERE e.list_id = l.id) AS count
     FROM lists l
     LEFT JOIN groups g ON g.id = l.group_id
     LEFT JOIN players p ON p.id = l.owner
     WHERE ${VISIBLE}
     ORDER BY l.visibility = 'builtin' DESC, mine DESC, l.name LIMIT 300`,
    player?.id ?? "",
  ).all();
  return { lists: lists.results.map((l) => ({ ...l, mine: Boolean(l.mine) })) };
}

export async function POST(ctx) {
  const player = await requirePlayer(ctx);
  const list = await readList(ctx, await readBody(ctx), player);
  const listId = id();
  const time = now();
  await ctx.db.batch([
    sql(
      ctx,
      "INSERT INTO lists (id, name, sport, owner, group_id, visibility, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      listId, list.name, list.sport, player.id, list.groupId, list.visibility, time, time,
    ),
    ...eventRows(ctx, listId, list.events),
  ]);
  return { id: listId };
}
