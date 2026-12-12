-- Optional sign-in. An account is still a guest; these rows only give its owner a way back in.
-- `subject` is a keyed digest of Google's account number. No name, photo or address is received or stored.
CREATE TABLE google_accounts (subject TEXT PRIMARY KEY, owner TEXT UNIQUE NOT NULL REFERENCES sessions) WITHOUT ROWID;

-- One sign-in under way, through Google or an emailed link. `owner` is the guest that started it, if there was one.
-- This replaces recovery_email_tokens, which stays empty until no earlier release can be rolled back to.
CREATE TABLE sign_in_attempts (
  token TEXT PRIMARY KEY, provider TEXT NOT NULL CHECK(provider IN ('google','email')), owner TEXT REFERENCES sessions,
  subject TEXT, verifier TEXT, nonce TEXT, expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX sign_in_attempts_owner ON sign_in_attempts(owner);
