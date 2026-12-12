-- Automatic checks, guest restrictions, appeals and preserved evidence. Everything here is additive.
ALTER TABLE moderation_events ADD COLUMN rule TEXT;
ALTER TABLE moderation_events ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;
CREATE INDEX moderation_events_item ON moderation_events(item,kind);

-- What the automatic checks noticed. A flag alone never changes what readers see.
CREATE TABLE flags (
  kind TEXT NOT NULL CHECK(kind IN ('post','comment')), item TEXT NOT NULL, signals TEXT NOT NULL,
  created INTEGER NOT NULL, resolved INTEGER, PRIMARY KEY(kind,item)
) WITHOUT ROWID;
CREATE INDEX flags_open ON flags(created) WHERE resolved IS NULL;

-- `until` is NULL when staff must lift it. `lifted` is set when they do.
CREATE TABLE restrictions (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions, rule TEXT NOT NULL, created INTEGER NOT NULL, until INTEGER, lifted INTEGER
);
CREATE INDEX restrictions_owner ON restrictions(owner);
CREATE INDEX restrictions_active ON restrictions(created) WHERE lifted IS NULL;

CREATE TABLE appeals (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('post','comment','guest')), item TEXT NOT NULL, owner TEXT NOT NULL REFERENCES sessions,
  message TEXT NOT NULL, created INTEGER NOT NULL, resolved INTEGER, outcome TEXT CHECK(outcome IN ('accepted','upheld'))
);
CREATE INDEX appeals_item ON appeals(item,kind);
CREATE INDEX appeals_owner ON appeals(owner);
CREATE INDEX appeals_open ON appeals(created) WHERE resolved IS NULL;

-- Copies kept for a legal report. They outlive deletion and expire after a year.
CREATE TABLE evidence (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, item TEXT NOT NULL, body TEXT NOT NULL, posted INTEGER NOT NULL, owner TEXT NOT NULL, country TEXT,
  note TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL
);

CREATE INDEX reports_owner ON reports(owner,created);
CREATE INDEX reply_reports_owner ON reply_reports(owner,created);
