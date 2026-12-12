-- JustKiddingBro on Cloudflare D1. Free-tier budgets shape this schema: indexes cover every hot read,
-- reaction totals are maintained by triggers, and WITHOUT ROWID tables avoid a second written row.

CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, expires INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS guest_tokens (
  token TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions, expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS guest_tokens_owner ON guest_tokens(owner);
-- disclose stays NULL until the guest answers the country question.
CREATE TABLE IF NOT EXISTS guest_settings (
  owner TEXT PRIMARY KEY REFERENCES sessions, disclose INTEGER CHECK(disclose IN (0,1)),
  aggregate INTEGER NOT NULL DEFAULT 0 CHECK(aggregate IN (0,1)), verified_until INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS recovery (
  owner TEXT PRIMARY KEY REFERENCES sessions, code TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS recovery_email (
  owner TEXT PRIMARY KEY REFERENCES sessions, email_digest TEXT UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS recovery_email_tokens (
  token TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions, email_digest TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose IN ('verify','restore')), expires INTEGER NOT NULL, UNIQUE(owner,purpose)
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions, body TEXT NOT NULL, created INTEGER NOT NULL,
  question TEXT, hidden INTEGER NOT NULL DEFAULT 0, country TEXT, language TEXT, edited INTEGER, fingerprint TEXT,
  laughs INTEGER NOT NULL DEFAULT 0, reactions INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS posts_feed ON posts(hidden,created DESC,id);
CREATE INDEX IF NOT EXISTS posts_owner ON posts(owner,created DESC);
CREATE INDEX IF NOT EXISTS posts_top ON posts(laughs DESC,created DESC,id) WHERE hidden=0 AND laughs>0;
CREATE INDEX IF NOT EXISTS posts_challenge ON posts(question,created DESC,id) WHERE question IS NOT NULL;
CREATE INDEX IF NOT EXISTS posts_fingerprint ON posts(fingerprint,created);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY, post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions,
  parent TEXT REFERENCES comments, body TEXT NOT NULL, created INTEGER NOT NULL, depth INTEGER NOT NULL CHECK(depth BETWEEN 0 AND 4),
  country TEXT, language TEXT, moderated_body TEXT, fingerprint TEXT
);
CREATE INDEX IF NOT EXISTS comments_thread ON comments(post,created,id);
CREATE INDEX IF NOT EXISTS comments_parent ON comments(parent) WHERE parent IS NOT NULL;
CREATE INDEX IF NOT EXISTS comments_owner ON comments(owner,created DESC);
CREATE INDEX IF NOT EXISTS comments_fingerprint ON comments(fingerprint,created);

CREATE TABLE IF NOT EXISTS likes (
  post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions, first INTEGER NOT NULL,
  active INTEGER NOT NULL CHECK(active IN (0,1)), kind TEXT NOT NULL DEFAULT 'laugh'
    CHECK(kind IN ('laugh','hilarious','dead','tears','clown','relatable')), PRIMARY KEY(post,owner)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS likes_pulse ON likes(active,first,kind);
CREATE INDEX IF NOT EXISTS likes_owner ON likes(owner,active,first);
CREATE TABLE IF NOT EXISTS bookmarks (
  post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions, PRIMARY KEY(owner,post)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS pulse_entries (post TEXT PRIMARY KEY REFERENCES posts, created INTEGER NOT NULL) WITHOUT ROWID;

CREATE TRIGGER IF NOT EXISTS likes_added AFTER INSERT ON likes WHEN new.active=1 BEGIN
  UPDATE posts SET reactions=reactions+1,laughs=laughs+(new.kind IN ('laugh','hilarious','dead','tears')) WHERE id=new.post;
END;
CREATE TRIGGER IF NOT EXISTS likes_changed AFTER UPDATE OF active,kind ON likes WHEN old.active<>new.active OR old.kind<>new.kind BEGIN
  UPDATE posts SET reactions=reactions+new.active-old.active,
    laughs=laughs+(new.active=1 AND new.kind IN ('laugh','hilarious','dead','tears'))-(old.active=1 AND old.kind IN ('laugh','hilarious','dead','tears'))
    WHERE id=new.post;
END;
CREATE TRIGGER IF NOT EXISTS likes_removed AFTER DELETE ON likes WHEN old.active=1 BEGIN
  UPDATE posts SET reactions=reactions-1,laughs=laughs-(old.kind IN ('laugh','hilarious','dead','tears')) WHERE id=old.post;
END;

CREATE TABLE IF NOT EXISTS reports (
  post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions, reason TEXT NOT NULL,
  created INTEGER NOT NULL, resolved INTEGER, PRIMARY KEY(post,owner)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS reports_open ON reports(created) WHERE resolved IS NULL;
CREATE TABLE IF NOT EXISTS reply_reports (
  comment TEXT NOT NULL REFERENCES comments, post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions,
  reason TEXT NOT NULL, created INTEGER NOT NULL, resolved INTEGER, PRIMARY KEY(comment,owner)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS reply_reports_open ON reply_reports(created) WHERE resolved IS NULL;
CREATE TABLE IF NOT EXISTS moderation_events (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, item TEXT NOT NULL, decision TEXT NOT NULL, note TEXT NOT NULL, created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS presence (
  owner TEXT PRIMARY KEY REFERENCES sessions, joined INTEGER, seen INTEGER NOT NULL, country TEXT
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS presence_buckets (
  bucket INTEGER NOT NULL, owner TEXT NOT NULL REFERENCES sessions, PRIMARY KEY(bucket,owner)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS translations (
  kind TEXT NOT NULL CHECK(kind IN ('post','comment')), item TEXT NOT NULL, target TEXT NOT NULL, source TEXT, value TEXT,
  lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0, failures INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(kind,item,target)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS translation_usage (period TEXT PRIMARY KEY, chars INTEGER NOT NULL) WITHOUT ROWID;
CREATE TRIGGER IF NOT EXISTS post_translations_stale AFTER UPDATE OF body ON posts WHEN old.body<>new.body
  BEGIN DELETE FROM translations WHERE kind='post' AND item=old.id; END;
CREATE TRIGGER IF NOT EXISTS comment_translations_stale AFTER UPDATE OF body ON comments WHEN old.body<>new.body
  BEGIN DELETE FROM translations WHERE kind='comment' AND item=old.id; END;

-- Short-lived counters and shared public pages.
CREATE TABLE IF NOT EXISTS quotas (scope TEXT PRIMARY KEY, expires INTEGER NOT NULL, count INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS page_cache (key TEXT PRIMARY KEY, made INTEGER NOT NULL, body TEXT NOT NULL) WITHOUT ROWID;
