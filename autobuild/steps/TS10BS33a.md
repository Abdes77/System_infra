# TS10BS33a · staff prepare, confirm, cancel and retry a move through their procedures, and the jobs answer

**When:** after the fifth merge of `main` (`1853c52e2b`, `autobuild/reports/TS10B.merge5.md`): TS10A and TS10S are in this
branch. If `autobuild/archive/TS10A` or `autobuild/archive/TS10S` is missing, change nothing and report `STATUS: BLOCKED`.
Migrations 3300, 3301 and 3310 never change.

## Outcome

What the steps before proved with requests written by SQL holds with the real staff procedures of TS10S: a click is
answered by the tenant's jobs, and the staff list shows every state of a move, also of one that was refused or taken
back before it began. What the merge brought is checked against this track's rules.

## Gate note (`docs/DECISIONS.md`, "TS10B plan, 29 December 2026")

The gate runs this step's own checks, `node tools/verify.mjs --only typecheck`, `lint` and `check`, and the complete test
suites of every package this step changed, with the isolation suites. You make no full `pnpm verify` (5,392 s here
on 29 December); TS10BS35 does. Each step still needs one green full run on its commit (board order 1031): the session sees to
it, and GitHub's green run on the track's own draft pull request counts. Last, when all else under "Done when" passes, run

    node autobuild/steps/ts10b-suites.mjs TS10BS33a

in the background with `timeout` 7200000, then wait. It finds the folders itself and leaves a proof under `.tmp/`; the gate
takes that proof while the code is the very same, so change no code after it. A test that fails: fix the cause when it is
yours; run a file you did not touch alone, and when it passes alone, name it in the report and run the command again.
`pg_ctlcluster 16 main start` before any database command; leave no process of yours running. **A reviewer** who changed
something runs this step's tests and the three `--only` commands; the gate then runs the suites on the changed code.

## Read

- `packages/server-admin/src/procedures/record-type-moves.ts`,
  `packages/server-admin/src/record-type-moves/{rules,store}.ts`; in `docs/DECISIONS.md` the line starting `-
  TS10SS04, interface for TS10B:` and the section of track TS10S
- `packages/server-admin/test/record-type-moves/procedures.test.ts`, `packages/server-admin/src/testing.ts` (a staff
  app with a session)
- `packages/server/src/jobs/record-type-moves-{watch,run}.ts`;
  `packages/server/test/background/record-type-moves-{support,e2e.test}.ts` (`staffRequest`, the form of the whole
  move)
- `packages/records/src/move/{decide,clean}.ts`; `packages/db/src/generated/mirror.ts` (`reportPlacements`)
- `autobuild/reports/TS10BS33.md`, "Plan changes needed:"; `autobuild/reports/TS10B.merge4.md` and `TS10Bmerge4.review.md`

## Owns

- `packages/server-admin/test/record-type-moves/moves-e2e.test.ts`, `moves-support.ts` (new)
- the source files of this track (`packages/records/src/move/**`, `packages/server/src/jobs/record-type-moves-*.ts`,
  `packages/db/src/generated/mirror.ts`) for a seam that does not fit, each named in the report with the case that
  shows it: TS10BS34 reads them
- `docs/DECISIONS.md`: lines `- TS10BSnn: ...` at the end of the section of track TS10B

## Do not change

- The code, contract and tests of TS10S: a defect there is a line in the report and in `autobuild/FINDINGS.md` only if
  the orchestrator says so
- `tools/accept/**`: the list is `main`'s, and the gate compares it (board order 764, 3)
- Migrations; `docs/contracts/**`; frozen test files; `packages/server` never imports `packages/server-admin`

## Interfaces

**First: what the merges brought.** TS10S came with the fourth merge (`bb55015c0`), which `autobuild/reports/TS10B.merge4.md`
deals with: its list of new readers and writers was given to the steps before this one. Go through that list once and say per
line where it was done. Do the same with the lists of the fifth (`1853c52e2b`, `autobuild/reports/TS10B.merge5.md`), the sixth (`TS10B.merge6.md`), the seventh (`TS10B.merge7.md`) and the eighth (`TS10B.merge8.md`). Then every merge since (`git log --first-parent --merges --oneline 1853c52e2b..HEAD`): the difference is
`git diff <merge>^1 <merge>`; without one, say so. `ls packages/db/migrations/*/33*` shows 3300, 3301, 3302 and 3310;
`pnpm install`, `pnpm db:migrate`, `--target test` and
`--target moved --no-generated` exit 0. Then look in the difference the merge brought for: a new caller that writes
records or names a record table in SQL without `tableOf` or `refuseWhileMoving`; code that takes its tables from the
catalog, and so meets `rt_m_` tables; a new table of schema `tenant` that `rule_of_restore` must know
(`packages/db/test/restore/rule.test.ts` says so; it happened with `country_pack_entities`, and 3813 is the pattern,
3815 the last file that makes the function: under `Plan changes needed:`, since this step writes no migration); a
skipped test that `KNOWN_SKIPS` of `autobuild/steps/ts10b-tests.mjs` does not have, in a folder the checks of the
steps to come run; a clause of a frozen document both sides changed without a merge record line; a new table with a
column `version` or a new caller of `LOCK_WRITERS` (`packages/server-admin/src/restore/versions.ts`). Repair what is
this track's; the rest goes under `Plan changes needed:`.

