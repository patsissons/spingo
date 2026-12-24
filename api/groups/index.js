// GET: my groups.  POST { name }: make one.  POST { invite }: join one.

import { roomCode } from "../../site/js/rules.js";
import { clean, id, now, readBody, secureRandom, sql } from "../_lib/core.js";
import { requirePlayer } from "../_lib/player.js";

export async function GET(ctx) {
  const player = await requirePlayer(ctx);
  const groups = await sql(
    ctx,
    `SELECT g.id, g.name, g.invite, g.owner = ?1 AS mine,
            (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS members
     FROM group_members gm JOIN groups g ON g.id = gm.group_id
     WHERE gm.player_id = ?1 ORDER BY g.name`,
    player.id,
  ).all();
  return { groups: groups.results.map((g) => ({ ...g, mine: Boolean(g.mine) })) };
}

export async function POST(ctx) {
  const player = await requirePlayer(ctx);
  const body = await readBody(ctx);
  const time = now();

  if (body.invite !== undefined) {
    const invite = clean(body.invite, 12).toUpperCase();
    const group = await sql(ctx, "SELECT id, name FROM groups WHERE invite = ?", invite).first();
    if (!group) ctx.error(404, "not_found", "No group has that invite code");
    await sql(
      ctx,
      "INSERT INTO group_members (group_id, player_id, joined) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
      group.id, player.id, time,
    ).run();
    return { id: group.id, name: group.name };
  }

  const name = clean(body.name, 40);
  if (!name) ctx.error(400, "invalid_request", "Give the group a name");
  const groupId = id();
  // Invite codes are longer than room codes: they do not expire.
  const invite = roomCode(secureRandom) + roomCode(secureRandom);
  await ctx.db.batch([
    sql(ctx, "INSERT INTO groups (id, name, invite, owner, created) VALUES (?, ?, ?, ?, ?)", groupId, name, invite, player.id, time),
    sql(ctx, "INSERT INTO group_members (group_id, player_id, joined) VALUES (?, ?, ?)", groupId, player.id, time),
  ]);
  return { id: groupId, name, invite };
}
