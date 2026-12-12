-- The yellow card shown when a joke's link is shared, kept as a base64 PNG so each joke is drawn once.
CREATE TABLE cards (post TEXT PRIMARY KEY REFERENCES posts, image TEXT NOT NULL, made INTEGER NOT NULL);
CREATE INDEX cards_made ON cards(made);
-- A card repeats the joke, so it goes the moment the joke changes, loses its country, is hidden or is deleted.
CREATE TRIGGER cards_stale AFTER UPDATE OF body,country,hidden ON posts WHEN old.body<>new.body OR old.country IS NOT new.country OR old.hidden<>new.hidden
  BEGIN DELETE FROM cards WHERE post=old.id; END;
