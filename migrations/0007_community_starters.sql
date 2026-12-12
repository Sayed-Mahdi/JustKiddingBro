-- Comments written by JustKiddingBro to get a conversation going. They are always labeled, and wait here until they are due.
CREATE TABLE starter_comments (
  id TEXT PRIMARY KEY, post TEXT NOT NULL REFERENCES posts, body TEXT NOT NULL, language TEXT NOT NULL, english TEXT,
  due INTEGER NOT NULL, published INTEGER
);
CREATE INDEX starter_comments_due ON starter_comments(due) WHERE published IS NULL;
-- Comments need an owner. This one has no token and has expired, so nobody can ever sign in as it.
INSERT OR IGNORE INTO sessions(id,expires) VALUES ('community-starters',0);
