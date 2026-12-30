# TS6DS14 · Harden: the move from end to end

Group 2.

## Outcome

One pass over everything a move can do to a tenant's data, by someone who looks for what the steps did not think
of. Every finding is repaired with a test, or written down with its reason (Q30.52 to Q30.57, Q30.63).

- Every case of design 5.4 is present and passes (the table in `autobuild/reports/TS6DS12.md`); what the track's
  review reports left open is closed (`grep -n "open\|not fixed\|Findings" autobuild/reports/TS6DS*.review.md`).
- **Build the refusal of a move to a region another deployment serves** (review of the merge of 18e051dd6, finding 2). It must be in
  before the track goes to main: after such a move the workspace answers 404, the move does not end, payment events are dropped, and
  staff can neither delete, export nor restore the tenant. The rule, in `crossRegionRefusal` (`packages/db/src/move-rules.ts`):
  `cross_region` when `servingRegion(from) !== servingRegion(to)` (`packages/db/src/regions.ts`) and no hook has `crossRegion`, with
  or without files. Between two regions of one deployment (`na`, `ca`) the rule stays as built: refused with files only.
  - It holds at the schedule (`moveProblems`: `moves.schedule`, `pnpm db:move schedule` and `drain`), at the preflight and in the
    window (`copy/hooks.ts`). Files are looked for only where they decide: `moves.schedule` opens no tenant, and writes no
    `staff_access.move`, for a move that is refused anyway.
  - Tests: `packages/db/test/copy/hooks.test.ts` (lines 102 to 109; the last case of the file, whose move from `eu` to `ca` is refused
    now; its aim, region and order of the hooks, is kept by a move from `na` to `ca`), `packages/db/test/copy/schedule.test.ts` (178),
    `packages/server-admin/test/moves.test.ts` (402, 430) and `tenant-access/logged.test.ts` (the database `ABROAD`): the cases on the
    look into the tenant go on with two regions of one deployment. Every assertion on the files stays; new ones: without files
    refused at each of the three places, allowed with a hook, `na` to `ca` without files allowed.
  - It narrows Q30.58 and part 30, 2.21: one decision line says so, and that the hook of part 31, 2.31 (TS7F) lifts it.
