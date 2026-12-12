-- Stories written by JustKiddingBro. `inspired` is the culture a story plays with. It is never an author's location, so it stays apart from `country`.
ALTER TABLE posts ADD COLUMN inspired TEXT;
-- They wait here until they are due.
CREATE TABLE original_posts (
  id TEXT PRIMARY KEY, body TEXT NOT NULL, language TEXT NOT NULL, english TEXT, inspired TEXT NOT NULL, due INTEGER NOT NULL, published INTEGER
);
CREATE INDEX original_posts_due ON original_posts(due) WHERE published IS NULL;
