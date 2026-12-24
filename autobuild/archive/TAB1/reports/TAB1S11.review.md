# TAB1S11: review (Review F)

Model: fable

Verify: exit 0 in 1678 s

The independent review of `docs/REQUIREMENTS.md` section 12 for the test engine: this step, TAB1S03, S04, S06, S08, S08c, S09a, S09, and of TAB1S07 the files `tenant-units.ts` and `open.ts`. One fault found, in this step's own repair, and repaired with two cases. No attack on tenant isolation or on the staff permissions succeeded. No migration was written, and `experiments_open` was not replaced.

## Found

1. **Medium, repaired: `mend-index` did not ask the budget of the tick inside a tenant.** The new step read every index row of a tenant and wrote each wrong row with a statement of its own, without looking at `ctx.left()`. How many index rows a tenant has is not limited (`experiment_index_put` takes any test id the index does not know, attack 1), so one tenant with many wrong rows held the fleet tick past its budget (12 or 20 s) and past the lease of the part (120 s), and the parts after `experiments` (credits, health, sweep) got nothing of that tick. `upkeep` beside it already follows the rule of `PlatformTickStep.run` ("no unit of work begins with less than `FLEET_STOP_MARGIN_MS`").
   - Changed: `packages/server-admin/src/experiments/steps/mend-index.ts`. `mendIndexRows(tenantId, enough)` asks `enough` before every page and before every write and answers `{ units, left }`; the step hands `left` to the walk, so the next tick begins with the same tenant.
   - Cases, in `packages/server-admin/test/experiments/tick.test.ts`: "stops inside a tenant when the budget ends, and goes on with that tenant at the next tick" (against the code as it was the step answers 4 units and no `stopped`), and "reads no page of a tenant without a budget".
   - Record: one line `TAB1S11 (review)` at the end of `docs/DECISIONS.md`.
2. **Low, not changed: the fleet part can still be kept busy.** A process of a tenant that writes index rows without end gives `mend-index` work at every tick, within the budget now. The same holds for `experiment_unit_note` (any number of units of an open platform test). Both are the trust in a tenant's process that `docs/contracts/tenancy.md` section 3 names; a limit belongs to the guard and limits of TAB3.
3. **Low, not changed: the builder ran `node autobuild/ab.mjs --help` once** (its own report says so). `git status` shows nothing under `autobuild/` or `.claude/` but the orchestrator's `state.json`, the reports and `kpi.json`.

## TAB1S03

Verdict: no fault. Read 4300 and 4301 as they are now, with 4304 and 4305, and the catalogue of the test database.
- Rights: `erp_client` holds nothing on the five `platform.experiment*` tables; `erp_admin` holds the four verbs, without UPDATE and DELETE on the events and without DELETE on `platform.experiments`; nobody but the owner holds TRUNCATE. The three tenant tables have row-level security on and forced, both app roles hold no UPDATE or DELETE on the events and no DELETE on the tests.
- Guard: versions are compared by place as `jsonb` without `droppedAt` and `dropCode` at the top level only, so reordered keys are no change, a version added, taken away or moved is refused, and JSON `null` or a non-list is refused by the check of the column. A draft is free; a started test cannot become a draft again (`started_at` is guarded, and `experiments_draft_check` ties it to the state). A move to another tenant is refused by the policy for every role without `bypassrls`.
- Events: the trigger refuses every update and every delete but the owner's; `tenant_fn.purge_tenant` runs as the owner. A restore keeps the three tenant tables and the index live (`tenant-tables.ts`, `restore/outside.ts`), so no restore goes past the guard. The deletion of a tenant takes the index rows and the switch away after the tenant's row.

## TAB1S04

