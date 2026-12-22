# TS6ES09 · Expiry, a deletion that waits, and the lists that must skip a copy's database

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

No restored copy outlives its 14 days or its tenant, and nothing that walks "the databases" mistakes a copy's for one that
serves tenants (Q30.85; design 2.27, 10.3).

- **`expireCopies({ tenantId?, now }, deps)`**, `tools/db/restored-copy/expire.ts`. In this order, each part safe to repeat, one
  copy's failure not stopping the others (its code in `error`, exit 1 at the end):
  1. copies in `ready` past `expires_at`, and with `tenantId` every copy of that tenant whatever its state: `expires_at = now()`
     (so no copy-back starts), the runner's lock `erp:restored-copy:<id>` (held by a living runner: "in use", next time), the
     past closed when it lives, `removeCopyDatabase`, `cursor.databaseRemoved = true`, then `expired`. The state is set last:
     `expired` means that `livingParts` finds nothing;
  2. copies in `branching`, `copying` or `reporting` whose `updated_at` is older than 72 hours: `failed` `abandoned`. Never one
     that is only `requested`, and not after a day: the daily `run` would have taken it up minutes later. Then every
     `failed` copy with a living part: closed, removed, marked;
  3. a past still open in any other state: `close(ref)`, or `closeRun(copyId, …)` without a ref; then `sweep(now - 24 h)` of the
     source, when one is configured: branches and snapshot copies of dead runs, also those of track TRST1 (its `pnpm
     tenant:restore sweep` does the same);
  4. orphans: registry rows of kind `restore` that are not `retired`, or are with a `provider_ref` or a credential left, older
     than 24 hours, whose id is `copyDatabaseId` of no row of `platform.restored_copies`: `removeCopyDatabase`. TS6B keeps a
     removed row as `retired` for ever, so without the first condition every old copy of a deleted tenant would be removed
     again each day. A second run has nothing to do and prints nothing.
  A host that cannot drop a database (`postgres`): the copy is emptied and `expired`, and the line names the id the operator
  must drop there.
- **Deletion** (`packages/server-admin/src/lifecycle/delete.ts`, phase `check`, beside what track TS6D added for moves): while
  `hasLivingCopy(tenantId)` of TS6ES04 (a database or a past, also one that was registered and never saved), the operation waits an hour (`queued` again) with `progress.waiting =
  'restored_copy'`, after setting `expires_at = now()` on its copies, so the daily `expire` ends the wait by itself; a copy only `requested`, with nothing living, becomes `failed` at once and is not waited for. The staff page's data says so through `progress`; the command that ends it is
  in the runbook (TS6ES13). Phase `check` and not `purge` (design 2.27): nothing of the tenant is removed before every copy
  of it is gone. `deleteTenant` itself refuses (`restored_copy_open`) as it does for an open restore run, so the pruning
  tool of the tests keeps such a tenant.
- **Lists.** Every place that reads `platform.databases` as "the databases that serve" skips kind `restore`: use
  `tenantDatabaseIds()` where its other rules fit, else the condition `kind <> 'restore'`, in the smallest change. Go through
  `git grep -n "platform.databases\|listDatabases(\|tenantDatabaseIds(" -- packages tools`; at the time of planning: fleet
  `alert-rules.ts` and `isolation.ts` (default list), lifecycle `parts-tick.ts` (`platformDatabaseIds`, also the archive's
  list), `alert-rules.ts` (`partsDatabasesOf`), `archive.ts`, server `feed/cursor.ts`, track TS6C's capacity tick and backup
  list if merged. `databases.list` shows it, with its kind. `migrationTargets` keeps it: an unmigrated copy could not be
  read. A copy's database that cannot be reached must not hold a release back for ever: `db:versions --gate` names it, and
  `expire` removes it.

## Read

- docs/design/part-30.md 2.27, 10.3; the Outcome of autobuild/steps/TS6ES06a.md and TS6ES07.md;
  packages/server-admin/src/restored-copies/rows.ts
- packages/server-admin/src/lifecycle/delete.ts (`hasOpenRestoreRun`, `hasOpenMove`, the `check` phase, `progressOf`), and
  packages/server-admin/test/databases/move-exclusion.test.ts (the pattern)
- the files the `git grep` above names, only where they build their list; packages/db/src/migrate-targets.ts

## Owns

- tools/db/restored-copy/expire.ts; packages/server-admin/src/lifecycle/delete.ts; the lists, only the lines that choose
  databases; tools/db/prune-test-tenants.mjs if the refusal needs it
- tools/db/test/restored-copy/expire.slow.test.ts, packages/server-admin/test/restored-copies/deletion.test.ts,
  packages/server-admin/test/restored-copies/lists.test.ts (new)

## Done when

- `node autobuild/steps/ts6e-checks.mjs tests tools/db/test/restored-copy/expire.slow.test.ts:15
  packages/server-admin/test/restored-copies/deletion.test.ts:7 packages/server-admin/test/restored-copies/lists.test.ts:4
  packages/server-admin/test/lifecycle/delete.test.ts packages/server-admin/test/fleet/alert-rules.test.ts
  packages/server-admin/test/fleet/isolation.test.ts packages/server-admin/test/cron/parts.test.ts` prints ok: each of the
  four parts; killed after every part and run again; the second run does nothing; a `requested` copy of last week and one
  stopped a day ago are left; an orphan of a deleted tenant; a copy a runner holds; a host that fails, then works; the deletion
  waits, says why, and goes on after `expire`; a request and a deletion at once; with an `active` row of kind `restore` no
  alert opens, no check probes it, no archive run and no part warning names it
- `node autobuild/steps/ts6e-checks.mjs leftovers` prints ok
- the report lists every hit of the `git grep` with "skips it", "needs it, because …" or "changed"
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The command line (TS6ES10); a schedule inside the app (the app holds no owner credentials): the daily run is a line of
  docs/HUMAN_TODO.md (TS6ES13).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A new test file that creates or migrates a database, or copies one, is named `*.slow.test.ts`, so `pnpm verify` stays
  under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>` (without the variable vitest leaves it out without a
  word). The gate runs every named file and fails when one did not run. A case there may take up to 60 s; share one copy
  or database per file where no case changes it. The report has one line `Slow files: <file> <seconds> s` per slow file.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.

## For the reviewer

Can a deletion finish while a row of the tenant is left in a copy, a branch or a snapshot? Can it wait for ever without
showing why? Which list can now leave out a database that serves tenants?
