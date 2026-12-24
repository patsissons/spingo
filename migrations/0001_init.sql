CREATE TABLE players (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('user', 'guest')),
  user_id TEXT UNIQUE,
  name TEXT NOT NULL,
  picture TEXT,
  created INTEGER NOT NULL
);

CREATE TABLE groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  invite TEXT NOT NULL UNIQUE,
  owner TEXT NOT NULL REFERENCES players (id),
  created INTEGER NOT NULL
);

CREATE TABLE group_members (
  group_id TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players (id),
  joined INTEGER NOT NULL,
  PRIMARY KEY (group_id, player_id)
);
CREATE INDEX group_members_player ON group_members (player_id);

CREATE TABLE lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sport TEXT NOT NULL DEFAULT '',
  owner TEXT REFERENCES players (id),
  group_id TEXT REFERENCES groups (id) ON DELETE SET NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('builtin', 'public', 'private', 'group')),
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX lists_owner ON lists (owner);

CREATE TABLE list_events (
  list_id TEXT NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('play', 'announcer', 'ad', 'other')),
  PRIMARY KEY (list_id, position)
);

CREATE TABLE rooms (
  code TEXT PRIMARY KEY,
  host TEXT NOT NULL REFERENCES players (id),
  status TEXT NOT NULL CHECK (status IN ('lobby', 'live', 'ended')),
  title TEXT NOT NULL DEFAULT '',
  home TEXT NOT NULL DEFAULT '',
  away TEXT NOT NULL DEFAULT '',
  logo TEXT NOT NULL DEFAULT '',
  list_id TEXT REFERENCES lists (id) ON DELETE SET NULL,
  mode TEXT NOT NULL DEFAULT 'line',
  after_bingo TEXT NOT NULL DEFAULT 'continue' CHECK (after_bingo IN ('end', 'continue')),
  group_id TEXT REFERENCES groups (id) ON DELETE SET NULL,
  created INTEGER NOT NULL,
  started INTEGER,
  ended INTEGER
);

CREATE TABLE room_events (
  room TEXT NOT NULL REFERENCES rooms (code) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  text TEXT NOT NULL,
  category TEXT NOT NULL,
  PRIMARY KEY (room, idx)
);

CREATE TABLE room_players (
  room TEXT NOT NULL REFERENCES rooms (code) ON DELETE CASCADE,
  player TEXT NOT NULL REFERENCES players (id),
  ready INTEGER NOT NULL DEFAULT 0,
  card TEXT,
  place INTEGER,
  bingo_at INTEGER,
  cooldown_until INTEGER NOT NULL DEFAULT 0,
  last_chat INTEGER NOT NULL DEFAULT 0,
  last_fx INTEGER NOT NULL DEFAULT 0,
  joined INTEGER NOT NULL,
  seen INTEGER NOT NULL,
  PRIMARY KEY (room, player)
);
CREATE INDEX room_players_player ON room_players (player);

-- One row per marked event. Undo and an overturned dispute delete the row.
CREATE TABLE marks (
  room TEXT NOT NULL REFERENCES rooms (code) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  by TEXT NOT NULL REFERENCES players (id),
  at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('marked', 'disputed', 'upheld')),
  PRIMARY KEY (room, idx)
);

CREATE TABLE disputes (
  id TEXT PRIMARY KEY,
  room TEXT NOT NULL REFERENCES rooms (code) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  marked_by TEXT NOT NULL,
  opened_by TEXT NOT NULL,
  opened_at INTEGER NOT NULL,
  closes_at INTEGER NOT NULL,
  result TEXT CHECK (result IN ('upheld', 'overturned')),
  tie INTEGER,
  coin TEXT,
  resolved_at INTEGER
);
CREATE INDEX disputes_room ON disputes (room);

CREATE TABLE votes (
  dispute TEXT NOT NULL REFERENCES disputes (id) ON DELETE CASCADE,
  player TEXT NOT NULL,
  vote TEXT NOT NULL CHECK (vote IN ('upheld', 'overturned')),
  PRIMARY KEY (dispute, player)
);

-- Everything that happened in a room, in order: the source for the
-- end-of-game graph, stats and chat history.
CREATE TABLE timeline (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room TEXT NOT NULL REFERENCES rooms (code) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  type TEXT NOT NULL,
  player TEXT,
  data TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX timeline_room ON timeline (room, id);
