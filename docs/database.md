# Database

D1, with versioned SQL in `migrations/`. Apply locally with `npm run db:local` and remotely with `npm run db:remote`. Never edit an applied migration.

Reaction totals (`posts.laughs`, `posts.reactions`) are kept by triggers on `likes`. Edited text drops its saved translations by trigger. Indexes cover every hot read, because the free plan counts rows read (5 million a day) and written (100,000 a day, index writes included).

The earlier Supabase backend is at git tag `supabase-backend-backup`. The development data from before D1 stays in `.nobio/development.sqlite`. `npm run data:import` copied it.
