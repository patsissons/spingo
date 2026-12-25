-- How many disputes each player may open in a game. 0 turns disputes off.
ALTER TABLE rooms ADD COLUMN dispute_limit INTEGER NOT NULL DEFAULT 3;
