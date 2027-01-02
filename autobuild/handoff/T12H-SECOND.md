# Hand-over of the second machine of track T12H (2 January 2027)

Branch `claude/final-build-t12h-e-2`. Build sessions of chain F; rules and file lists come from its chain session.

- **T12HS15c, T12HS16a, T12HS15b:** done, reviewed, handed over (`2e0b79ec46` for 15b).
- **Join:** `fa08c026ac` merges `71db630816` (T12HS09b and the hand-over of T12H) into this branch; it holds 15b too.
- **T12HS13:** done, reviewed and handed over (`autobuild/reports/T12HS13.md`, `.review.md`). Open: the whole GitHub run, which comes from T12H after the join.
- **Next:** T12HS10, only after the word of chain F's session.
- **Left open on purpose:** `packages/db/test/platform/ended-cost.test.ts` is red until main is merged (852a33df3, migration 6004); `packages/server-admin/test/lifecycle/stack.slow.test.ts` too.
- Nothing hosted was touched. Before a local run: `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate` (then `--target test`, `--target split`).
