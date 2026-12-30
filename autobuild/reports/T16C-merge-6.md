# T16C, merge 6: main 5656e4d24a (30 December 2026)

Parents: `a29ee27f94` (T16CS03 built, the open steps as patches) and `5656e4d24a` (`main` up to pull request 312: TUI18, TUI08, TUI05, T20D, TSI1, TIP1, TPO10, TVSP2, the billing repairs). Main changed 2,375 files since the common base `79c123d8e2`, T16C 213, both 39. Eleven conflicts; main's entries stand first, ours after them.

## Conflicts

- `.dependency-cruiser.cjs`: `automations`, then `stock`.
- `packages/config/src/feature-keys.ts`, `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts`: `automations.trials`, `automations.replay`, then `invoicing.core`, `inventory.core`. The title of the contract case names both pairs.
- `packages/db/test/client-role.extras.json`: main's four rights of the automations, then our seven tables.
- `packages/db/test/tenant-tables.test.ts`: 69 restore (main 65, ours 4 more), 71 keep (main's two more), 76 keep in all, two counters, nine transient, ten guard. The test passes with these numbers.
- `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`: both sides' keys are left out (`automations.*`, `invoicing.core`, `inventory.*`).
- `docs/DECISIONS.md`: main's text whole, then the sections of T15I and T16C. No line we added stands in main too; lines main itself has twice are as in main.
- `tools/contract-frozen.json`: main's, then `pnpm contract:record` ("nothing to record"). Main changed `docs/contracts/permissions.md` and `packages/config/test/contract/helpers.ts` alone, T16C `docs/contracts/records.md` and `docs/contracts/tenancy.md` alone, so no text was combined, each last CONTRACT line is true as it stands, and no new one was written.
- `tools/test/count-baseline.json`: see below.

## Merged without a conflict, and read

- By script: every file only one side changed equals that side, deletions and renames included. In every file both sides changed, all added and removed lines of both are there; the differences are the joined lines above.
- Eight files with test commits we had picked earlier equal main's (`ads-wire-google` two, `registry-databases`, `export-delete`, `tenant-tick`, `collect`, `builder-portal-roles`, `two-factor-tries`).
- The catalogues `en` and `ar-XB`, key by key: 7,131 keys, none lost.
- `packages/server/test/isolation/world.ts` is main's whole version plus our warehouse; its `fingerprint` is main's.
- `autobuild/ab.mjs` is main's; `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` and all our files under `autobuild/` are ours.

## What main brought that touches this track

- **New rules.** The checks `neutral-words` and `automations-registered` are new; no line of ours breaks them, and stock and invoices have no schedule and ask no model. `versions.ts`, `export-columns.ts` and the assistant's rule rows had our entries already. No migration of ours holds `platform_api.provision_tenant`.
- **Migrations.** New in main: platform 4400, 4401, 5980 to 5989, tenant 2001, 4402. Ours: platform 1605, tenant 1521, 1600 to 1603, 1606, 1607 (there is no 1604). Three databases of their own, without any workspace in them:

| Database | First | Then the merged folder |
| --- | --- | --- |
| empty | nothing | 291 files, no retry |
| ours first | 277 files of `a29ee27f94` | main's 14, no retry |
| main first | 283 files of `5656e4d24a` | our 8, no retry |

  The three schemas are the same afterwards: the same 291 names, and `pg_dump -s` has the same lines (compared sorted). What the data repairs of main (5984 and others) do to rows beside our tables was not tried here; their own tests passed.

## The count baseline

Main's, joined with our entries by script over the common base. Then 18 files, those T16C changes or whose cases come from its procedures and tables, were taken from the reports of the runs below. 150,272 tests in 3,439 files, 89 skipped, which are the sums of the entries. `taken` and `commit` are main's, since no whole run was made; `sources` says how it was joined.

This closes finding 1 of the review of merge 5 (five titles that no longer exist, the cases of T16CS02b) and finding 2 (the time). Open, and main's own: 73 files that ran here have cases that main's baseline does not know (3,010 more in all, such as those of T20D and TSI1), and it names six cases that no longer exist in `fair-use` (1), `screens` (2), `isolation/portal` (1) and `billing/webhooks` (2). Those entries were left as in main. `count.mjs --compare` fails on the six until main writes its baseline anew.

## What was run

On a PostgreSQL of its own, one Vitest command at a time, one worker, two from 08:21 UTC.

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile --prefer-offline` | 0 |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, on the finished tree | 0 each |
| `node tools/checks/frozen.mjs` | 0, 54 files |
| `packages/api-contract` | 242 passed |
| `packages/db/test` | 5,197 passed, 19 failed; see below |
| `packages/config/test` | 1,979 passed |
| `packages/server/test/{inventory,invoicing,billing-stage}` | 359 passed |
| `packages/server/test/assistant` | 1,520 passed |
| `packages/permissions/test` | 21,305 passed |
| `packages/records/test` | 4,409 passed, 4 skipped (all in files of main) |
| `packages/server/test/{procedures,permissions}` | 1,721 passed |
| `packages/server-admin/test/{lifecycle,restore}` | 679 passed |
| `packages/server/test/isolation` | 4,899 passed |
| `packages/server/test/billing` | 1,058 passed |
| `packages/db/test/registry`, `regions/role-safety`, `migrate/repair-5984` again | 166 passed |
| the frozen contract tests, `ERP_CONTRACT=1` | 3,791 passed in 36 files |
| the other test files T16C changes (18) | 252 passed |
| `packages/server/test/{jobs,connectors,support,automations}`, `packages/industry-packs`, `tools/{checks/test,test,seed}`, `packages/server-admin/test/export-delete` | 3,677 passed |

**The 19 failures** were in six files of main (`dispatch`, `no-leak`, `pools`, `registry`, `role-safety`, `repair-5984`), all in cases that expect a wrong password to be refused. The new cluster had been made with `trust`, which refuses none. Its `pg_hba.conf` was set to `scram-sha-256` for the roles of the platform, as on the usual cluster, and the files ran again whole: all passed. No test, check or limit was changed. The runs from `api` to the start of `config` were made before that.

## Not run

- The whole `pnpm verify`, the browser suites, `*.slow.test.ts`, the test on a replica, `test:split`, `kpi:k1`.
- The test files of the folders not named above, which only main changed.
- The code of the open steps' patches (`autobuild/wip/T16CS*.patch`). Only whether they apply was tried, in the order 17, 06b, 15, 01b, 07a, 07b, in an index of its own. As before the merge all do, but for two hunks: T16CS17 in `docs/KPI_LOG.md` and T16CS07a in `tools/contract-frozen.json`. With `git apply --3way` these two files are left as conflicts to settle by hand. The patches were not changed.
