-- A post that cannot be published keeps its place and says why. Five failures in a row pause the queue until somebody resets them.
ALTER TABLE original_posts ADD COLUMN failures INTEGER NOT NULL DEFAULT 0;
ALTER TABLE original_posts ADD COLUMN error TEXT;
