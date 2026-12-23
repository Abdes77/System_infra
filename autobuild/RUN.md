# TS10B: parked on 23 December 2026

Chain A parked this track (order 53 on the board: at most 26 track sessions on the account). It stays TS10B's; it goes on
when chain A says so. Nothing failed.

**Where it stands.** 9 of 40 steps are done and pushed; TS10A (`f491564bc`) is merged. The run is paused with TS10BS09a
issued, attempt 1. Its builder was stopped during its second full `pnpm verify`; it said the first had only two timeouts at
the 5 s limit, in files the step does not touch. There is no report, so nothing of it is proven here.

**The unfinished work** is `autobuild/failed/TS10BS09a-parked.wip.patch`, not reviewed. It holds migration 3812, its tests,
`tenancy.md`, the frozen record and the DECISIONS lines.

**To go on:**

1. `git pull`; `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate` (a new container).
2. No current step can be merged into: finish TS10BS09a before `main` is merged.
3. `git apply --check autobuild/failed/TS10BS09a-parked.wip.patch`, then `git apply` it.
4. Switch the check-in `trig_01XGAMALkeciT2pgLJJo4RUY` on. In a new session, `node autobuild/ab.mjs takeover` first.
5. `node autobuild/ab.mjs resume`, then `next`: it prints TS10BS09a again. Its builder finds the work in the tree, checks it
   against the brief, runs "Done when" and writes the report.

If a local database already has another 3812 applied, `db:migrate` refuses the changed file: TS10BS07a's brief shows the way
(delete its row in `meta.schema_migrations`).

**Later:** the second hold is after TS10BS33 (needs TS10S): `autobuild/PLAN_REVIEW.md`. Before a long run:
`vacuumdb --full --analyze -d erp_test` (a bloated test database makes tests time out).
