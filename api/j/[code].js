// GET /api/j/:code is a room's invite link. Pages under site/ are static,
// so they cannot carry a room's own link preview. This route can: it
// answers with the preview tags for that room and sends people on to it.

import { MODES } from "../../site/js/rules.js";
import { sql } from "../_lib/core.js";
import { imagePath, loadRoom } from "../_lib/room.js";

const escape = (text) =>
  String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function describe(ctx, room) {
  const [seats, marks, winner] = await Promise.all([
    sql(ctx, "SELECT COUNT(*) AS n FROM room_players WHERE room = ?", room.code).first(),
    sql(ctx, "SELECT COUNT(*) AS n FROM marks WHERE room = ?", room.code).first(),
    sql(
      ctx,
      "SELECT p.name FROM room_players rp JOIN players p ON p.id = rp.player WHERE rp.room = ? AND rp.place = 1 ORDER BY rp.bingo_at LIMIT 1",
      room.code,
    ).first(),
  ]);
  const players = `${seats.n} ${seats.n === 1 ? "player" : "players"}`;
  const mode = MODES[room.mode]?.name ?? "Bingo";
  if (room.status === "lobby")
    return `Join the lobby with code ${room.code}. ${players} in so far, playing ${mode.toLowerCase()}.`;
  if (room.status === "live")
    return `Game on: ${players}, ${marks.n} of 24 squares marked${winner ? `, ${winner.name} already has bingo` : ""}. Join with code ${room.code}.`;
  return winner
    ? `Final: ${winner.name} won. ${players}, ${marks.n} of 24 squares marked.`
    : `Final: nobody got bingo. ${players}, ${marks.n} of 24 squares marked.`;
}

function page({ status, title, description, url, image, target }) {
  const e = escape;
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${e(title)}</title>
    <meta name="description" content="${e(description)}" />
    <meta name="robots" content="noindex" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Spingo" />
    <meta property="og:title" content="${e(title)}" />
    <meta property="og:description" content="${e(description)}" />
    <meta property="og:url" content="${e(url)}" />
    <meta property="og:image" content="${e(image.url)}" />
    <meta property="og:image:type" content="${e(image.type)}" />
    <meta property="og:image:width" content="${image.width}" />
    <meta property="og:image:height" content="${image.height}" />
    <meta property="og:image:alt" content="${e(image.alt)}" />
    <meta name="twitter:card" content="${image.width > image.height ? "summary_large_image" : "summary"}" />
    <meta name="twitter:title" content="${e(title)}" />
    <meta name="twitter:description" content="${e(description)}" />
    <meta name="twitter:image" content="${e(image.url)}" />
    <meta http-equiv="refresh" content="0; url=${e(target)}" />
    <link rel="icon" href="/favicon.svg" />
    <link rel="stylesheet" href="/style.css" />
  </head>
  <body>
    <div class="wrap narrow">
      <main class="panel stack">
        <h1>${e(title)}</h1>
        <p class="muted">${e(description)}</p>
        <div><a class="btn" href="${e(target)}">Open</a></div>
      </main>
    </div>
    <script>location.replace(${JSON.stringify(target).replace(/</g, "\\u003c")});</script>
  </body>
</html>
`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function GET(ctx) {
  const origin = ctx.url.origin;
  const fallback = {
    url: `${origin}/og.png`,
    type: "image/png",
    width: 1200,
    height: 630,
    alt: "Spingo: a bingo card of things that happen during a match",
  };
  let room;
  try {
    room = await loadRoom(ctx);
  } catch {
    return page({
      status: 404,
      title: "No room with that code · Spingo",
      description: "Check the four characters and try again.",
      url: `${origin}/`,
      image: fallback,
      target: "/",
    });
  }
  const name = room.title || `Room ${room.code}`;
  const picture = imagePath(room);
  return page({
    status: 200,
    title: `${name} · Spingo${room.status === "live" ? " (live)" : ""}`,
    description: await describe(ctx, room),
    url: `${origin}/api/j/${room.code}`,
    // The host's picture is a square the page made before uploading.
    image: picture
      ? { url: origin + picture, type: room.image_type, width: 800, height: 800, alt: `The picture for ${name}` }
      : fallback,
    target: `/room?c=${room.code}`,
  });
}
