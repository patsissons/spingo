-- Counts for the end-of-game awards. Reactions and pokes are not kept in
-- the timeline, so each player's totals are counted as they happen.
ALTER TABLE room_players ADD COLUMN reacts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE room_players ADD COLUMN pokes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE room_players ADD COLUMN poked INTEGER NOT NULL DEFAULT 0;
