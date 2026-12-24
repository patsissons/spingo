// GET: everything that happened in the room, for the results screen.

import { sql } from "../../_lib/core.js";
import { loadRoom } from "../../_lib/room.js";

export async function GET(ctx) {
  const room = await loadRoom(ctx);
  const rows = await sql(
    ctx,
    "SELECT id, at, type, player, data FROM timeline WHERE room = ? ORDER BY id LIMIT 5000",
    room.code,
  ).all();
  return {
    timeline: rows.results.map((r) => ({
      id: r.id,
      at: r.at,
      type: r.type,
      player: r.player,
      ...JSON.parse(r.data),
    })),
  };
}
