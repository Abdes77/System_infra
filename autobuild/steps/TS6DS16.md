# TS6DS16 · Documents

Group 2, the last step.

## Outcome

Who runs or extends the product finds how a move works and what to do when one goes wrong (Q30.65). Every
statement comes from the code as built, not from the design. Lines and sections are added; nothing another track
wrote is rewritten.

- `docs/ARCHITECTURE.md`, a section "Moving a tenant (track TS6D)": policies, rounds, window, verification, the
  order of the switch, cleaning and its purge, abort, hooks, generated tables, what jobs and requests get in the
  window (the tables of `autobuild/steps/TS6DS10c.md` and `TS6DS07e.md`), who may call what (`@erp/db/copy` for
  tools only). Section 3 already has the paragraphs on `platform.tenant_moves`, the three functions, the end of a move,
  sleep and the notice: keep them, point to them, repeat nothing. Section 15: a line for migration `3030`.
- `docs/HOWTO.md`: "Give a new tenant table its move policy" (which policy, the `since` columns, how to run the test),
  with a pointer to it from "Add a tenant table" (line 1459); "Change a tenant's hosting state" in one sentence (only
  through `setHosting`, the lock first); the command in "Commands".
- `docs/RUNBOOK.md`, four sections with exact commands:
  - "Move a tenant": first where a tenant may go: to a database in a region its own deployment serves (`eu` alone; `na` and `ca`
    together), else the move is refused `cross_region`, with or without files, until the hook of TS7F is there; between `na` and `ca`
    only without stored files (as TS6DS14 built it; point to "Open the North American region"). Then before the first one (the two grants, a worker that serves the target: by the sealed `dispatch` credential or by
    `DISPATCH_TENANT_DATABASE_URL_<ID>`, for a hosted database only the variable (TS6C-L2-1); a target that sleeps counts
    as served: point to "A dedicated database is asleep"; credentials with a direct migrator URL, the client and admin URLs, and
    `REPORTING_TENANT_DATABASE_URL_<ID>` where the target has a reporting copy), schedule, plan, watch, the notice,
    after;
  - "A move failed its check" : each `error` code of the engine, what it means, what to do; a tenant left read-only
    and how to see it (the alert `runner_gone`; `route_differs` and `not_hosted`, which only a person ends); a missed
    window; a waiting deletion or archive run (one sentence also in "Automatic deletion of closed tenants, and how to
    hold it": a deletion can wait for a move, `progress.waiting` `move_open`); a cleaning that stopped with a `MoveSafetyError` code (nothing was
    deleted; what to compare); `tool_running` (an owner tool writes the tenant: it is tried again by itself);
  - "Drain a database": the spread, how many per hour (the expected window and one move at a time), what is left
    over;
  - "Give the platform database its own project" as design 2.24, with `pnpm db:databases` where track TS6B's
    `db:create` is not there yet.
- `docs/RUNBOOK.md`, "Switch to the standby (lost region)", an indented point added below step 5: **the switch
  stops in the stage `after` because a tenant is in the window of a move** (`feed:reset` names the tenant and the
  move). Everything else already runs on the new primaries and every other tenant's epoch is raised; that tenant
  can read and not save. With the new addresses in the migrator's variables (the old ones name the lost primary):
  `pnpm db:move run --id <move>`, which finishes the window or gives it up, then the same switch command with
  `--resume`: it repeats the stage (safe) and goes on to `health`. When the move cannot end, because its other
  database is gone too: `--resume` with `STANDBY_AFTER_SWITCH=jobs:rebuild`, so that the health check runs, and
  `pnpm feed:reset -- --tenant <id>` when that move has ended. Never set the move's state by hand.
- In "Move a tenant": one round and one purge hold about 775 locks at once (each tenant table with its indexes and dated parts; review of
  TS6DS11a), of about 6,400 a cluster gives with the default settings: what to look at before several moves run in one cluster.
- In "Move a tenant": `--notice-hours 0` is announced as well when the window is still ahead; `run --now` may then
  begin before the time people were told.
- In "Move a tenant", under "after": **stored totals**. A tenant with `totals.rollups` keeps its definitions; their data
  is not copied and the epoch is raised, so its totals are computed live, right but slower (some minutes for a very
  large tenant), until `totals.sync` has built each again. It runs by itself, needs a job worker that serves the target,
  and is watched as the section on stored totals says; nothing is to be done.
- `docs/HUMAN_TODO.md`: the lines of design section 8 for replica mode, long commands and the platform's own
  project, and `grant pg_read_all_stats to erp_migrator;` on each hosted database (the throttle; a move is
  refused without it), with ids `TS6D-<n>`; nothing `docs/ACCOUNTS.md` already gives.
- `docs/BUILD_REPORT.md`: `## Final build, track TS6D` in the form of the newest track's section: steps, the KPI
  rows of `autobuild/reports/TS6DS15a.md`, frozen clauses changed (tenancy §3 and §8), what is not verified (no
  hosted database, no live grant), screens deferred.