Verdict: no fault.
- The four functions are `security definer`, owned by `erp_migrator`, `search_path = pg_catalog, platform, pg_temp`, every type qualified, revoked from PUBLIC and granted to `erp_client` and `erp_admin` by name; 4304 repeats the grants.
- Nulls: no tenant is `TENANT_NOT_FOUND`, no test or `rev` is 23502 with the caller's own values, no unit is `INVALID_UNIT`, no stage, version or share is `INVALID_DRAW`, no test id answers no row. A very long unit is compared and refused, never stored. A repeated call answers the stored row and writes nothing.
- What they reveal: `experiment_off` one boolean; `experiment_index_put` that a test id stands under another tenant (`TEST_TAKEN`), never which; `experiment_unit_note` the six fields of a unit named in full, never whose it is.
- Locks in `experiment_unit_note`: a call locks the visitor's row, inserts, then updates only the row it locked; after its insert it waits for nothing. With one call per transaction no two calls wait for each other in a circle; I found no order of two takeovers, or of a takeover and a new unit, that does. The clock is the database's `now()`, the start of the caller's transaction.
- Trusted, as the contract says: any stage of the test whose share fits is taken (not only the newest), and SQL checks only the length of a unit (the wrapper's `checkUnit` refuses `@`).
- The frozen file `packages/db/test/contract/platform-api.test.ts` changed in this step: `experiments_open`, `experiment_unit_note`, `experiment_index_put` and `experiment_off` were added to its list `FUNCTIONS`. That is right: the test compares this list with every function of schema `platform_api` in the catalogue, the four are functions the client role may call and each has its row in `docs/contracts/tenancy.md` section 3; nothing was taken from the list and no assertion changed. Its record line is in `docs/DECISIONS.md` (CONTRACT 2026-12-23, sha256 fe8fca61…).

## TAB1S06

Verdict: no fault. Every statement of `tenant-store.ts` names `tenant_id` with the id of the `TenantDb` it runs in; an id that is no UUID is `not_found` before SQL; a move is one `commitChange` with the row locked in `validate`; the index row is written after the commit and outside any transaction. `resendIndexRows` reads the tenant's own rows and sends only those. A person of the tenant is refused before the look at the key.

## TAB1S07 (`tenant-units.ts`, `open.ts`)

Verdict: no fault. `noteTenantUnits` reads the test and writes the units with `tx.tenantId`; a test of another tenant is `not_found` before anything is written. `openTenantTests` keeps one slot per tenant id; the read of a slot uses the `TenantDb` of that tenant, a failed read answers only the list of the same slot, and a slot pushed out while its read runs is not handed to another tenant. Lists are frozen deeply.

## TAB1S08

Verdict: no fault. `closeAndLook`, `upkeep` and the hourly job work on the `TenantDb` of the tenant they were given; the payload of a job is not read. A process killed between a stop and its index row leaves a row that `resendIndexRows` (and now `mend-index`) writes. A database that does not answer is passed by after 5 s, and its other tenants in the same tick.

## TAB1S08c

Verdict: no fault. 4304 and 4305 are `create or replace` with the grants repeated; the takeover of a visitor that names the same person and still counts matches the row in `docs/contracts/tenancy.md`. Still open, as it said: a test whose index writes all failed and whose tenant then loses the feature is not closed.

## TAB1S09a

Verdict: no fault. Each half looks for its own row under an advisory lock in its own transaction, so 20 looks at once leave one record, and a failure after the tenant's half is made good at the next look; when either half throws, the caller answers nothing of the test. The transaction of the staff audit uses its own `tx` only. `notify` reads `tenant_runtime` inside the tenant's change: that asks the platform pool while holding a connection of the tenant pool, another pool, and no platform transaction here waits for a tenant connection, so it cannot hang in the way the brief names. Still open: the staff-audit lookup has no index.

## TAB1S09

Verdict: no fault. Three procedures need `experiments.read`, five `experiments.manage`, none `experiments.limits`; 4302 adds `experiments.read` to `support`, as `STAFF_ROLES` says. `list` with a tenant, `get` and `events` go through `lookInto` after their ids and cursor were checked. `movePlatform` and `switch` do everything on their own `tx`. A refused move of a tenant's test leaves no row and tells a member with `experiments.manage` whether the test exists, is open and which `rev` it has: no more than `platform.experiment_index` shows to `experiments.read`.

## TAB1S11

Verdict: sound after repair 1 above.
- The two repairs of the builder hold. `REDACTED_INPUT` now keeps name, subject and key out of `platform.staff_audit`; the target of the row is `tenant:<id>` or `experiment:<id>`, never the key. `mend-index` reads the index first and the tenant second and writes only over the `rev` it read: a true row is never ahead of the tenant at that moment, and a row of no test cannot be a true one, because a row is put only after its test was committed and nothing but the owner deletes a test.
- The attack cases are honest: read in full for attacks 1 to 8 and the head of attack 9. They run against the real database and roles, compare a fingerprint of B before and after, and search the mark in every table outside schema `tenant`. Nothing was weakened; existing cases of the isolation suite are unchanged.
- No frozen contract file changed in this step. Nothing copied (rule 14: nothing generic). No screen.

## Ran

- `pnpm test packages/server/test/isolation/experiments.test.ts packages/server-admin/test/experiments packages/db/test/security`: exit 0, 15 files, 336 tests (334 before the two new cases).
- `packages/server-admin/test/experiments/tick.test.ts` with `ERP_TEST_ENV=split`: exit 0, 25 tests.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks (2590 cases, 0 failed; tables 99 of 99, procedures 225 of 225, jobs 50 of 50). `pnpm kpi:k2 --gate`: exit 0, 100% (13003 of 13003).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `bash autobuild/steps/tab1-verify.sh start TAB1S11.review`: `VERIFY-END exit 0 in 1678 s`, 1,627 files, 63,180 tests, on the final code; nothing outside `docs/` and `autobuild/` changed after it.

## For later steps

- TAB3: `mendIndexRows(tenantId, enough?)` now answers `{ units, left }` instead of a number. No start, store or closing was changed by the review.
- TAB3: no deadlock follows from the present lock order. A platform start locks its test's row and then the advisory lock of the subject; nothing takes them in the other order, and two starts of one subject hold two different rows. A tenant's start locks its row and then meets the unique index of open tests, whose holder waits for nothing. A lock taken by the limits before the test's row would be the first to make a circle possible.
- TAB3: `startGate` and `stageGate` are handed the open transaction. A limit read through `authDb()` or `platformApi()` instead of that `tx`, inside `movePlatform`, is the hang of the shared pool of 4; there is none today.
- Open as before: the test of a tenant whose index writes all failed and who then lost the feature; no index for the staff-audit lookup of `noteStaffRead`; the K1 and K2 rows of `docs/KPI_LOG.md` were written by hand from the output of the commands.