- Look for, and prove or repair:
  - a transaction of the engine that sends a statement before the tenant is set; replica mode outside
    `writeTenant`; a statement built from table data or from an operator's words
  - every writer that passes `hosting.enter` by: owner functions called as `erp_admin` (restore, purge),
    migrator tools (`db:storage`, `feed:reset`, `db:logs`, `db:online`), the daily `db:parts`: what each does to
    a tenant in `copying`, `read_only`, `switching` and `switched`, in a table in the report
  - each row of the state table in `autobuild/steps/TS6DS07b.md` against the code, with the platform database,
    the source and the target failing one at a time
  - two operators, two moves on one pair of databases, a move and `pnpm db:migrate`, a new release between copy
    and window
  - a target whose credential changes, a registry row set to `disabled` during the copy, a table added by a
    migration while the copy runs, workers that stop serving the target
  - what a stale process reads between the platform's update and the source's `moved`
  - deletion, export, restore and archive beside a move, also through main's newer ways: `staffTenantDb` (refused
    while a deletion has begun, `deletionRunning`), a deletion past its line beside a move (`beginRemoval`,
    `openOperations`, `letWrite` of `copy/window.ts`: a window given up never opens such a tenant) and the experiments part of the fleet tick (`experiments/walk.ts`);
    every platform transaction that names a tenant takes the tenant's row first (`tenant-lock.ts`); every cursor that
    keeps a database id or an address
  - a deletion that waits for refunds and then for a move, or for both; a closed tenant's jobs that `settles` and its payment
    events in a window and after the switch (`settlesNow`, `overtaken` in `packages/jobs/src/run.ts`)
  - a one-time outside effect whose record a move refuses: the refresh of a connection's OAuth token (the vendor
    rotates it; `connectors/oauth/{refresh,callback,store}.ts`, `ensureRefreshLease`), a payment call, a mail without a key
  - **shared screens in a window** (review of the merge of 18e051dd6, finding 4): `screens.sharedGet` shows the screen and loses the note of
    the opening (`noteOpening`, `procedures/screens-shared.ts`), so the audit row "opened" of that day can be missing, where
    `records.exportCsv` answers `TENANT_MOVING`. An audit row must not be missing (REQUIREMENTS section 9): settle it, with a case. The
    mails of a copy claim their recipient before they send: prove that a window repeats none
  - the notices of moves by region (TS6DS12): the repair holds, also with a move between `na` and `ca`
  - a pool that ends under a worker's transaction of 30 s (TS6A-F3; `endPool` of `tenant-db.ts` now gives it its own
    limit); a source or target that sleeps (`MoveDeps.databaseAsleep`); a reporting copy that comes back after hours; a switch to the standby while a move is open (`tools/standby/switch.mjs`)
  - that switch while a tenant is **in its window**: `feed:reset -- --all` raises every other tenant and exits 1, so
    stage `after` stops and `health` has not run. Decided: this stays, no code change; the operator ends the move
    and runs `--resume` (TS6DS16 writes it down). Prove with a test that this way ends: a move found in `read_only`
    whose saved horizon comes from another server (one above and one below the current transaction number) and
    whose epoch nobody raised: `runMove` ends `switched` with both sides equal and the epoch raised, or gives up
    to `ready`, and `feed:reset -- --all` then exits 0
  - the lock of TS6DS06d: every way into `copying` and `read_only` goes through `setState` (no other update of
    `tenant_moves.state` in `packages/**` and `tools/**`, except `scheduled` and staff's own)
- **The four findings of T11F are in main** (merge of 24 December 2026). One look each that they still hold, a line each
  in the report: `sourceOf` (`lifecycle/branch.ts`) takes a branch only when the environment names the database;
  `logLink` (`procedures/lifecycle.ts`) before `exportLink` and `archiveLink`; `purgeTenantBatch` in `DIRECT` and
  `OPENER` of `logged.test.ts`; `unreachedArchiveRuns` and its line of `pnpm db:parts`.
- Proofs take id order or direct sums, no pages sorted by a time. `platform.tenant_moves` stays in the fingerprint of K1.
- `docs/THREAT_MODEL.md`: lines for the move (assets, threats, the protection and its test), added only.
- Look at the open notes of TS6DS07e (its report, findings 2 and 3; its review): a scheduled job without `loop` leaves one
  waiting job per interval of a window. Measure how many runs of the mail poll follow a window of 5 minutes, and whether a
  repeated run does harm; repair only what does. `import-schedules/fire.ts` line 290 lets only `TenantBusyError` through on
  a job's last attempt, not a hosting refusal.
- **From TS6DS08b and its review** (autobuild/reports/TS6DS08b.md, .review.md). Open: a new time given while the runner opens the window comes too late (the repair belongs in the
  engine). Reproduce it first; repair it if a window can open at a time nobody asked for any more.
- **From the review of TS6DS10c, to be settled here** (`autobuild/reports/TS6DS10c.review.md`, "Left open"): when a window opens between the
  question whether the tenant's database takes writes and the library's own change of a member or an invitation, the change stays
  without its audit row, and the answer is `TENANT_MOVING` although it was made (`members.invite`, `members.revokeInvitation`,
  leaving, single sign-on, the directory feed). An audit row must not be missing (REQUIREMENTS section 9): reproduce it, repair it by
  its cause (for example the shared hosting lock held over the change), or say in the report why it cannot be done here and who does.

- **From TS6DS11d and its review** (`autobuild/reports/TS6DS11d.md`, "What is not closed" and "For the reviewer"; `TS6DS11d.review.md`, "Left as
  it is"). The proofs of "archive beside a move" are in `packages/db/test/copy/archive-beside-move.test.ts`: look for what they do not
  hold. No state of a move is written there, so the point on `setState` above stays as it is. For each open point: repair it with a case,
  or say in the report why it stays; no row may be lost or deleted twice in any of them.
  - Two ways in which a run still ends `failed` `unexpected_rows` and is run again by hand (`--retry-archive`): a tenant without a move
    when the slice looks, whose whole move goes through to its cleaning while that tenant is copied; and a cleaning of a tenant the run does not
    name that ends between the count of the drop and its second look at the moves (`archive-drop.ts`).
  - Two moves given up towards each other, each with a run of its target that names its tenant, would wait for each other without an end.
    `archived_month` at the start of a move is all that excludes it (`copy/preflight.ts`): try to get past it (a run made or put back by
    `--retry-archive` between the preflight and the copy, a move that goes on after an abort of the runner).
  - A run that ended beside a switched move leaves the month in the retained file and in the target's live table until the target's own run.
    When the tenant is deleted before that, the month is in the archive's and in the deletion's file: prove that none is missing and that both
    files are kept and removed by their own rules.
  - A run that a move waits for is held as long as another move of its database, before its switch, needs a person. Prove that it goes on
    when that move is ended, and that staff see both moves.
  - `database_move_failed` is critical for `archive_run_open` at once, though that wait ends by itself. Decided: it stays as built, the
    runbook says what to do (TS6DS16).

**The `@settle` loop** (`autobuild/reports/TS6D-merge-main-5.review.md`, finding 2; `-6.review.md`, finding 8). A job `@settle` of a tenant whose
deletion failed past its line is queued again every 30 s without an end: `waitOf` (`packages/jobs/src/run.ts`) takes the mark for a
move's window, and `overtaken`, which now ends this for jobs that `settles`, knows only jobs with a definition. End it there
too, with a case; a `@settle` in a real window still waits.

## Read

- `docs/design/part-30.md` 2.16 to 2.23 and 5.4; `docs/THREAT_MODEL.md` (the lines of TS6A)
- `packages/db/src/copy/**`, `packages/db/src/move-{rules,schedule,guard}.ts`, `packages/db/src/regions.ts`, `packages/db/src/online.ts`,
  `tools/db/{move,setup,ensure}.mjs`, `packages/jobs/src/run.ts` (`runJob`)
- `packages/server/src/hosting/**`, `packages/server/src/procedures/screens-shared.ts`, `packages/server/src/share/store.ts`, `packages/server-admin/src/procedures/{moves,delete}.ts`,
  `packages/server-admin/src/databases/**`, `packages/server-admin/src/{tenant-access,tenant-lock}.ts`,
  `packages/server-admin/src/experiments/walk.ts`, `packages/server-admin/src/lifecycle/{delete,archive}.ts`,
  `packages/server-admin/src/restore/{engine,replay}.ts`, `packages/server-admin/src/lifecycle/{export,branch}.ts`,
  `packages/db/src/{archive-drop,archive-moves,snapshot}.ts`, `packages/db/test/copy/archive-beside-move.test.ts`

## Owns

- repairs in the code named under "Read", with cases in this track's tests; `docs/THREAT_MODEL.md` and
  `docs/DECISIONS.md` (added lines)

## Do not change

- Applied migrations (a repair is a new file `303<n>_…`), frozen files without a record line, KPI targets,
  existing isolation cases.

## Done when

- `pnpm test packages/db/test/copy packages/db/test/hosting tools/db/test/move.test.ts packages/jobs
  packages/server/test/hosting packages/server/test/isolation/hosting-move.test.ts
  packages/server-admin/test/moves.test.ts packages/server-admin/test/databases
  packages/server-admin/test/lifecycle/beside-move.test.ts
  packages/server-admin/test/experiments/tick.test.ts packages/server-admin/test/tenant-access packages/server/test/share
  packages/server/test/regions packages/server-admin/test/lifecycle/archive.test.ts` passes; `pnpm kpi:k1 --gate` exits 0
- `pnpm kpi:move --gate --log` at full size exited 0 when this step changed `packages/db/src/copy` (the gate
  checks it); else the reading of TS6DS13c (its report `TS6DS13b.md`) stands and the report says so
- `node tools/checks/frozen.mjs` and `node tools/checks/frozen.mjs --reviewed` exit 0 (the second is red in a shallow
  clone, which lacks old merge commits: `git fetch --unshallow origin` first)
- a move from `eu` to a database of region `na` or `ca`, by a tenant without files, is refused `cross_region` at the schedule, at the
  preflight and in the window, with nothing written to the target
- the report has a line per point above: what was tried, what was found, the test
- typecheck, lint and check pass, and the report has the line `Verify: exit 0` (added by the coordinator)

## Out of scope

- New features; documents other than the threat model (TS6DS16).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records' | 'settles'` of `defineJob` (check `job-account`).
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server/test/assistant-files/readers.test.ts` (2 s), `server-admin/test/restore/import-schedules.test.ts` (A10),
  `server/test/isolation/schedule.test.ts` (TSCH2 attack 13).
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- **Builder**: after your last change run typecheck, lint, check and the step's own tests, each exit 0, and report each with its
  exit code. The full verify is NOT run or awaited by you: the coordinator runs it once on your final tree (all parts of
  `tools/verify.mjs` with the eight test shards here, or every job green on GitHub on the track's draft pull request) and adds the
  line `Verify: exit 0` to your report. So write `STATUS: DONE` with your own results, and never the line `Verify: exit 0`. No
  test, check, limit or timeout is loosened, skipped or retried to get there.
- **Builder and reviewer, before the report: the tests that hold reviewed lists** (exports, gates, texts, tables, checks). The full
  verify was once red for one of them after 50 minutes. `pnpm test packages/db/test/write-path packages/db/test/contract
  packages/server-admin/test/coverage.test.ts packages/i18n tools/checks tools/test` exits 0, in one run with the others of this kind
  that the step's files touch (here also `packages/server-admin/test/{gate,fleet,databases} packages/server-admin/test/lifecycle/alert-rules.test.ts
  packages/server-admin/test/tenant-access/logged.test.ts packages/api-contract-admin/test/contract.test.ts`). A list
  takes a new entry only after it was read for what the list guards.
- Since TS6DS11b the independent review runs BEFORE the coordinator's full verify, which runs once, on the reviewed code.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** never runs or awaits a full verify. Who changed nothing outside `autobuild/` writes the line `No changes needed.`
  alone on its line, then what was checked. Who changed something runs typecheck, lint, check and the tests of what changed, and
  says that the coordinator runs the full verify and adds `Verify: exit 0`. The gate looks for one of the two lines.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24), as configured pages made of blocks (`autobuild/RULES.md`, rule 17).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.

## For the reviewer

Fable, high: the independent review of this track's change to tenant isolation, required before the merge. Spend
the time on what no Fable review has read, or what changed since one did:
- the engine, `packages/db/src/copy/**`, in the order a move runs: tenant set on every transaction; replica mode
  only in the target's writes; no statement built from table data; the replay of generated tables; lock
  protocol; switch; cleaning and abort, and on which connection each delete runs. The window, the switch, `purge.ts`
  and `clean.ts` had their own Fable reviews (TS6DS07b, 07c, 07d, 11d): read what calls them and what changed since
  (08b, 09, 13c with its brief 13b, and this step repair here), and in full where that review ran on Opus;
- **deletion, export, restore and archive beside a move**, what changed since the Fable reviews of TS6DS11b and 11d:
  `lifecycle/{delete,export,branch,archive}.ts`, `procedures/delete.ts`, `restore/**` with `moved_since` in
  `replay.ts`, `snapshot.ts`, `archive-drop.ts`, `archive-moves.ts` and `archived_month` in `copy/preflight.ts`; **the resolution of the merge** in export, deletion and purge: `git
  show --remerge-diff d675b8be1 -- packages/db/src/purge.ts packages/db/src/index.ts packages/server-admin/src
  packages/server-admin/test` (needs the full clone), and the same for every later merge of main (`git log --merges
  --grep '^TS6D: merge main'`; `autobuild/reports/TS6D-merge-main-5.md` and `-6.md` name what to look at); **jobs**: `runJob` in `packages/jobs/src/run.ts`; `packages/db/src/online.ts` and the other
  owner tools;
- **who holds what**: `tools/db/setup.mjs` and `ensure.mjs` give `erp_migrator` two new rights, `SET` on
  `session_replication_role` and membership of `pg_read_all_stats` (it can read the text of every role's running
  statements): right for this role, for no other, and what the hosted databases get;
- **the refusal of a move to another serving region**: no way into a window goes around it (`run --now`, `drain`, a resumed run);
- the client functions, the notice, sign-in and the staff path only as far as they changed since their own Fable
  reviews: `git diff <commit "TS6DS01b: review", "TS6DS10b: review", "TS6DS10c: review", "TS6DS11a: review">..HEAD
  -- <their files>`, SSO and SCIM included; in full where that review ran on Opus.

Then try to break the claims of the builder's table. **If the account's Fable usage is 70 % or more**, an Opus
high review that saw none of the work covers exactly this list, and the orchestrator adds the line to
`autobuild/FABLE_OWED.md`.
