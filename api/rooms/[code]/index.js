// GET: the whole room, for drawing it or resyncing after a gap.

import { currentPlayer } from "../../_lib/player.js";
import { loadRoom, snapshot } from "../../_lib/room.js";

export async function GET(ctx) {
  const room = await loadRoom(ctx);
  return snapshot(ctx, room, await currentPlayer(ctx));
}
