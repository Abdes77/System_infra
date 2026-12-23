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
  - `moves.schedule` (`databases.move`): `scheduleTenantMove` of `@erp/db` on `authDb('admin')`; `hasFiles`
    through `getTenantDb(tenantId, 'admin').read` and `tenantHasFiles`; `noticeHours` 0 to 720, default 48; each
    problem of the function is a `VALIDATION` issue with its code. Staff cannot measure: the runner's `--watch`
    adds the expected minutes.
  - `moves.reschedule` (`databases.move`): `rescheduleTenantMove`; `too_soon` is a `VALIDATION` issue, a wrong
    state `CONFLICT`.
  - `moves.cancel` (`databases.move`): `scheduled` → `aborted` in the same transaction; `copying` and `ready` →
    `abort_requested` added to the cursor (one `jsonb_set` guarded by the state, never the whole value), the
    runner aborts (TS6DS07d); from `read_only` on `CONFLICT` with the state.
- **Permissions**: `databases.move` in `STAFF_PERMISSIONS` (`packages/api-contract-admin/src/roles.ts`), held by
  `owner` only, with its label and description in the catalog (`docs/HOWTO.md` "Add a staff permission").
  `databases.read` is planned for track TS6B: add it here in the same way when it does not exist yet, and say so
  in the report.
- One staff audit row per change (`moves.schedule`, `moves.reschedule`, `moves.cancel`: move id, databases,
  window, notice hours, reason), written in the transaction of the change; a refused call writes none.
- The staff API does not import `@erp/db/copy` (the engine and its owner connections stay out of the apps);
  `pnpm check` proves it by the rule of TS6DS01a.

## Read

- `docs/design/part-30.md` 4.4 "Staff API", 5.4 case 10; `docs/HOWTO.md` "Add a staff permission"
- `packages/server-admin/src/procedures/lifecycle.ts` and
  `packages/server-admin/test/lifecycle/procedures.test.ts` (the pattern of a recent track: lists, cursors,
  audit, `CONFLICT`)
- `packages/db/src/move-schedule.ts`, `packages/db/src/move-rules.ts`;
  `packages/api-contract-admin/src/{contract,roles,index}.ts`
- `packages/server-admin/test/staff-roles/matrix.test.ts` (top 110 lines)

## Owns

- `packages/server-admin/src/procedures/moves.ts` and its line in `procedures/index.ts`; the additions in
  `packages/api-contract-admin/src/`; the catalog entries (and `pnpm i18n:test-language`);
  `packages/server-admin/test/moves.test.ts`

## Done when

- `pnpm test packages/server-admin/test/moves.test.ts` passes: each procedure's answer, each code of
  `moves.schedule`, paging, both kinds of cancel with the runner of `@erp/db/copy` (by path, in the test), the
  audit rows, nothing written after a refusal
- the staff matrix has the four procedures: `pnpm test packages/server-admin/test/staff-roles
  packages/api-contract-admin` passes, and `support` gets `FORBIDDEN` on all four
- no answer holds `postgres://` or a sealed value (a case over every answer of the file)
- `pnpm kpi:k2 --gate` exits 0
- the report has the `UI_DEFERRED:` line for the page `/databases/moves` and the tenant page's action (track,
  step, what they must do, the four procedures)
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- What a deletion or restore does while a move is open (TS6DS11b), alerts (TS6DS11c); pages and browser tests
  (deferred: owner, 9 December 2026).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (1,450 to 2,000 s), in the background with a timeout
  of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed,
  run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and
  below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there.
  If tests fail that this change cannot touch, run it once more and put both runs and the tests under
  `Findings:`; red twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.

## For the reviewer

Fable, high: a new staff permission that lets its holder change which database holds a tenant. Check who holds
it, that every path writes its audit row in the same transaction, that a cancel cannot touch a move past
`ready`, and that no answer tells more than design 4.4. **If the account's Fable usage is 70 % or more**, an
Opus high review covers these points and the matrix; the orchestrator then adds the line to
`autobuild/FABLE_OWED.md`.
