# TS6DS01b · review

Verify: exit 0
Verify time: 1656 s

(1,814 files, 72,735 tests passed: the builder's 72,734 and the one case added here. One full run, after the last
change.)

Changed frozen file of the step, reviewed here: `docs/contracts/tenancy.md` (§3 three rows, §8 one sentence). Its
record line is in `docs/DECISIONS.md`, and `node tools/checks/frozen.mjs` passes. This review changed no frozen file.

## Problems found

### 1. `pnpm db:online` exited 1 with nothing to do while any move was in progress (medium, fixed)

`runOnline` looked for a move before every step of the list, also before a step that is already `done` and is only
skipped. A move waits in `ready` until its window, which is up to its notice ahead (48 hours by default). During that
time the release sequence of the runbook (`pnpm db:migrate`, then `pnpm db:online`) ended with exit 1 on every release,
also on one that brings no new online step. The refusal also named the wrong step: the first of the list
(`0002_search_index`, finished long ago on a hosted database), not the one that would have run.

Changed in `packages/db/src/online.ts`: a step whose row is `done` is skipped before the look. A step that is not done
is refused exactly as before, before its row is written. A done step writes nothing, so the sentence of
`docs/contracts/tenancy.md` §8 holds unchanged.

- Test: `packages/db/test/migrate/online.test.ts`, "skips a step that is done without looking, and names the first
  step it would run": in each of the five working states a run of a done step answers `{ ran: [], skipped: [...] }`,
  a run with a new step behind it is refused before the new one, and nothing is recorded for it. The case fails
  against the code as built.
- `docs/ARCHITECTURE.md`: one clause in the step's own paragraph. `docs/DECISIONS.md`: one line, `TS6DS01b (review)`.

Nothing else was changed.

## Checked and found right

- **The three functions** (`packages/db/migrations/platform/3030_tenant_moves.sql`): `security definer`, search path
  `pg_catalog, platform, pg_temp` with `pg_temp` last, every type with its schema, the table qualified, no dynamic
  SQL, no interval literal with a type before it. `execute` revoked from `public` and granted by name to `erp_client`
  and `erp_admin` only.
  - `tenant_move_notice` answers `window_at`, `expected_minutes` and `state` of the tenant id it is given, nothing
    else; one open move per tenant, so at most one row.
  - `tenant_moves_due_notices` answers move id, tenant id, window and minutes; never the reason, the databases or the
    staff member. The limit is 1 to 100 and null is refused (`INVALID_LIMIT`).
  - `tenant_move_notice_sent` returns `void` whether it marked or not, so it tells a caller nothing about a move id.
    It marks once, and only for the announced window; under a reschedule at the same moment PostgreSQL checks the
    condition again on the new row.
  - The comparison in milliseconds is right: the driver cuts a time with microseconds (it does not round), as
    `date_trunc` does. Checked with `.123999`.
- **The table** equals design 3.5 column by column, with its three checks and two indexes. `erp_client` gets `42501`
  on it (tested), `erp_admin` reads and writes it.
- **What the client role can do with them** is said honestly in `docs/THREAT_MODEL.md` row `CF-TS6D-1`: it can read
  when any tenant is moved, and suppress a notice email by marking it. The row recommends a role of its own for the
  two sweep functions. No argument reaches another tenant's reason, databases or staff.
- **`packages/server/test/isolation/client-functions.test.ts`** against the new functions: all three are pinned to
  their row, and the new case plants a move of tenant B and reads it as `erp_client`. The entry of
  `tenant_move_notice_sent` in `isolation-inputs/platform-api.ts` passes a tenant id where a move id belongs, so its
  swaps prove little; the case above and `moves-table.test.ts` cover the function.
- **The owner tools**: `movesInProgress` builds its statement from constants only. `db:storage revert` refuses by
  name, `db:logs switch` skips with a line and exits 1, `feed:reset` refuses in the window states only; each is tested
  per state in a scratch database. A platform database without the table is not refused.
- **Deleting a tenant**: `deleteTenant` deletes the moves in the transaction of the other platform rows.
  `prune-test-tenants.mjs` and `removeMultiTenant` delete from every `platform` table with a `tenant_id`, read from
  the catalog, so they cover the new table.
- **Tests**: no assertion removed or weakened. The entry `move-guard.ts` in
  `packages/db/test/write-path/exports.test.ts` extends a list of files that open a connection; the file reads one
  platform table as the migrator and is not exported from the package entry.
- Rule 14 and rule 7 for reviewers: nothing was copied, `THIRD_PARTY.md` needs no row. Rule 16: no screen.

## Step checks run after the change

- `pnpm db:migrate` twice: `0 file(s) applied` both times, exit 0. `node tools/checks/migrations.mjs`: 171 files ok.
- `pnpm test packages/db/test/copy/moves-table.test.ts packages/db/test/migrate/online.test.ts
  packages/db/test/security`: 120 passed.
- `pnpm test:contract packages/db/test/contract`: 1,522 passed.
- `pnpm test packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/lifecycle/delete.test.ts`:
  18 passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks of 2,820 cases. `pnpm kpi:k4 --gate`: exit 0, 0 failed of 5,108 requests.
  Both wrote `autobuild/kpi.json` and `docs/KPI_LOG.md`.
- `node tools/checks/frozen.mjs`: 53 frozen files match the manifest.
- No vitest process is left.

## For later steps (not changed here)

- The builder's finding stands: `db:logs switch`, `db:storage revert` and `feed:reset` look once per tenant and hold
  no lock, so a copy or a window that begins while one of them writes that tenant is not stopped. Only `db:online` is
  covered both ways. TS6DS07a should take this up when it takes the lock `erp:online:meta`.
- After a switch to the standby, `feed:reset -- --all` exits 1 while a tenant is in its window, so
  `tools/standby/after-switch.mjs` stops at that stage until the move has ended.
- `tenant_moves_due_notices` does not look at `notice_hours`: a move scheduled with 0 hours of notice is announced
  like any other. Design 3.5 asks for nothing else; TS6DS10b should decide it with the sweep.
