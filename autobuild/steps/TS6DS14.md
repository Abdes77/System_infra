# TS6DS14 · Harden: the move from end to end (second brief: the engine and its commands)

Group 2. **This step builds two briefs, one after the other** (as TS6DS13c did, order 1031: one review and one full verify, which takes over two
hours here): `autobuild/steps/TS6DS14a.md`, then this one. Each brief holds in full, has an agent of its own and a report of its own
(`TS6DS14a.md`, `TS6DS14.md`, each with `STATUS: DONE` as first line).

- **The agent of this brief** starts when `autobuild/reports/TS6DS14a.md` is there, and builds this brief only, with what that report lists under
  `For TS6DS14:`. Is it not there: write `STATUS: BLOCKED` and that the coordinator has to start that agent first.
- **The coordinator** starts the agent of 14a itself, before the agent that `next` names and commits its
  work once as `TS6DS14: 14a built`.
- **The reviewer** reads both briefs, reports and diffs and writes one report, `TS6DS14.review.md`. A change of the engine, or of what `pnpm kpi:move`
  measures, makes the full reading old: it runs once more after the last such change.

## Outcome

One pass over everything a move can do to a tenant's data, by someone who looks for what the steps did not think
of. Every finding is repaired with a test, or written down with its reason (Q30.52 to Q30.57, Q30.63).

"Prove first" marks a suspicion: read in the code, never run. Write the failing test before any repair; if it passes at once, say so and change
no code.

