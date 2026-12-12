-- One yellow card per joke and language. The old cards were only pictures of jokes, so they are drawn again.
DROP TRIGGER cards_stale;
DROP TABLE cards;
-- lang is '' for links without a language. version names the exact text and country the picture shows.
CREATE TABLE cards (post TEXT NOT NULL REFERENCES posts, lang TEXT NOT NULL, version TEXT NOT NULL, image TEXT NOT NULL, made INTEGER NOT NULL, PRIMARY KEY (post,lang));
CREATE INDEX cards_made ON cards(made);
-- A card repeats the joke, so every language goes the moment the joke changes, loses its country, is hidden or is deleted.
CREATE TRIGGER cards_stale AFTER UPDATE OF body,country,hidden ON posts WHEN old.body<>new.body OR old.country IS NOT new.country OR old.hidden<>new.hidden
  BEGIN DELETE FROM cards WHERE post=old.id; END;
-- A card drawn before its translation existed shows the original.
CREATE TRIGGER cards_translated AFTER UPDATE OF value ON translations WHEN new.kind='post' AND new.value IS NOT NULL AND old.value IS NOT new.value
  BEGIN DELETE FROM cards WHERE post=new.item AND lang=new.target; END;
