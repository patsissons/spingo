// Which event lists a player may see and use.

import { sql } from "./core.js";

/** True when list `l` is shared with a group that player ?1 is in. */
export const IN_MY_GROUPS = `EXISTS (
  SELECT 1 FROM list_groups lg JOIN group_members gm ON gm.group_id = lg.group_id
  WHERE lg.list_id = l.id AND gm.player_id = ?1)`;

/** Lists visible to `player`: built-in, public, their own, their groups'. */
export const VISIBLE = `(
  l.visibility IN ('builtin', 'public')
  OR l.owner = ?1
  OR ${IN_MY_GROUPS}
)`;

/** The names of the groups list `l` is shared with that player ?1 is in, as JSON. */
export const MY_GROUP_NAMES = `(
  SELECT json_group_array(name) FROM (
    SELECT g.name FROM list_groups lg
    JOIN groups g ON g.id = lg.group_id
    JOIN group_members gm ON gm.group_id = lg.group_id AND gm.player_id = ?1
    WHERE lg.list_id = l.id ORDER BY g.name))`;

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