Every case of design 5.4 is present and passes (the table in `autobuild/reports/TS6DS12.md`); what the track's review reports left open is closed
(`grep -n "open\|not fixed\|Findings\|Left as" autobuild/reports/TS6DS*.review.md`; 14a has the application's half).

### 1. The refusal of a move to a region another deployment serves

From the review of the merge of 18e051dd6, finding 2. It must be in before the track goes to main: after such a move the workspace answers 404, the
move does not end, payment events are dropped, and staff can neither delete, export nor restore the tenant.

**The rule.** Compare `servingRegion(from)` with `servingRegion(to)` (`packages/db/src/regions.ts`). Different: refused `cross_region`, with or
without files, unless a hook has `crossRegion`. The same, but different regions (`na` and `ca`): refused only with files, as built. It is decided in
`crossRegionRefusal` (`packages/db/src/move-rules.ts`) only, with a message of its own for the first case.

**The places.** Nobody looks for files where they do not decide:

- `moveProblems` (`packages/db/src/move-schedule.ts`, about 203): `moves.schedule`, `pnpm db:move schedule` and `drain`. It passes `handled: false`, as built, for the
  schedule knows no hook: "allowed with a hook" holds at the preflight and in the window. Say so in the decision line, for TS7F.
- `regionContext.refusal` (`packages/db/src/copy/hooks.ts`), called by `preflight` (each start, each resumed run, the opening of the window) and by
  `beforeSwitch`: the source is not opened when the serving regions differ.
- `mayLeaveFiles` (`packages/server-admin/src/procedures/moves.ts`, 208): read both regions, and answer before `staffTenantDb` when the move is refused anyway:
  `moves.schedule` then opens no tenant and writes no `staff_access.move`. Correct its comment.
- `scheduleOne` (`tools/db/move.mjs`): the same, neither source nor target is opened. **`drain`** first sets `accepts_new = false` and then would get one refusal per
  tenant. Between two serving regions this is a property of the target: ask before `setDatabase`, print one refusal, change nothing, exit 1. Between
  `na` and `ca` it goes on per tenant, as built.
- No way into a window goes around it: `run --id --now`, `run --watch`, a move scheduled before this rule, a run resumed from `copying`, `ready` and `read_only`.

**Existing tests.** Every assertion on files stays.

- `packages/db/test/copy/hooks.test.ts`: in the pure case (102 to 109) `eu` to `ca` without files is refused now, and `na` to `ca` without files takes its
  place as allowed. The last case (162; its aim, the region and the order of the hooks) moves from `na` to `ca`.
- `packages/db/test/copy/schedule.test.ts` 178; `packages/server-admin/test/moves.test.ts` 402 and 430 (its 409 comes from the look into the tenant): two regions of
  one deployment. The pattern is `twoRegions()` in `packages/db/test/copy/switch.test.ts` (about 141): `main` in `na`, `b` in `ca`, `APP_REGION` `na`, the caches
  dropped, all put back at the end. Move it to `kit.ts` rather than copy it.
- `packages/server-admin/test/tenant-access/logged.test.ts` (`ABROAD`, region `'logged-test'`; used at 1277, 1439 and 1813): all three need the look to happen, and
  their tenant lives in the shared `main` (`eu`), whose region must never be changed. Recommended, not tried: for this test process give
  `REGIONS` an entry `'logged-test'` with the serving region `eu`, removed in `afterAll`. No assertion is dropped.

**New tests**

| Place | Case |
| --- | --- |
| `hooks.test.ts` | `eu` to `na` and to `ca`, no files: refused at the first preflight, nothing written to the target, the source not opened for files; the same with a hook that has `crossRegion`: goes on |
| `hooks.test.ts` | in the window (below) |
| `schedule.test.ts` | `eu` to `na`, no files: refused; `na` to `ca` and back, no files: allowed; with files: refused |
| `moves.test.ts` | `eu` to `na`: `VALIDATION` `cross_region` on `to`, and `looksInto` is empty |
| `tools/db/test/move.test.ts` | `schedule`, `drain` (`accepts_new` unchanged, one line, exit 1), `run --id --now` and a resumed run of a move whose row was there before the rule |
| `switch.test.ts` | a whole move from `na` to `ca`, notice and cleaning included |

"Nothing written to the target" is asserted at the schedule and at the first preflight. **In the window** the target holds the copy already; assert
there: route and region unchanged, the target `incoming` and never `active`, the source `active` again, no point `state switching`, the move `ready` and not
switched. To get there the region has to change during the run: at the point `source read_only` set `platform.databases.region` under
`session_replication_role = replica` (the trigger `databases_region_fixed` forbids it otherwise), drop the registry caches, and put both back at the end.

It narrows Q30.58 and part 30, 2.21: one decision line says so, and that the hook of part 31, 2.31 (TS7F) lifts it. The two sentences of `docs/ARCHITECTURE.md`
(about 813, and the row `move` of the table at about 4260, which `logged.test.ts` reads) say the new rule. The design's sentences (part 30, 2.21, 2.23, section 10;
part 31, 2.31) are TS6DS16's: name them in the report.

### 2. Commands that write a tenant as the migrator

`hosting.enter` lets the migrator pass (`tenant-db.ts`, about 1079), so what such a command writes in the window, after the verification, is not on the target
and is lost at the switch, with its audit row (the repaired finding M1 of `autobuild/reports/TS6D-merge-main-7.review.md` is one of them). Every place that connects
as the migrator was searched:

