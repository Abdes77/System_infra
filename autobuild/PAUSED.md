# TS6E waits for TS6B (with TS6A), TS6D and T11F in main

Done: plan, plan review, TS6ES01, TS6ES02 (group 1). Nothing else can be built before the merge.
Resumes when all three are in `main` (`git ls-tree origin/main autobuild/archive/<TS6A|TS6B|TS6D|T11F>`,
or the chain session's message). Then follow the first note of `autobuild/plan.json` ("The merge"), from (4).
Never run `next` before its point (7).

For the agent of point (7), besides the corrections of the after-merge check:

- "Plan changes needed" of `autobuild/reports/TS6ES02.md` (for TS6ES07 and TS6ES08), and the
  DECISIONS lines and notes of `autobuild/reports/TS6ES01.md` and both `.review.md` files.
- TS6D (its session, 22 December 2026) builds the guard `moved_since` itself, in TS6DS11b:
  `checkRestoreGuards` (`packages/server-admin/src/restore/replay.ts`), before staging and before the
  swap; it refuses when `platform.tenant_moves` has a `switched_at` after the restore point or when the
  snapshot's `tenants.database_id` differs. If it is in `main`, TS6ES05 reuses it and does not build a
  second one. TS6D says it if the fault does not reproduce.
- `tools/neon-mock/server.mjs`: see what T11F and TS6B made of it.

Delete this file when the run resumes.
