# TPO1S12b · What must be gone when the feature or the company goes

## Outcome

When a company loses the feature, by whatever way, its data with a life span goes within one round of the sweep; one company that fails holds up no other; a company
under deletion is left alone.

## Read

- docs/design/part-58.md 7.8 "Life spans" (last sentences); autobuild/SPEC.md Q58.111, last sentence; packages/server-admin/src/posts/expire.ts (TPO1S12)
- packages/server-admin/src/procedures/overrides.ts lines 195 to 290, plans.ts lines 225 to 290; packages/server/src/billing/events.ts line 143 and change.ts line 257 (`tenant_set_plan`, where staff code cannot run)
- packages/server/src/middleware/allowance.ts lines 55 to 80; packages/server-admin/src/lifecycle/operations.ts lines 205 to 225 (`deletionRunning`); experiments/close.ts lines 10 to 30; tenant-access.ts lines 1 to 20

## Owns

- packages/server-admin/src/posts/{expire,feature-off}.ts; one call each in procedures/overrides.ts (`setFeature`, `setPlan`) and plans.ts (`setFeature`); packages/server-admin/test/posts/feature-off.test.ts; an addition to test/export-delete/export-delete.test.ts

## Do not change

- What the staff procedures answer; the client side's billing.

## What to build

- **The sweep looks for itself.** The spec has the staff side call `onFeatureOff`; that cannot see every way: a plan changed by the payment provider's event or by the
  company runs in the client's process. So the part also empties **fully** (`all: true`) every entry whose company lacks the kind's feature or `posts.core`, whatever
  `due_at` says. It walks the entries in slices with a cursor. The features come from `platform_api.tenant_runtime`, that is **before** the stage of billing: a company in
  `restricted` keeps its rows to their hour. They are read again directly before the emptying (DECISIONS line: an addition to the spec).
- **`onFeatureOff`** is the quick way: called after the staff transaction has committed, for one company, for a changed plan of one company, and for every company of a plan
  that lost the feature (in slices; the rest is the sweep's). It cannot undo or fail the staff change.
- **A company that throws, or whose database hangs**: a code is reported, `looked_at` is set, the others of a silent database are passed by in this tick (`answerOf`), it comes again.
- **A company that is being deleted** (`deletionRunning`) is left alone: a row of audit written now would come after the end of what is kept. One whose deletion failed is
  swept again. `TenantNotFoundError` removes the entries only `where not exists` the company.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S12b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S12b.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S12b.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S12b: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Find a fifth way in which a company loses a feature (a trial that ends, staff's tools, a script in `tools/`) and check that the sweep sees it.
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S12b.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- the feature is taken in each of the four ways (`overrides.setFeature`, `overrides.setPlan`, `plans.setFeature`, `tenant_set_plan` from the client's side) and nothing else is called: rows gone after one round
- `restricted` with `readonly_features: []`: rows stay to their hour; off and on again between list and visit: rows that are not due stay
- the company's database is away: the staff change stands and answers as before; rows gone when it is back
- three failing entries that are the oldest, a budget for three visits, one good entry: gone after two ticks
- during the phase `purge` no new row in `tenant.audit_log`; after `deleteTenant` no row with this id in `post_switches`, `post_costs`, `post_expiries`

## Out of scope

- The functions that empty (TPO2, TPO6, TPO7).