| Command | Writes tenant rows | Guard | Verdict |
| --- | --- | --- | --- |
| `tools/config/storage.ts --to-documents`, `--to-rows`, `--to-patches` (177) | yes | **none** | **prove first, then guard** |
| `tools/money/default-entities.ts --tenant` (`repairTenant`, 170) | yes | **none** | **prove first, then guard** |
| `packages/db/src/storage.ts` `setRecordStorage` | yes | none | no command calls it, only `tools/perf/writes.ts` on a local database: on the list with this reason |
| `pnpm db:migrate`: a tenant migration that changes rows (`migrate.ts`; the hourly generated part, `generated/apply.ts`, asks for moves itself) | some files | a preflight question before the window, none during it | **prove first**: started after the verification, on one side only or on both (point 3) |
| `pnpm feed:reset`, `pnpm portal:end-links` | yes | `withToolLocks`, window states | right |
| `pnpm db:logs switch`, `pnpm db:storage revert` | yes | `withToolLocks`, all moving states | right |
| `pnpm db:online` with every step: `tools/search/backfill.ts`, `tools/records/{index-fill,backfill-versions,backfill-links}.ts`, `tools/config/online.ts`, `ensureDefaultEntities`, `records-split.ts`, `logs-switch.ts` | yes | `refuseDuringMove` under `erp:online:meta` | right; these files have no command of their own |
| `pnpm db:parts` (`archive-drop.ts`, `dated-parts.ts`) | removes whole months | its own protocol with the moves (`archive-moves.ts`) | 14a, point 6 |
| `generated/replay.ts`, `copy/**` | yes | the engine itself | point 3 |
| `pnpm standby:*` (`tools/standby/{setup,sync,seeds}.mjs`) | on the standby only | refuses a primary | right; the switch is point 4 |
| `tools/domains/backfill.ts` (online), `pnpm db:repair-5984`, `pnpm fx:load`, `pnpm finder:import`, `pnpm db:databases`, `pnpm db:move` | platform rows only | not needed | right |
| `tools/config/hidden-reads.ts`, `storage.ts --check`, `tools/documents/typed-check.mjs`, `pnpm db:typemoves`, every `status` | no, they read | not needed | right |
| `tools/{kpi,perf,rehearse,e2e,seed,dev,isolation}`, `tools/db/{setup,ensure,global-setup,prune-test-tenants,regions-target}.mjs`, `packages/*/src/testing.ts` | local and test databases | not needed | right |

- **Guard the two as `tools/portal/end-links.mjs` does it** (206 to 212): each tenant inside `withToolLocks`, the handle made inside it. `default-entities` refuses in
  `WINDOW_STATES`; `config/storage`, which rewrites every version of a tenant, in `MOVING_STATES`. A refused tenant is named with its reason and counts as
  failed: exit 1, and the others are still done. The `--check` forms only read and take no lock.
- **Prove first:** a migrator's handle takes its database from a cache and nothing refuses it in a database the tenant has left. A run over all
  tenants that meets a tenant whose move ended meanwhile must not write into the old copy: ask under the lock whether the platform still names the
  database written to (`requireStillIn` of `end-links.mjs`). Look at the four guarded commands and at `forEachTenant` of `db:online` for the same.
- **So that the next one is seen:** a test that reads the sources of `tools/**` and `packages/*/src/**`, finds every file that opens a tenant as the migrator
  (`tenantDbFor(…, 'migrator')`, `openTenantPool(…, 'migrator')`, `loadDbEnv('migrator')` with a tenant URL), and fails for one that neither uses the guard nor stands on
  a list with its reason. The table above is that list's first content; check each row before you enter it. It fails on a planted file.
- Tests in `tools/config/test/storage.test.ts` and `tools/money/test/default-entities.test.ts`, as in `tools/portal/test/end-links.test.ts`: refused in each window state with
  nothing written, done in the others, the lock held by a move, a tenant moved meanwhile. One sentence each in the two places of
  `docs/RUNBOOK.md` that name the commands (about 235 and 3569).
- The table of the report also says what each writer does to a tenant in `copying`, `read_only`, `switching` and `switched`: the ones above, the owner functions
  called as `erp_admin` (restore, purge) and the daily `db:parts`.

### 3. The engine: look for, and prove or repair

- a transaction of the engine that sends a statement before the tenant is set; replica mode outside `writeTenant`; a statement built from table
  data or from an operator's words
- each row of the state table in `autobuild/steps/TS6DS07b.md` against the code, with the platform database, the source and the target failing one
  at a time
- two operators, two moves on one pair of databases, a move and `pnpm db:migrate`, a new release between copy and window
- a target whose credential changes, a registry row set to `disabled` during the copy, a table added by a migration while the copy runs, workers
  that stop serving the target