**The test**, on `moved`, in `packages/server-admin`, which may use `@erp/server`, `@erp/jobs` and `@erp/records`. A
tenant with a json type of 30,000 records seeded with one `insert ... select`; `TYPE_MOVE_FLAG_AT=1000000`, so that
only staff start a move; the other cases use small types with `TYPE_MOVE_STAFF_MIN` lowered; the file stays under 120
s. The procedures are called through the staff app as `owner`, but for the case about `support`. The jobs run as
`TS10BS29` runs them; a function its support file has and this one needs is used the same way, not changed.

**Tests on record rows also run in `pnpm test:moved`** (TS10BS18; `docs/HOWTO.md`), where the sample json type of every test
tenant is in a generated table already. A test that names a record table takes it from `testRecordTable(typeId)` or
`recordTablesOf(db, typeId)`, a value from `testFieldText`, the json column from `testJsonColumn`; a test about the record index or
the shared table itself makes its tenant with `placement: 'shared'`, one line of comment saying why. A new file that lists the tables
of schema `tenant` leaves out those of other files (`OWN_TABLES` of `packages/server/test/isolation/own-tables.ts`). Many rows at once:
`insertRawRecords`, which follows the placement too.

**The database of these tests.** A test that plans, makes or moves a generated table runs on the local target `moved`,
never on `test`: the frozen catalog tests read every table there, and a row with `ddl_pending` left in `erp_test`
would make the next `pnpm db:migrate --target test` create its table. Use the helpers of
`packages/db/test/generated/support.ts` (`ensureMoved`, `movedEnv`, `movedTenant`, `asMovedTenant`, `seedPlanned`,
`dropGeneratedTables`, `deleteMovedRows`, `deleteMovedTenants`); pass your own `tenantIds` to
`applyGeneratedMigrations`; purge what you made in `afterAll`. These helpers open raw connections. `getTenantDb`,
`commitChange`, `createRecordStore` and the queue read only the process environment, so a test that uses them imports
a support file that sets `process.env` from `localDbEnv('moved')` at import (`packages/records/test/move/support.ts`,
made by TS10BS14a); such a file never also uses `test`.

A new case that builds an index concurrently beside other test files uses its own scratch database, as
`packages/db/test/generated/again.test.ts` does since the review of TS10BS12: on the shared `moved` such a build and
an open transaction of another file wait for each other.

Titles starting as written:

- "staff prepare, confirm and the type moves, and the list shows every state": `prepare`; the watch;
  `applyGeneratedMigrations`; the mover, with the phase again for the vacuum; `confirm`; `moved`. After each stage
  `recordTypeMoves.list` gives the state, the counts and no label of the tenant;
- "a request taken back before the job looked leaves the row cancelled, with and without a placement": the row must
  not stay `requested` for ever, also in a tenant that is not `split`;
- "a request for an unknown or a small type is refused with its code, and may be made again";
- "a cancel during the copy ends cancelled, and prepare starts it anew": the second `prepare` is newer than the answer
  and is planned, the kept table is used again, and it reaches `ready` though the row may still hold the old cancel and
  confirmation (the case holds whether or not TS10S clears them);
- "a refused type asked again at the cap is listed as flagged with table_cap";
- "a retry of a failed move ends moved": a value that does not fit is repaired between the two;
- "a click that comes too late changes nothing": `cancel` in `switching` and `moved`, by TS10S's rules a refusal, and
  the job, given the same request by SQL, does nothing either;
- "support sees it and changes nothing";
- "the settings stop new tables and the automatic switch": `settingsSet` with a cap of 1 and `autoSwitch` off while
  two types wait.

A test that fails for a reason in the product is a finding: repair it at its cause in this track's files, with the
smallest case in the step's own test file. The report has `Plan changes needed:`.

## Done when

- `pnpm test packages/server-admin/test/record-type-moves packages/server/test/background packages/records/test/move`
  passes with every title above
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `pnpm test:moved` exit 0 on the merged tree
- the report has the sections `What the merge brought:` and `Plan changes needed:`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `node
  autobuild/steps/ts10b-suites.mjs TS10BS33a` exits 0

## Out of scope

- The staff page and any screen (`autobuild/UI_DEFERRED.md`).
- Screens (part 59, tracks TUI20 and TUI24): no change under `apps/` or `e2e/`, no new browser test; no limit raised, no
  test or check made weaker or skipped.

## For the reviewer

Go through each pair of a staff procedure and a state of the move: which row does staff see afterwards, and can it
stay as it is for ever? Check that the search in the merged code really looked at every new writer of records since
the merge, and that a repair in the engine did not weaken a case of an earlier step.

## A refused command (chain F, 31 December 2026)

When the permission control refuses a command, do not make the same change by another way, not even when it looks harmless. Leave it out and go
on with what does not need it; when the step cannot be done without it, stop with `STATUS: BLOCKED`. Name the refused command and the reason given in
the report. The session decides.
