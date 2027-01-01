# Review of TS6DS10d

No changes needed.

## Checked

- **The repair in `packages/server/src/feed/since.ts`.** The epoch differs only when the read already ran in the database
  the route names, so `tenant_runtime` names the same one; a missing answer falls back to the caller's id; the tenant asked
  for is the caller's own. After a restore or failover the id is the same, and the reset is as before. I put the old file
  back for one run: "the old cursor answers reset, once, and the next poll works" failed at the second poll (`reset: true`).
  The file was restored, and `git status` shows no change of mine.
- **The new test file, against each "Done when" item.** Every item has its case, with one `runMove`. The late record is saved
  after its table was copied, so the catch-up has to bring it. The clock of the app stands still over the switch, so the
  stale host is really tested. The event is in both queues and runs once. The stored totals are read with `computedAt`
  before, without it right after the switch, and with it again from a new rollup of epoch 2.
- **`secondTenantDatabase()`.** It refuses the shared platform databases, writes `hosting.settings` only in its own
  database, and drops that one after the file. No `erp_ts6d_*` database was left after my runs.
- **Rules.** No frozen contract file changed, nothing was copied (no `THIRD_PARTY.md` row needed), no secret, no stub, no
  test weakened. The two lines in `docs/DECISIONS.md` stand under this track's heading. The repair is in code of part 6; the
  builder's report says so and why.

Commands, all on the unchanged step:

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/hosting packages/db/test/copy packages/server/test/feed` | exit 0, 37 files, 789 tests |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each |

I did not run the full `pnpm verify`, as the brief allows when nothing was changed; the builder's report has it at exit 0.

## Observations, low, left as they are

- The line `heads.rememberEpoch(issued.databaseId, …)` has no case of its own: with `caller.databaseId` in its place, the new
  file and the feed's tests (74 cases) still pass. The new form is the right one (the epoch belongs to the database the
  cursor names), and without a kept epoch the memory reads it itself.
- A screen opened in the 2 s after a switch (first poll, no cursor) on a server that still has the old host entry gets a
  cursor with the old name, so its next poll resets once: one extra load of its lists. Read from the code, not tested.
  Asking the platform at every first poll would cost more than it saves.
- The builder's finding about the memory answer in the same 2 s agrees with the code: the next poll resets, nothing is lost.
