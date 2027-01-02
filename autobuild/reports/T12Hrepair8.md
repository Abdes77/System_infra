STATUS: DONE

Repairs after the two merge reviews of track T12H (`T12HmergeMain8.review.md`, `T12HmergesOwed.review.md`), on `e4cb0f58b8`. Each was red first. They change what a role may do in a tenant database, so an independent review that did not see this work is still owed before they ship. T12HS08b, the plan and the briefs were not touched.

## What was repaired

1. **Owed review, SHOULD 1: nothing was taken while nothing may be given** (`packages/db/src/ops-reach.ts`). When `erp_ops` is not a safe role, or `erp_admin` not a plain one, `followInFile` and `passOnce` now still take from `erp_ops` what it holds beyond `erp_admin`: rights, grant options, default privileges, policies, and on the platform side what is beyond its list. Nothing is given.
   - The run names, one line each and at most 20, what no revoke takes (a right through a membership).
   - A restrictive policy takes rows away, so `erp_ops` is never taken out of one while it is not safe, and is put into one that names `erp_admin`.
   - Default privileges: those beyond `erp_admin`'s are taken, in the transaction of the file that narrowed them, so the next file's table comes without them. **Those equal to `erp_admin`'s stay**, so a new table still comes with them, and the run says so. That was my choice; the reason is in `docs/DECISIONS.md`.
   - While `erp_admin` lacks usage on `tenant` or `tenant_fn` nothing is taken, as before: its rights are no measure then, and the run fails with that reason.
   - Cases: the new `packages/db/test/ops-role/not-safe.test.ts`, in a cluster of its own: three reasons, `4105` itself on a role that was safe and then is not, a run without a file, a role whose right no revoke takes, the broken state A.
2. **Merge 8, L1: rights taken from `erp_admin` by name.** `tenant/4582_experiments_and_stage_narrowed.sql` takes them from `staff_reach.staff_role()` for `experiment_events`, `experiments` and `restore_stage`. Cases in `narrowed.test.ts`: state B with the give-back, state A unchanged, and a database in which every file after 3001 arrived in state B against a new one: same rights of `erp_ops`, and of `erp_admin` after a give-back. A later file of that kind without its narrowing file fails there.
3. **S1:** the record line at the end of `docs/DECISIONS.md` names the clause (§2.5), the reason and the review. The contract file and its hash are unchanged.
4. **S2:** `packages/server-admin/test/restore/state-b.test.ts`: the engine runs a dry run and the real run to `done` in state B, on a snapshot taken in state B. The rows of the point are back, no kept row is gone, the other tenant is untouched, the state is whole. With the rule of 3815 in place of 4581 it ends `failed`, `invalid_table` (tried with a copy of the test, removed).
   - **What it does not cover:** the request itself. `requestRun` opens the tenant as `erp_admin` until T12HS09a, so the case leads the database back to state A for the two requests only.
5. **Owed review, LATER 2:** the audit row and the event `jobs.rebuilt` name the role the database answered (`client`, `admin`, `ops`). Cases in `packages/jobs/test/reach.test.ts` and in the restore above.
6. **L2:** `tools/checks/migrations.mjs` refuses a file that makes `tenant_fn.rule_of_restore` again without asking `staff_reach.staff_role()` in the function, and one that stands before 4581. Two fixtures, three cases, one sentence in `docs/HOWTO.md`. Not seen by it: which of two files behind 4581 is the newer one.
7. **L4:** a migrate run in state B says of 3811 to 3815 that they take nothing from `erp_admin`, but that code of them which asks what it may do finds no right. A `revoke` whose roles the text does not show counts as taking. Cases: `named-files.test.ts`, `narrowed.test.ts`.

## Red before

| Case | Before the repair |
|---|---|
| `not-safe.test.ts` | 5 of 6 failed; on `ads_funds` `erp_ops` held `UPDATE` and `DELETE` too. The sixth guards what was right already |
| `narrowed.test.ts` | the cases of 4582 and the line about 3811 to 3815 failed |
| `reach.test.ts` of jobs | `admin` where `ops` is expected |
| `state-b.test.ts`, with the rule of 3815 | `failed`, `invalid_table` |
| `migrations-roles.test.ts` | both cases that must fail passed the check |

## Commands

| Command | Result |
|---|---|
| `pnpm db:migrate`, `--target test`, `--target split`, in turn | exit 0 each |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, in turn | exit 0 each (the check selftest has both new fixtures) |
| `node tools/checks/frozen.mjs`, `--reviewed` | exit 0, 54 files |
| `vitest run packages/db tools/checks tools/db` | exit 0: 289 files, 6,660 tests |
| `vitest run packages/jobs` and of `packages/server-admin/test` `restore`, `ops`, `lifecycle`, `overrides`, `upgrades` | exit 0: 100 files, 1,200 tests; 1 file with 3 tests skipped by its own conditions |
| `ERP_TEST_ENV=split`: `packages/db/test/restore` and `ops-role`, `state-b`, `swap`, `reach` and `rebuild` of jobs, isolation `tenant-restore` | exit 0: 22 files, 369 tests |
| `vitest run tools/jobs tools/test/vitest-projects.test.ts`, isolation `tenant-restore` | exit 0: 3 files, 113 tests |

Not run: the whole `pnpm verify`, the slow and the browser suites, any hosted database.

## For others

- **T12HS17:** tenant `4582` belongs into the list of the track's migrations, with 4580 and 4581. Free numbers of the block: 4583 to 4599.
- **T12HS09a:** once the request opens by the reach, `inStateA` in `state-b.test.ts` goes away and the case covers the request too.
- **T12HS16b:** §1.7 of `docs/contracts/tenancy.md` says an unsafe `erp_ops` "is given nothing". That what it holds beyond is taken could stand there when the clause is next opened; I left the frozen file alone.
- **TS10B:** the new check refuses a file of its block 38xx that makes the restore rule again.

Deviations: none.
Skipped: none; no live check belongs to this.
Searched for existing code: nothing here is generic; all of it is the track's own isolation code.
