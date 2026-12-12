# The Pulse

Show up to five distinct public jokes as ranks 1 through 5. Label the proposed filters **Today (24 hours)**, **This Week (7 days)** and **All Time**. Rank by eligible laugh reactions received during the selected rolling period. Older jokes can return to the ranking when new readers react with a laugh. Use UTC timestamps and one database statement snapshot with a single `as_of` timestamp. If product prefers calendar periods or publication-period rankings, settle that before writing ranking tests.

For Daily and Weekly, count active eligible reactions with `first_liked_at > as_of - window` and `first_liked_at <= as_of`. All time has no lower bound. Exclude self-reactions from ranking and public counts. Require a currently published and Pulse-eligible post, an active eligible voter and an eligible reaction. Filter zero scores. Order by score descending, publication timestamp descending and UUID ascending. Show the window's eligible count on Pulse and label it accordingly. Use the same all-time reaction rules for the public post count, independently of whether the post can appear in Pulse.

## Abuse and consistency

Each account contributes at most one laugh per joke. Removing a laugh removes its contribution immediately. Adding it again restores the original timestamp. Anonymous accounts can contribute under the same eligibility rules. Use challenge-backed account creation, durable write limits, burst and concentration signals and a review queue to hold suspicious votes. Shared networks can contain many legitimate users. Use network patterns for throttles and review alongside other signals. Releasing a hold preserves the original event time. Log ranking exclusions with reviewable reasons and give staff authority to reverse them.

Start with indexed aggregation from the reaction table. Bounded windows help Daily and Weekly, while All time can become expensive as reactions accumulate. Use realistic private test volumes and inspect query plans. Initial engineering target is a database-query p95 under 200 ms at the approved beta load. Define that load before release. If scans breach budget, introduce transactionally maintained counts for All time and measured time buckets for rolling windows, with exact boundary scans and periodic reconciliation. Keep visibility filtering live at read time, even if scores are cached later.

Verify boundary timestamps, zero to five results, equal scores, older posts returning, self-reactions, held reactions, removing and restoring a laugh, suspensions, deletions, moderation and concurrent writes. Confirm that feed cards and public links suppress hidden content independently of Pulse.

The storage and ranking contracts keep their existing names, including `likes`, `post_likes` and `first_liked_at`. Existing eligible reactions count as laughs with their original timestamps. Fixtures belong only in isolated test databases.

Qualifying reactions are the ❤️ heart, 😂 Made me laugh, 🤣 Absolutely hilarious, 💀 I’m dead and 😭 Too funny. 🤡 Clown moment and 🫠 Painfully relatable count in the public reaction total and leave Pulse scores unchanged. Switching reaction keeps one active row and its original timestamp. The local implementation emits one private notice when a joke first enters a window during a reaction change.
