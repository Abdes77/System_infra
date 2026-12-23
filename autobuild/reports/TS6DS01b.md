STATUS: DONE

# TS6DS01b · Move rows and functions (platform `3030`), and the owner tools that must wait

Verify: exit 0
Verify time: 1859 s

(1,814 files, 72,734 tests passed. This was the second full run; the first was red through this step, see Findings.)

## Done when

- **`pnpm db:migrate` twice, `node tools/checks/migrations.mjs`.** First run: `migrate: applied
  platform/3030_tenant_moves.sql to erp_dev`, `ok, 1 file(s) applied`. Second: `ok, 0 file(s) applied`, exit 0.
  `migrations ok: 171 migration files`, exit 0.
- **`pnpm test packages/db/test/copy/moves-table.test.ts packages/db/test/migrate/online.test.ts
  packages/db/test/security`.** `Test Files 8 passed (8)`, `Tests 119 passed (119)`. Covered: one open move per
  tenant; each check constraint; the notice for its tenant only, from 24 hours before, gone from `switched` on;
  due notices without sent, passed or closed ones, held back an hour without minutes; the mark refused for
  another window; `42501` for `erp_client`; the refusal of the four tools in each of the eleven states, in
  scratch databases. Slowest new case: 1.1 s.
- **`pnpm test:contract packages/db/test/contract`.** `Test Files 7 passed (7)`, `Tests 1522 passed (1522)`.
- **`outside.test.ts`, `lifecycle/delete.test.ts`.** Run together with `tools/db`, `migrate/multi.test.ts`, the
  two isolation files below and the files above: `Test Files 24 passed (24)`, `Tests 894 passed (894)`.
  `delete.test.ts` has a new case: a tenant with a closed and an open move is deleted, another tenant's move stays.
- **`pnpm kpi:k1 --gate`**, exit 0: `K1: 0 leaks (2820 cases, 0 failed; ...)`.
  **`pnpm kpi:k4 --gate`**, exit 0: `K4: 0 failed of 5114 requests`; `3030` was applied under load.
  Both ran before the one later edit, an entry in a test's list (see Findings).
- **The `- CONTRACT` line** is in `docs/DECISIONS.md`; `node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files
  match the manifest`. Changed frozen file: `docs/contracts/tenancy.md` (§3 three rows, §8 one sentence).
- **typecheck, lint, check**: part of the green verify above.

The commands themselves, against a scratch database with one move in `read_only`: `pnpm db:online` printed one
line, `online: refused before 0002_search_index: 1 move(s) of a tenant in progress: <move> (tenant <id>,
read_only); ...`, exit 1, and `meta.online_steps` had 0 rows. `pnpm db:logs switch`, `pnpm db:storage revert` and
`pnpm feed:reset -- --all` each named the tenant and the move and exited 1. The database was dropped.

## Findings

- First full verify: exit 1 after 1845 s, 1 test failed of 72,784.
  `packages/db/test/write-path/exports.test.ts` pins the source files of `packages/db` that open a database
  connection, and `move-guard.ts` was missing. I added it to that list with its reason, as `logs-switch.ts` and
  `archive-drop.ts` are listed. **For the reviewer:** this extends a security list. The file is not exported from
  the entry and only reads `platform.tenant_moves` as the migrator.
- `tenant_move_notice_sent` compares the windows in milliseconds. A JavaScript date drops microseconds, so an exact
  comparison would never mark a window that has them, and its notice would be sent every minute.
- **Remaining gap, not closed here:** `db:logs switch`, `db:storage revert` and `feed:reset` look once per tenant,
  just before they write, and hold no lock. A copy or a window that begins while one of them is writing that
  tenant is not stopped. Only `db:online` is covered both ways, by `erp:online:meta`, as the brief says. If
  TS6DS07a should close it, these three can take the same lock.
- After a switch to the standby, `feed:reset -- --all` exits 1 when a tenant is in its window (as the brief asks), so
  stage `after` of the switch-over stops there until that move has ended and `--resume` is run.

## Deviations

- `tenant_move_notice_sent` takes the announced window too (brief; the design has the id only); DECISIONS line.
- Changed outside "Owns", because existing tests list every client function:
  `packages/server/test/isolation/client-functions.test.ts` (three functions pinned, one new case),
  `packages/server/test/isolation/platform-api.test.ts` (`tenant_moves_due_notices` in `ACROSS_TENANTS`, own case),
  `docs/THREAT_MODEL.md` (row `CF-TS6D-1`).
- `docs/ARCHITECTURE.md` section 3 got a paragraph on the table, because tenancy.md §3 refers there for tables.
- `pnpm db:storage` asks before `revert` only: `status` writes nothing.
- `prune-test-tenants.mjs` and `removeMultiTenant` needed no change: the first goes through `deleteTenant`, the
  second deletes from every `platform` table with a `tenant_id`. Their existing tests pass; no new case plants a
  move for them.
- Rule 14: nothing generic was built, so no package search was made.

Skipped: none.
