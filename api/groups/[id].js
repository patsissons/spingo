// GET: a group's members, for its members.  DELETE: leave it.

import { sql } from "../_lib/core.js";
import { isMember } from "../_lib/lists.js";
import { requirePlayer } from "../_lib/player.js";

export async function GET(ctx) {
  const player = await requirePlayer(ctx);
  const group = await sql(ctx, "SELECT * FROM groups WHERE id = ?", ctx.params.id).first();
  if (!group || !(await isMember(ctx, group.id, player)))
    ctx.error(404, "not_found", "No such group");
  const members = await sql(
    ctx,
    `SELECT p.id, p.name, p.picture FROM group_members m JOIN players p ON p.id = m.player_id
     WHERE m.group_id = ? ORDER BY m.joined`,
    group.id,
  ).all();
  return {
    id: group.id,
    name: group.name,
    invite: group.invite,
    owner: group.owner,
    members: members.results,
  };
}

export async function DELETE(ctx) {
  const player = await requirePlayer(ctx);
  // Leaving also stops sharing your lists with the group.
  await ctx.db.batch([
    sql(ctx, "DELETE FROM group_members WHERE group_id = ? AND player_id = ?", ctx.params.id, player.id),
    sql(
      ctx,
      "DELETE FROM list_groups WHERE group_id = ? AND list_id IN (SELECT id FROM lists WHERE owner = ?)",
      ctx.params.id, player.id,
    ),
  ]);
}
