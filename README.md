# Spingo

Sports bingo you play with friends while the match is on. An
[LGTM site](https://apps.lgtm.page) at <https://spingo.lgtm.page>.

Everyone in a room gets the same 24 events, drawn from an event list, on
their own shuffled 5x5 card with a free centre. When something happens,
anyone marks it and it is marked for the whole room. Anyone else can dispute
a mark: the room votes, and a tie is a coin flip. The first to complete the
room's pattern and press BINGO wins. The host can end a game at any time,
and a game nobody has marked a square in for 24 hours ends by itself.

## Layout

```
lgtm.json       site name, the SESSION_SECRET secret, the room/* channel
migrations/     D1 schema and the starter event lists
api/            the server: every game move is a POST that checks, writes, then publishes
site/           plain HTML, CSS and JS modules; no build step
site/js/rules.js  pure game rules, shared by the pages and the API
test/           unit tests for the rules
```

Browsers can only listen on a room's channel. Moves go through
`api/rooms/[code]/[action].js`, which is the only thing that publishes.
A room's invite link is `/api/j/<code>`: pages under `site/` are static, so
that route is what gives each room its own link preview before sending
people on to `/room`. The host's game picture is stored in file storage and
served by `api/rooms/[code]/image.js`. The default preview image is drawn
from `design/og.html` by `node scripts/og.mjs`.

Guests are a signed cookie (`api/_lib/player.js`); signed-in players use
the LGTM account.

## Running it

```sh
echo "SESSION_SECRET=$(openssl rand -hex 32)" > .env   # once
lgtm dev        # http://localhost:8787
npm test        # rules tests
lgtm deploy     # https://spingo.lgtm.page
```
