// The host's picture for a game. GET is public, because link previews and
// the centre square both load it. PUT (the image bytes) and DELETE are
// for the host only.

import { now, sql } from "../../_lib/core.js";
import { requirePlayer } from "../../_lib/player.js";
import { emit, loadRoom } from "../../_lib/room.js";

export const MAX_IMAGE_BYTES = 600_000;
const key = (room) => `rooms/${room.code}`;

/** The image type the bytes really are, whatever the request claims. */
function sniff(bytes) {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const text = String.fromCharCode(...b);
  if (text.startsWith("RIFF") && text.endsWith("WEBP")) return "image/webp";
  return null;
}

async function hosted(ctx) {
  const player = await requirePlayer(ctx);
  const room = await loadRoom(ctx);
  if (room.host !== player.id) ctx.error(403, "host_only", "Only the host can do that");
  if (room.status === "ended") ctx.error(409, "ended", "That game is over");
  if (!ctx.files) ctx.error(503, "not_configured", "This site has no file storage");
  return room;
}

export async function GET(ctx) {
  const room = await loadRoom(ctx);
  const object = room.image_at && ctx.files ? await ctx.files.get(key(room)) : null;
  if (!object) ctx.error(404, "not_found", "This game has no picture");
  return new Response(object.body, {
    headers: {
      "content-type": room.image_type,
      "cache-control": ctx.url.searchParams.has("v")
        ? "public, max-age=31536000, immutable"
        : "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}

export async function PUT(ctx) {
  const room = await hosted(ctx);
  const bytes = await ctx.request.arrayBuffer();
  if (bytes.byteLength > MAX_IMAGE_BYTES) ctx.error(413, "too_large", "That picture is too large");
  const type = sniff(bytes);
  if (!type) ctx.error(400, "invalid_request", "Use a JPEG, PNG or WebP picture");
  const time = now();
  await ctx.files.put(key(room), bytes, { httpMetadata: { contentType: type } });
  await sql(ctx, "UPDATE rooms SET image_type = ?, image_at = ? WHERE code = ?", type, time, room.code).run();
  await emit(ctx, room.code, "settings", {}, { log: false });
  return { image: `/api/rooms/${room.code}/image?v=${time}` };
}

export async function DELETE(ctx) {
  const room = await hosted(ctx);
  await ctx.files.delete(key(room));
  await sql(ctx, "UPDATE rooms SET image_type = NULL, image_at = NULL WHERE code = ?", room.code).run();
  await emit(ctx, room.code, "settings", {}, { log: false });
}
