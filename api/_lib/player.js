// Who is playing. A player is either a signed-in LGTM user or a guest,
// who is known only by a signed cookie.

import { clean, id, now, sql } from "./core.js";

const COOKIE = "spingo_guest";
const YEAR = 60 * 60 * 24 * 365;
export const NAME_MAX = 24;

const encoder = new TextEncoder();

function base64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function sign(ctx, text) {
  const secret = ctx.env.SESSION_SECRET;
  if (!secret) ctx.error(500, "not_configured", "SESSION_SECRET is not set");
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return base64url(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function guestId(ctx) {
  const header = ctx.request.headers.get("cookie") ?? "";
  const match = header.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!match) return null;
  const [guest, signature] = match[1].split(".");
  if (!guest || !signature) return null;
  return sameText(signature, await sign(ctx, guest)) ? guest : null;
}

const find = (ctx, playerId) =>
  sql(ctx, "SELECT * FROM players WHERE id = ?", playerId).first();

/** The player making this request, or null for a visitor with no identity. */
export async function currentPlayer(ctx) {
  if (ctx.user) {
    const playerId = `u_${ctx.user.id}`;
    const existing = await find(ctx, playerId);
    if (existing) return existing;
    const name =
      clean(ctx.user.name || ctx.user.username, NAME_MAX) || "Player";
    await sql(
      ctx,
      "INSERT INTO players (id, kind, user_id, name, picture, created) VALUES (?, 'user', ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING",
      playerId,
      ctx.user.id,
      name,
      ctx.user.picture ?? null,
      now(),
    ).run();
    return find(ctx, playerId);
  }
  const guest = await guestId(ctx);
  return guest ? find(ctx, guest) : null;
}

export async function requirePlayer(ctx) {
  const player = await currentPlayer(ctx);
  if (!player)
    ctx.error(401, "player_required", "Pick a name or sign in to play");
  return player;
}

/** Makes a guest and returns it with the Set-Cookie value that keeps it. */
export async function createGuest(ctx, name) {
  const playerId = `g_${id()}`;
  await sql(
    ctx,
    "INSERT INTO players (id, kind, name, created) VALUES (?, 'guest', ?, ?)",
    playerId,
    name,
    now(),
  ).run();
  const secure = ctx.url.protocol === "https:" ? "; Secure" : "";
  const cookie = `${COOKIE}=${playerId}.${await sign(ctx, playerId)}; Path=/; Max-Age=${YEAR}; HttpOnly; SameSite=Lax${secure}`;
  return { player: await find(ctx, playerId), cookie };
}

export const publicPlayer = (player) =>
  player && {
    id: player.id,
    kind: player.kind,
    name: player.name,
    picture: player.picture,
  };
