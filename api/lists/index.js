// GET: event lists I can use.  POST: make one.

import { EVENTS_PER_GAME } from "../../site/js/rules.js";
import { clean, id, now, readBody, sql } from "../_lib/core.js";
import { MY_GROUP_NAMES, VISIBLE } from "../_lib/lists.js";
import { currentPlayer, requirePlayer } from "../_lib/player.js";

export const CATEGORIES = ["play", "announcer", "ad", "other"];
export const MAX_EVENTS = 200;
const MAX_GROUPS = 50;

/** Checks a list sent by a page and returns it ready to store. */
export async function readList(ctx, body, player) {
  const name = clean(body.name, 60);
  if (!name) ctx.error(400, "invalid_request", "Give the list a name");
  const visibility = body.visibility ?? "private";
  if (!["public", "private"].includes(visibility))
    ctx.error(400, "invalid_request", "visibility must be public or private");
  // The groups it is shared with: only ones its owner is in.
  const groupIds = [...new Set((Array.isArray(body.groupIds) ? body.groupIds : []).map(String))];
  if (groupIds.length > MAX_GROUPS)
    ctx.error(400, "invalid_request", `A list can be shared with at most ${MAX_GROUPS} groups`);
  if (groupIds.length) {
    const mine = await sql(ctx, "SELECT group_id FROM group_members WHERE player_id = ?", player.id).all();
    const member = new Set(mine.results.map((m) => m.group_id));
    if (!groupIds.every((groupId) => member.has(groupId)))
      ctx.error(403, "forbidden", "You can only share a list with groups you are in");
  }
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
  return { name, sport: clean(body.sport, 30), visibility, groupIds, events };
}

export const groupRows = (ctx, listId, groupIds) =>
  groupIds.map((groupId) =>
    sql(ctx, "INSERT INTO list_groups (list_id, group_id) VALUES (?, ?)", listId, groupId),
  );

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
    `SELECT l.id, l.name, l.sport, l.visibility,
            l.owner = ?1 AS mine, p.name AS ownerName, ${MY_GROUP_NAMES} AS groupNames,
            (SELECT COUNT(*) FROM list_events e WHERE e.list_id = l.id) AS count
     FROM lists l
     LEFT JOIN players p ON p.id = l.owner
     WHERE ${VISIBLE}
     ORDER BY l.visibility = 'builtin' DESC, mine DESC, l.name LIMIT 300`,
    player?.id ?? "",
  ).all();
  return {
    lists: lists.results.map((l) => ({ ...l, mine: Boolean(l.mine), groupNames: JSON.parse(l.groupNames) })),
  };
}

export async function POST(ctx) {
  const player = await requirePlayer(ctx);
  const list = await readList(ctx, await readBody(ctx), player);
  const listId = id();
  const time = now();
  await ctx.db.batch([
    sql(
      ctx,
      "INSERT INTO lists (id, name, sport, owner, visibility, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)",
      listId, list.name, list.sport, player.id, list.visibility, time, time,
    ),
    ...eventRows(ctx, listId, list.events),
    ...groupRows(ctx, listId, list.groupIds),
  ]);
  return { id: listId };
}
