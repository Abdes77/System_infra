# TS6DS01b · Move rows and functions (platform `3030`), and the owner tools that must wait

Group 2.

## Outcome

A move has a row, the client API can read the one notice that concerns its tenant, and no online step or other
owner tool writes a tenant behind a move's back (Q30.50, design 3.5, 6.3).

- **Migration** `packages/db/migrations/platform/3030_tenant_moves.sql`: the table `platform.tenant_moves` with
  exactly the columns, checks and two indexes of design 3.5, and the three functions of that section by the
  rules of `docs/HOWTO.md` "How to add a definer function" (`pg_temp` last, every type with its schema, no
  dynamic SQL): `platform_api.tenant_move_notice(uuid)`, `tenant_moves_due_notices(int4)` (1 to 100, else
  `INVALID_LIMIT`; oldest window first) and `tenant_move_notice_sent(p_move_id uuid, p_window_at timestamptz)`,
  which sets the time only while the row's `window_at` is still the announced one: a reschedule between the read
  and the mark must stay due (this differs from the design, which passes the id only; one `docs/DECISIONS.md`
  line). A due notice is an open move before `read_only` whose window is still ahead and which has
  `expected_minutes`, or was created more than an hour ago (it is then announced without them). `execute` for
  `erp_client` and `erp_admin` by name, revoked from `public`. The client role gets nothing on the table.
- **TypeScript**: `platformApi()` methods with the functions' own names, as `databases_list` does:
  `tenant_move_notice(tenantId)` → `{ windowAt: Date, expectedMinutes: number | null, state } | null`,
  `tenant_moves_due_notices(limit)`, `tenant_move_notice_sent(moveId, windowAt)`; the types in `contract.ts`
  (`MoveState` with the eleven states).
- **Everything that lists platform tables or client functions**: `packages/db/test/client-role.extras.json`;
  `functions` in `packages/server/test/isolation-inputs/platform-api.ts`; `platform.tenant_moves` in
  `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`, treatment `keep`).
- **A tenant can still be deleted.** The table references `platform.tenants` without a cascade: `deleteTenant`
  (`packages/server-admin/src/lifecycle/delete.ts`) deletes the tenant's move rows with the other platform rows,
  with a case in `packages/server-admin/test/lifecycle/delete.test.ts`; `tools/db/prune-test-tenants.mjs` and
  `removeMultiTenant` still work. (That a deletion waits for an open move is TS6DS06c.)
- **Owner tools wait.** The migrator passes `hosting.enter` and its lock by, so its tools must look themselves.
  `packages/db/src/move-guard.ts` (not exported from the entry): `movesInProgress(platform: SqlRunner,
  tenantId?)`, the moves in `copying`, `ready`, `read_only`, `verifying` or `switching`.
  - `runOnline` (`packages/db/src/online.ts`), when its bookkeeping schema is `meta` (tests use their own schema
    and so stay apart): inside the advisory lock `erp:online:meta` it already holds, before **each** step, it
    refuses while any such move exists, naming the ids; one line, exit 1, nothing recorded for the step.
    TS6DS07a takes the same lock around the start of a copy and the window, so neither can begin inside the
    other.
  - `pnpm db:logs switch` and `pnpm db:storage` refuse such a tenant by name, or skip it with a line when they
    walk all tenants (and then exit as for a tenant that failed). `pnpm feed:reset` does so only in `read_only`,
    `verifying` and `switching`: after a switch to the standby it must raise every epoch
    (`tools/standby/after-switch.mjs`), and a raised epoch makes the runner copy anew (TS6DS07a).
    `pnpm jobs:rebuild` needs nothing: it writes as the client or admin role, which `hosting.enter` checks.
    Generated migrations of a moving tenant: TS6DS01c.
  - A platform database without the table (an older one) is not refused.
- **Contract** (design 6.3): `docs/contracts/tenancy.md` §3 gets three rows, §8 the sentence "`pnpm db:online`
  refuses to start while a move of a tenant database is between `copying` and `switched` (S6)."; `pnpm
  contract:record`; the `- CONTRACT` line at the end of `docs/DECISIONS.md` with clause, reason and review
  `autobuild/reports/TS6DS01b.review.md`.

## Read

- `docs/design/part-30.md` 2.20 (last paragraph), 3.5, 6.3
- `packages/db/migrations/platform/3000_database_registry.sql` (the pattern of the functions and grants)
- `packages/db/src/logs-switch.ts` (where the walk starts), `tools/db/{logs,storage,feed-reset}.mjs`
- `docs/HOWTO.md` "Add a migration", "How to add a definer function", "How to change a frozen contract", "Add a
  table that names a tenant outside schema tenant"
- `packages/db/src/online.ts`, `packages/db/test/migrate/online.test.ts` (top),
  `packages/db/src/platform-api.ts` (`databases_list`)
- `packages/db/test/registry/functions.test.ts` (how TS6A tested its functions)

## Owns

- the migration; `packages/db/src/{platform-api,contract,online}.ts` (additions),
  `packages/db/src/{move-guard,logs-switch}.ts`, `tools/db/{logs,storage,feed-reset}.mjs`; the files named
  above; `packages/db/test/copy/moves-table.test.ts`; cases in `packages/db/test/migrate/online.test.ts`

## Done when

- `pnpm db:migrate` twice exits 0 (the second does nothing) and `node tools/checks/migrations.mjs` passes
- `pnpm test packages/db/test/copy/moves-table.test.ts packages/db/test/migrate/online.test.ts
  packages/db/test/security` passes: one open move per tenant; each check constraint; the notice only for its
  tenant, from 24 hours before the window, gone from `switched` on; due notices without sent, passed or closed
  ones, held back an hour without minutes; the mark refused for another window; `erp_client` gets `42501` on the
  table; the refusal of `db:online`, `db:logs`, `db:storage` and `feed:reset` per state, in a scratch platform
  database (rows in a working state in the shared one would refuse other files' runs)
- `pnpm test:contract packages/db/test/contract` and `pnpm test
  packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/lifecycle/delete.test.ts` pass
- `pnpm kpi:k1 --gate` and `pnpm kpi:k4 --gate` exit 0
- the `- CONTRACT` line is in `docs/DECISIONS.md` and `node tools/checks/frozen.mjs` passes
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Writing or reading moves for the runner (TS6DS06b), the sweep and the procedure (TS6DS10b).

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

Fable, high: three functions the client role may call, one of which answers across tenants. Check: ids and times
only; no argument lets a caller read another tenant's reason, databases or staff; `security definer` rules; the
limits. List `docs/contracts/tenancy.md` by its full path in the review report. **If the account's Fable usage
is 70 % or more**, an Opus high review covers the same points and reads
`packages/server/test/isolation/client-functions.test.ts` against the new functions; the orchestrator then adds
the line to `autobuild/FABLE_OWED.md`.
