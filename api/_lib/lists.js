// Which event lists a player may see and use.

import { sql } from "./core.js";

/** Lists visible to `player`: built-in, public, their own, their groups'. */
export const VISIBLE = `(
  l.visibility IN ('builtin', 'public')
  OR l.owner = ?1
  OR (l.visibility = 'group' AND l.group_id IN
      (SELECT group_id FROM group_members WHERE player_id = ?1))
)`;

export async function visibleList(ctx, listId, player) {
  return sql(
    ctx,
    `SELECT l.*, (SELECT COUNT(*) FROM list_events e WHERE e.list_id = l.id) AS count
     FROM lists l WHERE l.id = ?2 AND ${VISIBLE}`,
    player?.id ?? "",
    listId,
  ).first();
}

export async function isMember(ctx, groupId, player) {
  return Boolean(
    await sql(
      ctx,
      "SELECT 1 FROM group_members WHERE group_id = ? AND player_id = ?",
      groupId,
      player.id,
    ).first(),
  );
}
