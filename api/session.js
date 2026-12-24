// GET: who am I.  POST { name }: become a guest, or change my display name.

import { clean, readBody, sql } from "./_lib/core.js";
import {
  NAME_MAX,
  createGuest,
  currentPlayer,
  publicPlayer,
} from "./_lib/player.js";

export async function GET(ctx) {
  return { player: publicPlayer(await currentPlayer(ctx)) };
}

export async function POST(ctx) {
  const name = clean((await readBody(ctx)).name, NAME_MAX);
  if (!name) ctx.error(400, "invalid_request", "Enter a name");
  const player = await currentPlayer(ctx);
  if (player) {
    await sql(ctx, "UPDATE players SET name = ? WHERE id = ?", name, player.id).run();
    return { player: publicPlayer({ ...player, name }) };
  }
  const guest = await createGuest(ctx, name);
  return ctx.json(
    { player: publicPlayer(guest.player) },
    { headers: { "set-cookie": guest.cookie } },
  );
}