- `docs/KPI_LOG.md` already has the KDB rows (the commands wrote them): check, add nothing.
- `autobuild/FINDINGS.md`, two lines at the end: `packages/server-admin/test/plans/billing-policies.test.ts` ("edits
  default with the values it has …") failed once on 24 December 2026 beside another file's plan; repaired in main since
  (keeper repairs 2, order 343). And:
  `packages/server-admin/test/restore/swap.test.ts:843` ("T06AS04b: writes one feed.all subject row …") failed once in
  a large parallel run on 23 December 2026 and passed 3 of 3 alone; not repaired.
- The report carries for the orchestrator: the `UI_DEFERRED:` rows of TS6DS10b and TS6DS11a
  (`autobuild/UI_DEFERRED.md` names old step ids: its row TS6DS11 is now TS6DS10b, its row TS6DS13 is TS6DS11a; no new
  row: TUI24 and TUI20 build them);
  what part 31 (TS7B) and TS6E may now rely on (`registerMoveHook`, `copyTenant`, `verifyAndRepair`,
  `openCopySide`, `setHosting`); and for TS10B: a tenant move is refused while a type is `copying`, `switching`,
  `reverting` or a column `filling`, generated migrations of a moving tenant wait, and its jobs should not start a
  copy while the tenant has an open move.
- Runbook, for operators (finding TS6C-L2-1, order 615): until the repair is in main nobody seals a `dispatch` credential
  (`set-credential`) for a hosted database. "A dedicated database is asleep" and `docs/HOWTO.md` say it already: keep it
  there, and "Move a tenant" points to it.
- **From TS6DS08b and its review** (autobuild/reports/TS6DS08b.md, .review.md). Read `tools/db/move-watch.mjs` too. The runbook names the codes the watch leaves alone, that `run --id` or
  a new time ends that, `--lead-hours`, the 48 hours of a drain, and that a given-up move is ended without the client and
  admin URLs.

- **From TS6DS11d and its review** (`autobuild/reports/TS6DS11d.md`, `TS6DS11d.review.md`), in "A move failed its check":
  - `archive_run_open`: a cleaning or an abort waits for an archive run that names the tenant. It goes on by itself; after a day look at the
    daily `pnpm db:parts`, which ends such a run. It can also show for a minute while a run is copying that tenant, for a run names a
    moving tenant before it reads it.
  - the line of `pnpm db:parts` "waits for the move of a tenant from or to this database": what it waits for, that nothing is to be done,
    and that a run a move waits for is held as long as another move of its database before its switch needs a person: end that one first.
  - both alerts: `database_move_failed` (critical also for `archive_run_open`, for up to a day until the next `pnpm db:parts`, though
    nothing is to be done; it ends by a new time, a cancel or when the move goes on) and `database_capacity` (tenants or bytes are full).
  - a run that ended `failed` `unexpected_rows` beside a move: no row is lost, `--retry-archive` runs it again (point to "A refused drop
    `unexpected_rows`"; as TS6DS14 left it). Until the target's own run a month can be in the retained file and in the live table: twice
    kept, never lost.
  - `docs/ARCHITECTURE.md` has the paragraph "An archive run beside the move of a tenant": the new section points to it and repeats nothing.

**From the review of the last merge** (`autobuild/reports/TS6D-merge-main-5.review.md`, findings 3 and 4). The runbook's "Move a tenant" also says what holds when a platform
database is put back to a moment before a switch, and when a tenant database is put back from a backup made before a cleaning;
and it says which waiting deletion staff can stop, as TS6DS11b decided: each one before its line, whether it waits for a move or for
refunds, none past it. It also says that the move of a tenant that is closed before its window is given up by itself (`tenant_closed`).

## Read

- `docs/design/part-30.md` 2.24 and 8; `autobuild/SPEC.md` "What changes for people using the app"
- `autobuild/reports/TS6DS13b.md` (the measured move, second brief of the step TS6DS13c), `TS6DS11d.md`, `TS6DS11d.review.md`, `TS6DS14.md`, `TS6DS14a.md`, `TS6DS14L.md`, `TS6D-merge-main-10.md` (their lines "For TS6DS16"), `TS6DS15a.md`; of the others only `grep -h
  'UI_DEFERRED:\|HUMAN_TODO:\|Findings:\|Plan changes needed:' autobuild/reports/TS6DS*.md`
- `packages/db/src/copy/*.ts` (headers), the state table in `autobuild/steps/TS6DS07b.md`, `tools/db/move.mjs`
- the headings of the documents named above, and the sections of tracks TS6A and T11F in them (the form)

## Owns

- the documents named above, added lines only; `docs/DECISIONS.md` and `autobuild/FINDINGS.md` (lines at the end)

## Do not change

- Code, tests, tools, `docs/contracts/**`, `docs/plan/**`, `docs/design/**`, `docs/acceptance/**`.

## Done when

- `node tools/checks/runbook.mjs`, `node tools/checks/owner-docs.mjs`, `node tools/checks/report.mjs` and `node
  tools/checks/kpi-log.mjs KDB6` pass
- the four runbook sections, the HOWTO section and the ARCHITECTURE section exist with the headings above
- the section "Switch to the standby (lost region)" names `pnpm db:move run --id`
- every error code and command option the documents name is in the code, and every `error` code of the engine is
  in the runbook (the report gives the two lists)
- no removed line in `docs/` by this step (`git diff --numstat`)
- lint and check pass, and the report has the line `Verify: exit 0` (added by the coordinator)

## Out of scope

- Any code; `autobuild/UI_DEFERRED.md` and `autobuild/FABLE_OWED.md` (the orchestrator's).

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
  that the step's files touch (no others here). A list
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
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
