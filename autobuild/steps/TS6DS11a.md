# TS6DS11a · Staff procedures for moves

Group 2.

## Outcome

Staff with the right permission list, schedule, reschedule and cancel moves through the staff API; every change
is in the staff audit log (Q30.62; design 4.4). No page is built.

- Router `moves` in `packages/api-contract-admin/src/contract.ts` and
  `packages/server-admin/src/procedures/moves.ts`, feature `admin.core`, inputs and outputs exactly as the table
  of design 4.4:
  - `moves.list` (`databases.read`): filters, an opaque cursor as the other lists page, `limit` 1 to 100;
    `progress` from `stats`, `readOnlySeconds` from the two times, `error` the stored code. No reason text of
    another field, no cursor content.
  - `moves.schedule` (`databases.move`): `scheduleTenantMove` of `@erp/db` on `authDb('admin')`; `hasFiles` by
    `tenantHasFiles`, asked only when the two regions differ and before the platform transaction begins (no platform
    row stays locked while a tenant's database answers). A staff procedure opens a tenant only through `staffTenantDb`
    (`tenant-access.ts`; the source guard of `logged.test.ts` refuses `getTenantDb`): a new access `move` in
    `STAFF_TENANT_ACCESS`, so the tenant's log says that staff looked; no `exempt` entry. It answers `CONFLICT`
    `deletion_running` or `deletion_begun` beside the tenant's deletion, which is right here; within one region the
    function says `operation_open`, also for a failed deletion past its line. `noticeHours` 0 to 720, default 48; each
    problem of the function is a `VALIDATION` issue with its code. The runner's `--watch` adds the expected minutes.
  - `moves.reschedule` (`databases.move`): `rescheduleTenantMove`; `too_soon` is a `VALIDATION` issue, a wrong
    state `CONFLICT`.
  - `moves.cancel` (`databases.move`): `scheduled` → `aborted` in the same transaction; `copying` and `ready` →
    `abort_requested` added to the cursor (one `jsonb_set` guarded by the state, never the whole value), the
    runner aborts (TS6DS07d); from `read_only` on `CONFLICT` with the state.
- **Permissions**: `databases.move` in `STAFF_PERMISSIONS` (`packages/api-contract-admin/src/roles.ts`), held by
  `owner` only, with its label and description in the catalog (`docs/HOWTO.md` "Add a staff permission").
  `databases.read` does not exist yet: add it here in the same way, for `owner` only too (a permission for `support`
  would need a migration); the 30 names become 32. Put both before the three `advertising` names (`contract.test.ts`
  pins those as the last) and into `OWNER_BY_DEFINITION` of `packages/db/test/platform/staff-roles.test.ts`. If track
  TS6B brought `databases.read` meanwhile, use that one and say so in the report. No rule row of the assistant is needed.
- One staff audit row per change (`moves.schedule`, `moves.reschedule`, `moves.cancel`: move id, databases,
  window, notice hours, reason), written in the transaction of the change; a refused call writes none.
- **One lock order.** Every transaction of these procedures takes the tenant's row in `platform.tenants` first
  (`lockTenant` of `packages/server-admin/src/tenant-lock.ts`), then the target's row in `platform.databases` (below),
  then `tenant_moves`. The engine has the same order (`changeRoute` in `copy/switch.ts`, which waits 5 s at most: these
  transactions are short).
- The staff API does not import `@erp/db/copy` (the engine and its owner connections stay out of the apps);
  `pnpm check` proves it by the rule of TS6DS01a.
- From the review of TS6DS07d: nothing takes `abort_requested` out of a cursor, and this step adds no "undo cancel": a
  running runner would end each of its turns at once.
- From the review of TS6DS09: the staff API cannot import `@erp/db/copy`, so it does not see a `crossRegion` hook that TS7B may register:
  it refuses a move to another region (safe), and the report names this for TS7B. Never pass a copy of the hook list.
- **From TS6DS08b and its review** (autobuild/reports/TS6DS08b.md, .review.md). `scheduleTenantMove` (`packages/db/src/move-schedule.ts`): `hasFiles` is a boolean asked before
  the call, the staff member goes in as `staffId`. `moves.reschedule` maps `too_soon` to `VALIDATION` and `not_reschedulable` to
  `CONFLICT`; the command has no reschedule, so this is the only way to a new time. Two tenants scheduled to one target at the
  same moment can both pass `target_full` and `target_not_empty`: lock the target's row in `platform.databases` before
  `scheduleTenantMove` is called, after the tenant's row, in one transaction with it, for the command too
  (`tools/db/move.mjs` calls it outside a transaction today), with a test of two at once.

## Read

- `docs/design/part-30.md` 4.4 "Staff API", 5.4 case 10; `docs/HOWTO.md` "Add a staff permission"
- `packages/server-admin/src/procedures/lifecycle.ts` and
  `packages/server-admin/test/lifecycle/procedures.test.ts` (the pattern of a recent track: lists, cursors,
  audit, `CONFLICT`)
- `packages/db/src/move-schedule.ts`, `packages/db/src/move-rules.ts`;
  `packages/api-contract-admin/src/{contract,roles,index}.ts`
- `packages/server-admin/test/staff-roles/matrix.test.ts` (top 110 lines);
  `packages/server-admin/src/tenant-access.ts`; `packages/server-admin/test/tenant-access/logged.test.ts` (header,
  `ENTRIES`, the cases per access)

## Owns

- `packages/server-admin/src/procedures/moves.ts` and its line in `procedures/index.ts`; the additions in
  `packages/api-contract-admin/src/`; the catalog entries (and `pnpm i18n:test-language`);
  `packages/server-admin/test/moves.test.ts`; `STAFF_TENANT_ACCESS` in `tenant-access.ts`; added entries in
  `packages/server-admin/test/tenant-access/logged.test.ts`, `test/gate/gate.test.ts`,
  `test/overrides/no-record-data.test.ts`, and `moves.list` in `READ_ONLY_PROCEDURES` (`src/audit.ts`);
  `packages/db/test/platform/staff-roles.test.ts` (the two names); `tools/db/move.mjs` (the lock) and its test

## Done when

- `pnpm test packages/server-admin/test/moves.test.ts` passes: each procedure's answer, each code of
  `moves.schedule`, paging, both kinds of cancel with the runner of `@erp/db/copy` (by path, in the test), the
  audit rows, nothing written on the platform after a refusal; a cancel, a reschedule and a deletion of the same
  tenant at the same moment: no deadlock (`40P01`), one wins
- `pnpm test packages/server-admin/test/tenant-access` passes: `moves.schedule` to another region writes
  `staff_access.move` before the look, one within a region opens no tenant
- the staff matrix has the four procedures: `pnpm test packages/server-admin/test/staff-roles
  packages/api-contract-admin` passes, and `support` gets `FORBIDDEN` on all four
- no answer holds `postgres://` or a sealed value (a case over every answer of the file)
- `pnpm kpi:k2 --gate` exits 0
- the report has the `UI_DEFERRED:` line for the page `/databases/moves` and the tenant page's action, for the row that
  stands there already (TS6DS13; track TUI20 builds them, of blocks): what they must do, the four procedures
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- What a deletion or restore does while a move is open (TS6DS11b), alerts (TS6DS11c); pages and browser tests
  (TUI20).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records'` of `defineJob` (check `job-account`).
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
- After your last change, one full verify, **in parts**: as one command it needs more than the 7,200 s a command may run here (29
  December 2026). The parts are `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `--only test --shard
  <n>/8` for n = 1 to 8, as on GitHub: the shards one after the other in the background, at most four in one command, each with its
  own log and exit code; the three static parts at the same time as the first shards. All eleven exit 0 on the same tree, or the
  verify has not passed; any change afterwards starts it over. Report each part with its exit code and time. It contains typecheck, lint, check and all tests: after it
  passed, run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line,
  and below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If
  tests fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full verify in parts, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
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

Fable, high: a new staff permission that lets its holder change which database holds a tenant. Check who holds it,
that every path writes its audit row in the same transaction, that a cancel cannot touch a move past `ready`, that no
answer tells more than design 4.4, and that the one look into a tenant is logged there first. **If the account's Fable
usage is 70 % or more**, an Opus high review covers these points and the matrix; the orchestrator then adds the line
to `autobuild/FABLE_OWED.md`.
