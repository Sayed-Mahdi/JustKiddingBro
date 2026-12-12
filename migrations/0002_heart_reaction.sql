-- Adds the heart to the allowed reactions. SQLite cannot change a CHECK in place, so the table is copied with every row unchanged.
DROP TRIGGER IF EXISTS likes_added;
DROP TRIGGER IF EXISTS likes_changed;
DROP TRIGGER IF EXISTS likes_removed;

CREATE TABLE likes_next (
  post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions, first INTEGER NOT NULL,
  active INTEGER NOT NULL CHECK(active IN (0,1)), kind TEXT NOT NULL DEFAULT 'heart'
    CHECK(kind IN ('heart','laugh','hilarious','dead','tears','clown','relatable')), PRIMARY KEY(post,owner)
) WITHOUT ROWID;
INSERT INTO likes_next(post,owner,first,active,kind) SELECT post,owner,first,active,kind FROM likes;
DROP TABLE likes;
ALTER TABLE likes_next RENAME TO likes;
CREATE INDEX likes_pulse ON likes(active,first,kind);
CREATE INDEX likes_owner ON likes(owner,active,first);

CREATE TRIGGER likes_added AFTER INSERT ON likes WHEN new.active=1 BEGIN
  UPDATE posts SET reactions=reactions+1,laughs=laughs+(new.kind IN ('heart','laugh','hilarious','dead','tears')) WHERE id=new.post;
END;
CREATE TRIGGER likes_changed AFTER UPDATE OF active,kind ON likes WHEN old.active<>new.active OR old.kind<>new.kind BEGIN
  UPDATE posts SET reactions=reactions+new.active-old.active,
    laughs=laughs+(new.active=1 AND new.kind IN ('heart','laugh','hilarious','dead','tears'))-(old.active=1 AND old.kind IN ('heart','laugh','hilarious','dead','tears'))
    WHERE id=new.post;
END;
CREATE TRIGGER likes_removed AFTER DELETE ON likes WHEN old.active=1 BEGIN
  UPDATE posts SET reactions=reactions-1,laughs=laughs-(old.kind IN ('heart','laugh','hilarious','dead','tears')) WHERE id=old.post;
END;
