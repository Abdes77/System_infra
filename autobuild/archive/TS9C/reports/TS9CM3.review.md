VERDICT: no MUST findings; one SHOULD, five NOTEs

Independent review of commit 20a1e55ea8060a642ac650d3311fec48d19c4b3c (`tools/db/replica.mjs`,
`tools/db/replica.test.ts`), finding TS9C-M3, 29 December 2026, by an agent that did not see the
work. By reading only: no test, database command or server was run. The one thing executed was a
harmless `runuser -u postgres` with `ps` and `printenv`, to see its process group and environment.

## Findings

1. SHOULD: the new write has no check that `psql` reaches the local server.
   - `commitsOn` (tools/db/replica.mjs:454-474) runs `alter database erp_test set ...` through
     `psql()` (tools/db/lib.mjs:60), which follows PGHOST, PGHOSTADDR, PGPORT and PGSERVICE.
     `runuser -u` keeps those variables (seen).
   - The lock is taken elsewhere: over the fixed URL localhost:5432 (tools/db/rebuild-grown.mjs:191).
   - `rebuildGrown` refuses such an environment (rebuild-grown.mjs:89-97, 142), but
     `claimTestDatabases` turns that refusal into a warning and goes on (replica.mjs:485-494).
     `applySettings` also only says so (tools/db/throwaway.mjs:62-63).
   - Result: with one of these variables set, and a server there that accepts the login and has a
     database `erp_test`, that server's database is altered. The local one is not, so the suite can
     be red again for the old reason.
   - `ensure.mjs` already followed the same variables in every test run, so the exposure is older;
     this write is new.
   - Repair: refuse in `commitsOn`, before its first statement, on `whyNotLocal(process.env)` or a
     PGPORT other than 5432, as `whyNotThrowaway` does; with a test.
2. NOTE: "in every case" (replica.mjs:18) is too strong for signals.
   - `psql()` is a synchronous child in the terminal's process group. A second Ctrl-C during the
     take-back (replica.mjs:465-472) can kill it. A Ctrl-C while line 464 runs can end `psql` after
     the server did the change; `commitsOn` then throws, and no take-back is registered (line 542).
   - Both end with a non-zero exit code and leave BEFORE_FILE, so the next run repairs it.
3. NOTE: BEFORE_FILE belongs to one checkout, the setting to the whole server.
   - After a hard kill in one worktree, a run in another finds `on` and no file, takes `on` for the
     database's own value and puts it back for good (replica.mjs:455-458). The header's "the next
     run ... takes the setting back" (line 21) holds for the same checkout only. This machine has
     one worktree now. A left `on` only makes local commits a little slower.
4. NOTE: two `pnpm test:replica` at once are not kept apart. The lock ends up shared
   (rebuild-grown.mjs:215-218), so the first to end resets the setting under the other. Not a new
   break: the first to end already stopped the shared standby.
5. NOTE: the base backup now leads its own session (`detached`, replica.mjs:113, 323).
   - Ctrl-C, SIGTERM and SIGHUP still reach it: `onSignals` passes them on, and `runuser` and its
     child stay in that group (seen).
   - What the script does not handle no longer does: Ctrl-\, Ctrl-Z, or a SIGKILL of the script's
     process group. The backup can then go on alone, writing to `.tmp/replica`.
6. NOTE: the product side of TS9C-M3 is still open and is not written down for operators.
   - `reportingState` reads `pg_current_wal_lsn()` (packages/db/src/reporting.ts:196), the written
     position. With `synchronous_commit=on` a commit is written before it is visible, so the check
     is right and the repair hides nothing there.
   - On a primary with it off, "Data as of" can be slightly later than the copy's data, as
     FINDINGS.md:777 says. `docs/RUNBOOK.md` does not mention the setting. Keep that part open
     when the test part is closed.

## Asked, and no problem found

- Tests: only added to; none weakened, skipped or changed. The suites on the standby are untouched.
- Deadlock: none. The child's setup only tries for the exclusive lock, without waiting, then takes
  the shared one beside the parent's (rebuild-grown.mjs:204-219). While the parent holds it, no run
  that uses the lock can rebuild `erp_test` and lose the setting.
- Order at the end: setting, standby, lock; an error in one does not stop the others
  (replica.mjs:518-529, 537-542).
- Exit codes: the first failed vitest run, a refusal (3) and a signal keep their code; a failed
  take-back turns 0 into 1.
- Database: every URL of `.env.test` names `erp_test`, and a test pins that. The setting is per
  database, so it overrides the server's `off`, and `applySettings` does not undo it.
- `on` does not make commits wait for the standby: nothing here sets `synchronous_standby_names`.

## Not checked

- That `pnpm test:replica` is green, and that the new unit tests pass: nothing was run.
- An interrupted base backup in practice, and any of the signal cases above.
- The value of `synchronous_commit` on the hosted database. The header's "as a hosted database has
  it" (replica.mjs:16) is taken from the finding.
- `ERP_TEST_ENV=split` with this script: `standbyUrl` always read `.env.test`, before this commit too.

## Follow-up ee97d47ea

VERDICT: finding 1 is repaired, notes 2 and 3 are answered in the header; no MUST, no SHOULD, one NOTE.
Commit ee97d47ea6546e1f8e9c224b91f89112ca857376, the same two files, by reading only; nothing was run.

- Finding 1: `assertLocalServer` uses `whyNotThrowaway`, so PGHOST, PGHOSTADDR, PGSERVICE,
  PGSERVICEFILE and a PGPORT other than 5432 are refused. It runs at the start of `testReplica`,
  before `ensure.mjs`, the lock and the rebuild, and again in `commitsOn` before its first statement.
  The refusal gives exit code 1.
- Leaving out the list of databases (`databases: []`) is right: only the test database is altered.
- Tests: two added, none changed. The first refused case (a list whose first host is local) would
  really make the setting without the check, so it proves the repair; the next two and PGSERVICE
  pin the reason given. A local PGHOST with PGPORT 5432, as on GitHub, is still accepted.
- Notes 2 and 3: the header now names the hard kill and the signal that ends `psql`, and says that
  the next run "of this checkout" repairs it. That matches the code.
- NOTE: "before it changes anything" is not quite so. `ends` holds `stop()` before the check, so a
  refused run still stops and removes a standby that `pnpm db:replica start` made. That is this
  checkout's own local standby, and any failed run did the same before.

Notes 4 to 6 are unchanged by this commit. Not checked: that the new tests pass; the uncommitted
changes in the working tree (docs/RUNBOOK.md, autobuild/FINDINGS.md and others).
