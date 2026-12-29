// GET ?group=<id>: who has won the most finished games, overall or in a
// group (members only).

import { sql } from "./_lib/core.js";
import { isMember } from "./_lib/lists.js";
import { currentPlayer } from "./_lib/player.js";
import { endIdleRooms } from "./_lib/room.js";

export async function GET(ctx) {
  const groupId = ctx.url.searchParams.get("group");
  if (groupId) {
    const player = await currentPlayer(ctx);
    if (!player || !(await isMember(ctx, groupId, player)))
      ctx.error(404, "not_found", "No such group");
  }
  await endIdleRooms(ctx);
  const rows = await sql(
    ctx,
    `SELECT rp.player AS id, p.name, p.picture,
            COUNT(*) AS games,
            COALESCE(SUM(rp.place = 1), 0) AS wins,
            SUM(rp.place IS NOT NULL) AS bingos
     FROM room_players rp
     JOIN rooms r ON r.code = rp.room
     JOIN players p ON p.id = rp.player
     WHERE r.status = 'ended' AND r.started IS NOT NULL
       AND (?1 IS NULL OR r.group_id = ?1)
     GROUP BY rp.player
     ORDER BY wins DESC, bingos DESC, games DESC LIMIT 50`,
    groupId,
  ).all();
  return { leaderboard: rows.results };
}
