# TS10BS28b · the records of a moved type that stay deleted after a restore

**When:** after the fifth merge of `main` (`1853c52e2b`, `autobuild/reports/TS10B.merge5.md`): TS10A and TS10S are in this
branch. If `autobuild/archive/TS10A` or `autobuild/archive/TS10S` is missing, change nothing and report `STATUS: BLOCKED`.
Migrations 3300, 3301 and 3310 never change.

## Outcome

A restore treats the deleted records of a moved type as it treats those of every other: the preview counts and names them,
the staff member decides, and what stays deleted is deleted again where the records live. Today
`packages/server-admin/src/restore/deleted.ts` (it came with the fourth merge) asks the shared table alone: a person's
deletion in a moved type would come back unasked, and the write on a row left behind would end the whole swap.

## Gate note (`docs/DECISIONS.md`, "TS10B plan, 29 December 2026")

The gate runs this step's own checks, `node tools/verify.mjs --only typecheck`, `lint` and `check`, and the complete test
suites of every package this step changed, with the isolation suites. You make no full `pnpm verify` (5,392 s here
on 29 December); TS10BS35 does. Each step still needs one green full run on its commit (board order 1031): the session sees to
it, and GitHub's green run on the track's own draft pull request counts. Last, when all else under "Done when" passes, run

    node autobuild/steps/ts10b-suites.mjs TS10BS28b

in the background with `timeout` 7200000, then wait. It finds the folders itself and leaves a proof under `.tmp/`; the gate
takes that proof while the code is the very same, so change no code after it. A test that fails: fix the cause when it is
yours; run a file you did not touch alone, and when it passes alone, name it in the report and run the command again.
`pg_ctlcluster 16 main start` before any database command; leave no process of yours running. **A reviewer** who changed
something runs this step's tests and the three `--only` commands; the gate then runs the suites on the changed code.

## Read

- `packages/server-admin/src/restore/deleted.ts` (whole) and its calls in `count.ts` (`deletedStep`, `typedTable`, the cursor),
  `swap.ts` (`prepare`, `swapChange`) and `engine.ts` (`finishingPhase`)
- `packages/server-admin/src/restore/moved-types.ts` (TS10BS28: which types moved, their tables, the look behind the lock)
- `packages/records/src/store/written.ts` (`recordTables`: the tables of the running transaction, each with the types whose rows
  there are none), `packages/server-admin/src/restore/intake.ts` (it uses that)
- `packages/server-admin/test/restore/{kept-with,kept-again,after-restore}.test.ts`, `swap-support.ts`, `scratch.ts` beside them;
  `packages/server-admin/test/restore/moved-types.test.ts` (TS10BS28: how a moved type gets into a scratch layout)
- F12-6, F12-18, F12-20, F12-23, F12-24 and F12-25 in `docs/DECISIONS.md`
- `packages/db/migrations/tenant/3302_record_type_moves_guard.sql`: the head comment (what is refused in `moved`)

## Owns

- `packages/server-admin/src/restore/{deleted,count,swap,moved-types}.ts`; `engine.ts` only for the call in the finishing phase
- `packages/server-admin/test/restore/moved-deleted.test.ts` (new)
- `docs/DECISIONS.md`: lines `- TS10BSnn: ...` at the end of the section of track TS10B

## Do not change

- Migrations; `docs/contracts/**` and frozen test files; `packages/records/src/**`
- What `main` decided about deleted records (the F12 lines), the shape of `report.deleted` and of the start's choice, and every
  existing case in `packages/server-admin/test/restore`

## Interfaces

**Existing code.** `recordTables()` and the list of `moved-types.ts` say where records are; no second list of tables, and a
table's name comes from the tenant's own placement alone. No package search.

- Every place of `deleted.ts` that takes `RecordTable` asks all tables the tenant's records stand in: the table of its
  layout **without** the rows of the types that moved, and the generated table of each `moved` type. These are
  `countDeleted`, `countTaken` and `filesNotNamed` (a file on a deleted record), `deletionsSince`, `detailsOf`,
  `knownDeletions`, `rulesUnderWay`, `checkLaterLevels`, `keepDeleted` and `dropDeletedIndex`. The typed tables (`rt_invoice`
  and its like) stay out as today.
- The preview goes on in pages with a cursor that a stop can resume; which table a page belongs to is in the cursor. The
  snapshot has the same tables: a placement that differs has refused the run before (TS10BS28).
- A generated table has no `data`: `detailsOf` reads the links of a deleted record from `r.data`. There a value is in the live column of
  its field, else in `extra` (a field without a column, one that is `filling`, one that took a type of another kind since its column
  was made: TS10BS23, TS10BS24). Read it as the store does, never from one of the two places alone.
- `mark` (`xmin`) is compared only within one table.
- `keepDeleted` writes `deleted_at` in the table where the record lives, never on a row left behind, and tells the types of the
  records so that links, unique keys, search rows, files and history go as today. It runs before
  `records.versions.raise`, so the row gets its new version with the others.
- `dropDeletedIndex`: a moved type has no entries of use in `tenant.record_index_v2`; its columns and their indexes
  answer for a deleted record as after every delete. What lies there of a moved type is the cleaning's (TS10BS24).
- Under the lock the work grows with the number of deletions only (F12-25): no read of a whole type there, moved or not.

Tests in a scratch layout of their own, as in TS10BS28. Titles starting as written: "a record of a moved type deleted since the
moment is counted and named, a changed one is counted, and the start asks for a decision"; "a deleted record of a moved type
that stays deleted is deleted again in its own table, without links, unique keys, search row and files"; "one that comes back is
live in its own table"; "a record of a moved type deleted after the preview stays deleted without a question"; "a delete
rule is followed from a moved type to an ordinary one and back"; "a file taken off a live record of a moved type is named, one
of its deleted record is not"; "the rows a move left behind are neither counted nor written"; "the preview of a moved type is
resumed after a stop between two tables".

**Tests on record rows also run in `pnpm test:moved`** (TS10BS18; `docs/HOWTO.md`), where the sample json type of every test
tenant is in a generated table already. A test that names a record table takes it from `testRecordTable(typeId)` or
`recordTablesOf(db, typeId)`, a value from `testFieldText`, the json column from `testJsonColumn`; a test about the record index or
the shared table itself makes its tenant with `placement: 'shared'`, one line of comment saying why. A new file that lists the tables
of schema `tenant` leaves out those of other files (`OWN_TABLES` of `packages/server/test/isolation/own-tables.ts`). Many rows at once:
`insertRawRecords`, which follows the placement too.

## Done when

- `pnpm test packages/server-admin/test/restore` passes with every title above, the older cases unchanged
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `node
  autobuild/steps/ts10b-suites.mjs TS10BS28b` exits 0

## Out of scope

- The guard, the versions and the export (TS10BS28); the jobs (TS10BS26, TS10BS27).
- Screens (part 59, tracks TUI20 and TUI24): no change under `apps/` or `e2e/`, no new browser test; no limit raised, no
  test or check made weaker or skipped.

## For the reviewer

Search `packages/server-admin/src` for every other SQL text that names a record table. Can a deletion of a moved type get
past the preview, the start and the swap without anybody being asked? Take the choice of a table out in one place at a time
and see a case fail; undo it.

## A refused command (chain F, 31 December 2026)

When the permission control refuses a command, do not make the same change by another way, not even when it looks harmless. Leave it out and go
on with what does not need it; when the step cannot be done without it, stop with `STATUS: BLOCKED`. Name the refused command and the reason given in
the report. The session decides.
