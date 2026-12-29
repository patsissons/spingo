// GET one list with its events.  PUT replaces it.  DELETE removes it.
// Only the owner may change a list; built-in lists have no owner.

import { now, readBody, sql } from "../_lib/core.js";
import { visibleList } from "../_lib/lists.js";
import { currentPlayer, requirePlayer } from "../_lib/player.js";
import { eventRows, groupRows, readList } from "./index.js";

async function owned(ctx) {
  const player = await requirePlayer(ctx);
  const list = await sql(ctx, "SELECT * FROM lists WHERE id = ?", ctx.params.id).first();
  if (!list) ctx.error(404, "not_found", "No such list");
  if (list.owner !== player.id) ctx.error(403, "forbidden", "Only the list's owner can change it");
  return { player, list };
}

export async function GET(ctx) {
  const player = await currentPlayer(ctx);
  const list = await visibleList(ctx, ctx.params.id, player);
  if (!list) ctx.error(404, "not_found", "No such list");
  const [events, groups] = await Promise.all([
    sql(ctx, "SELECT text, category FROM list_events WHERE list_id = ? ORDER BY position", list.id).all(),
    // Only the groups the asker is in: other groups are not theirs to see.
    sql(
      ctx,
      `SELECT g.id, g.name FROM list_groups lg
       JOIN groups g ON g.id = lg.group_id
       JOIN group_members gm ON gm.group_id = lg.group_id AND gm.player_id = ?
       WHERE lg.list_id = ? ORDER BY g.name`,
      player?.id ?? "", list.id,
    ).all(),
  ]);
  return {
    id: list.id,
    name: list.name,
    sport: list.sport,
    visibility: list.visibility,
    groupIds: groups.results.map((g) => g.id),
    groupNames: groups.results.map((g) => g.name),
    mine: list.owner !== null && list.owner === player?.id,
    events: events.results,
  };
}

export async function PUT(ctx) {
  const { player, list } = await owned(ctx);
  const next = await readList(ctx, await readBody(ctx), player);
  await ctx.db.batch([
    sql(
      ctx,
      "UPDATE lists SET name = ?, sport = ?, visibility = ?, updated = ? WHERE id = ?",
      next.name, next.sport, next.visibility, now(), list.id,
    ),
    sql(ctx, "DELETE FROM list_events WHERE list_id = ?", list.id),
    ...eventRows(ctx, list.id, next.events),
    sql(ctx, "DELETE FROM list_groups WHERE list_id = ?", list.id),
    ...groupRows(ctx, list.id, next.groupIds),
  ]);
  return { id: list.id };
}

export async function DELETE(ctx) {
  const { list } = await owned(ctx);
  await ctx.db.batch([
    sql(ctx, "DELETE FROM list_events WHERE list_id = ?", list.id),
    sql(ctx, "DELETE FROM list_groups WHERE list_id = ?", list.id),
    sql(ctx, "DELETE FROM lists WHERE id = ?", list.id),
  ]);
}
