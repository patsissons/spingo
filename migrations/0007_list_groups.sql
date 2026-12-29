-- A list belongs to its owner and can be shared with any number of groups.
-- Before this a list had one group at most, held on the list itself.
CREATE TABLE list_groups (
  list_id TEXT NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  PRIMARY KEY (list_id, group_id)
);
CREATE INDEX list_groups_group ON list_groups (group_id);

INSERT INTO list_groups (list_id, group_id)
  SELECT id, group_id FROM lists WHERE visibility = 'group' AND group_id IS NOT NULL;
-- Sharing with groups is now separate from who else can use the list.
UPDATE lists SET visibility = 'private', group_id = NULL WHERE visibility = 'group';