- what a stale process reads between the platform's update and the source's `moved`
- the notices of moves by region (TS6DS12, migration `3031`): the repair holds, also with a move between `na` and `ca`
- a pool that ends under a worker's transaction of 30 s (TS6A-F3; `endPool` of `tenant-db.ts` now gives it its own limit); a source or target that
  sleeps (`MoveDeps.databaseAsleep`); a reporting copy that comes back after hours
- the lock of TS6DS06d: every way into `copying` and `read_only` goes through `setState` (no other update of `tenant_moves.state` in `packages/**` and
  `tools/**`, except `scheduled` and staff's own). It holds by reading; confirm it with a line
- a new time given while the runner opens the window (TS6DS08b): repaired since, in the review of TS6DS11a (`still: { windowAt }`, `window_changed`, with tests).
  One look that it holds, a line in the report
- low, from earlier reports: `moves.schedule` to another region for a tenant that is `read_only` by its own move answers 500, not `open_move` (after point 1 only
  between `na` and `ca`); `db:move run --watch` does not look at a scheduled move of a closed tenant before its lead time

### 4. The switch to the standby while a move is open

- `tools/standby/switch.mjs` while a move is open in any state.
- While a tenant is **in its window**: `feed:reset -- --all` raises every other tenant and exits 1, so stage `after` stops and `health` has not run.
  Decided: this stays, no code change; the operator ends the move and runs `--resume` (TS6DS16 writes it down). Prove with a test that this way ends:
  a move found in `read_only` whose saved horizon comes from another server (one above and one below the current transaction number) and whose epoch
  nobody raised: `runMove` ends `switched` with both sides equal and the epoch raised, or gives up to `ready`, and `feed:reset -- --all` then exits 0.

### 5. What the window costs the other tenants

Found by the review of TS6DS13c (finding 1): while the window compares the rows, the API answers every tenant late, also those of the other
database and calls that read no tenant. At 20,000 records the median went from 12 to 15 ms to 300 to 630 ms for 0.7 s; at 1,000,000 records some
requests were up to about 10 s late, by reckoning.

The requirement:

- **Every row is still compared**, every column, on both sides, inside the window. No sample, no table left out, no comparison moved out of the
  window, no weaker hash. The number of repairs, what gives a window up and the lock protocol stay.
- **The other tenants are not slowed beyond what the measurement supports**: measured on 31 December 2026
  (`autobuild/handoff/TS6D/window-cost.md`, with the tried change `window-cost.patch` beside it: read both, check the change, then build it).
  Cause: the comparison runs four tables at once on both sides, eight PostgreSQL processes on 4 CPUs, and the API gets too little CPU; the window's throttle never
  reaches the comparison. Repair: one table at a time (`WINDOW_LANES` 4 to 1, `copy/window.ts`), and `copy/plan.ts` reckons the tables one after the other.
  Median / slowest answer of the other tenants in the comparison: at 100,000 records 1,655 / 2,293 ms before, 15 / 177 ms after; at 1,000,000 6,755 / 10,469 ms
  before, 12 / 200 ms after, with a window of about 59 s of 300 (27 s before). Aim: that order of size at 1,000,000 in the full run with the change alone, which nobody has
  made yet. Not to be had here: a reading with a database server of its own (pinned to 2 CPUs, the median was 52 ms before and 20 ms after).
- **KDB6 stays**: at most 300 s for 1,000,000 records; the last reading was 27.2 s, so a slower and gentler comparison has room. The moving tenant cannot save
  meanwhile: name in the report what its window became. `estimateWindow` (`copy/plan.ts`) must not announce less than the window takes.
- **`pnpm kpi:move` prints it**, in KDB7's line, from every answer of the other tenants that was under way at a moment of the window:
  `other tenants inside the window: median <n> ms, slowest <n> ms of <n> answers`, then the same outside it, and the rate of the load (`KDB_RATE`). A window
  without such an answer says so and gives no number. Computed by a pure function with cases in `tools/kpi/test/move.test.ts`. No target or limit of
  KDB5 to KDB7 changes, and the numbers are shown, not judged.

### 6. The rest

- Proofs take id order or direct sums, no pages sorted by a time. `platform.tenant_moves` stays in the fingerprint of K1.
- `docs/THREAT_MODEL.md`: lines for the move (assets, threats, the protection and its test), added only.

## Read

- `docs/design/part-30.md` 2.16 to 2.23 and 5.4; `docs/THREAT_MODEL.md` (the lines of TS6A); `autobuild/reports/TS6DS14a.md`
- `packages/db/src/copy/**`, `packages/db/src/move-{rules,schedule,guard}.ts`, `packages/db/src/{regions,online,tenant-db,storage}.ts`,
  `tools/db/{move,move-watch,setup,ensure,feed-reset}.mjs`, `tools/portal/end-links.mjs`, `tools/config/storage.ts`, `tools/money/default-entities.ts`, `tools/kpi/move{.mjs,-run.ts,-load.mjs}`
- `packages/server-admin/src/procedures/moves.ts`, `packages/server-admin/src/databases/**`, `packages/server/src/hosting/**`
- `packages/db/test/copy/{kit,switch.test,hooks.test,schedule.test,window.test,tools-lock.test}.ts`, `tools/portal/test/end-links.test.ts`
- `autobuild/reports/{TS6DS13b,TS6DS13c.review,TS6D-merge-main-6.review,TS6D-merge-main-7.review,TS6D-merge-main-7.review2}.md`

## Owns

- repairs in the code named under "Read", with cases in this track's tests; the test of point 2 (`tools/db/test/migrator-writers.test.ts`)
- `docs/THREAT_MODEL.md` and `docs/DECISIONS.md` (added lines); the sentences of `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md` named above
- `autobuild/kpi.json`, `docs/KPI_LOG.md` (written by the command)

## Do not change

- Applied migrations (a repair is a new file with the next free number of `303<n>_…`), frozen files without a record line, KPI targets,
  existing isolation cases, the region of the shared database `main`.

## Done when

- `pnpm test` with these paths passes, in two runs one after the other:
  - **engine and commands**: `packages/db/test/copy packages/db/test/hosting tools/db/test/move.test.ts tools/db/test/migrator-writers.test.ts tools/portal tools/config tools/money
    tools/kpi/test packages/server-admin/test/moves.test.ts packages/server-admin/test/databases packages/server-admin/test/tenant-access packages/server/test/regions`
  - **application**: `packages/jobs packages/server/test/hosting packages/server/test/isolation/hosting-move.test.ts packages/server/test/share packages/server/test/auth
    packages/server/test/sso packages/server/test/scim packages/server/test/procedures/members packages/server/test/advertising/funds packages/server/test/automations
    packages/server/test/personal packages/server/test/connectors packages/server/test/webhooks packages/server/test/schedule packages/server/test/import-schedules
    packages/server/test/tenant-payments packages/server/test/jobs packages/server-admin/test/lifecycle/beside-move.test.ts packages/server-admin/test/lifecycle/archive.test.ts
    packages/server-admin/test/lifecycle/advertising.test.ts packages/server-admin/test/experiments/tick.test.ts`
- `pnpm kpi:k1 --gate` exits 0
- **`pnpm kpi:move --gate --log` at full size (1,000,000 records, about 21 minutes) exits 0, once, after the last change** in `packages/db/src/copy` or of what the
  command measures (`tools/kpi/move*`, the API's request path). While you work use `--records 20000` and put `autobuild/kpi.json` back. Start the full run detached and
  look at it from time to time; nothing else runs on the machine meanwhile. `node tools/checks/kpi-log.mjs KDB5`, `KDB6` and `KDB7` exit 0 after it
- the answers of the other tenants inside the window are in KDB7's line and hold what point 5 asks
- a move from `eu` to a database of region `na` or `ca`, by a tenant without files, is refused `cross_region` at the schedule, by `drain`, at the preflight
  and in the window, with nothing written to the target at the first three
- `node tools/checks/frozen.mjs` and `node tools/checks/frozen.mjs --reviewed` exit 0 (the second is red in a shallow
  clone, which lacks old merge commits: `git fetch --unshallow origin` first)
- the report has a line per point above: what was tried, what was found, the test; and the table of point 2
- typecheck, lint and check pass, and the report has the line `Verify: exit 0` (added by the coordinator, for both briefs)

## Out of scope

- New features; what 14a owns; documents other than those under "Owns" (TS6DS16).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records' | 'settles'` of `defineJob` (check `job-account`).
- Known red in `main` before the merge of ac70546eec, which repaired some: take the list anew from the first full verify after it. Not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9 (`packages/server/test/inbox/ai/kpi.test.ts`),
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

Fable, high: the independent review of this track's change to tenant isolation, sign-in included, required before the merge. It covers both briefs.
Spend the time on what no Fable review has read, or what changed since one did:
- **the member changes of 14a, point 1**, first: no way in which a person gets in, stays in or loses a role that the code before did not have; no call of the
  library while its transaction is over; one row per change; what a failure after the library's commit leaves;
- the engine, `packages/db/src/copy/**`, in the order a move runs: tenant set on every transaction; replica mode
  only in the target's writes; no statement built from table data; the replay of generated tables; lock
  protocol; switch; cleaning and abort, and on which connection each delete runs. The window, the switch, `purge.ts`
  and `clean.ts` had their own Fable reviews (TS6DS07b, 07c, 07d, 11d): read what calls them and what changed since
  (08b, 09, 13c with its brief 13b, and this step's repairs), and in full where that review ran on Opus;
- **the comparison of the window** after point 5: every row and column still compared, on both sides, after the last write;
- **deletion, export, restore and archive beside a move**, what changed since the Fable reviews of TS6DS11b and 11d:
  `lifecycle/{delete,export,branch,archive,open-funds,retained,operations}.ts`, `procedures/delete.ts`, `restore/**` with `moved_since` in
  `replay.ts`, `snapshot.ts`, `archive-drop.ts`, `archive-moves.ts` and `archived_month` in `copy/preflight.ts`; **the resolution of the merge** in export,
  deletion and purge: `git show --remerge-diff d675b8be1 -- packages/db/src/purge.ts packages/db/src/index.ts packages/server-admin/src
  packages/server-admin/test` (needs the full clone), and the same for every later merge of main (`git log --merges
  --grep '^TS6D: merge main'`; `autobuild/reports/TS6D-merge-main-5.md`, `-6.md` and `-7.md` name what to look at). The merges 6024badd3a and a26a5edab6, with
  c2f01ddd71, were reviewed in `TS6D-merge-main-7.review.md`, and the repairs a8ca83b199 in `-7.review2.md` (approved): read there what they did
  NOT look at, `lifecycle/delete.ts` in full first of all, and not again what they did;
- **jobs**: `runJob` in `packages/jobs/src/run.ts`, the handlers of 14a, point 3: a real failure still ends its work; `packages/db/src/online.ts` and the other owner tools, with
  the list of point 2;
- **who holds what**: `tools/db/setup.mjs` and `ensure.mjs` give `erp_migrator` two new rights, `SET` on
  `session_replication_role` and membership of `pg_read_all_stats` (it can read the text of every role's running
  statements): right for this role, for no other, and what the hosted databases get;
- **the refusal of a move to another serving region**: no way into a window goes around it (`run --now`, `drain`, a resumed run);
- the client functions, the notice, sign-in and the staff path only as far as they changed since their own Fable
  reviews: `git diff <commit "TS6DS01b: review", "TS6DS10b: review", "TS6DS10c: review", "TS6DS11a: review">..HEAD
  -- <their files>`, SSO and SCIM included; in full where that review ran on Opus.

Then try to break the claims of the builders' tables. Findings that are also in `main` are named by number, area, severity and place only. **If the account's Fable usage
is 70 % or more**, an Opus high review that saw none of the work covers exactly this list, and the orchestrator adds the line to `autobuild/FABLE_OWED.md`.
