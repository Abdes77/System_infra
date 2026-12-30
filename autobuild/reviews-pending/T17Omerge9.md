# T17O merge 9: the closing line for T17OS04 (T15I at 5b5a65e84d, T17OS04, the reviewed line test)

Branch `t17o-close-04` in `/home/user/t17o-s03`, on 5e03383f38. Local only, nothing pushed. No test was started and no database was touched: every statement about a test below comes from reading it.

| Commit | What |
| --- | --- |
| A `da2ac96394` | the merge, parents 5e03383f38 and 5b5a65e84d, both holding main ce3475a2dd |
| B `16a1e4d793` | T17OS04: db713a19df, ecfc52bf0f and 0cc0412d07 as one commit, adjusted to T15I |
| C `489fe09a51` | `packages/records/test/documents/operational-lines.test.ts` of 58446c0316, one answer made exact |

One test case is known to be red (see B). A and B alone are also red in the old `operational-lines.test.ts`, which expects `document_posted` for a stale removal; C mends it.

## A: conflicts (18 files; T15I's entries first, ours last)

| File | Resolution |
| --- | --- |
| `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` | ours |
| `autobuild/FABLE_OWED.md`, `FINDINGS.md`, `docs/KPI_LOG.md` | both sides |
| `docs/DECISIONS.md` | T15I's block, then "Final build, track T17O" as last heading; two CONTRACT lines and one line on the merge at its end |
| `docs/contracts/tenancy.md` 1.4 | both sides; the same hash as in the earlier merge d30908301b |
| `docs/contracts/records.md` | T15I's 6.9, 6.10, 6.11 and 6.17 (T15IS17a), with the two sentences of T17OS03 at the end of 6.9; they do not contradict each other |
| `tools/contract-frozen.json` | written by `pnpm contract:record` from the merged files |
| `packages/api-contract/test/contract.test.ts` | T15I's title, with `invoicing.core` and `purchasing.orders` last |
| `packages/db/src/schema/tenant.ts`, `src/tenant-tables.ts`, `test/tenant-rows.ts` | both sides |
| `packages/db/test/tenant-tables.test.ts` | 67 restore, 75 keep (80 with the five counted apart), two counters, nine transient, twelve guard (7 of main, `invoicing_payments`, our 4); 170 tables |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | both feature keys left out of the plan features |

Not in conflict, but settled by hand:

- `tools/test/count-baseline.json`: T15I did not change it, so the sum is ours, 156,706 tests in 3,467 files; only the feature-key title in it was renamed. T15I's new and renamed tests are not in it.
- `autobuild/kpi.json`: K1 and K4 ours, K2 T15I's. K1 says 163 tables, the tree has 170.
- T15I's own run files (steps, reports, hand-over) were kept. The earlier merge took 204 of them out; that was a finding of review ffd9809003, for our pull request would then delete them in main.
- The repair 963c6bc378 was not needed: this state of T15I deletes no file of main, and `autobuild/archive` does not differ from main.

## B: T17OS04 on T15I's newer state

| File | Adjustment | Reason |
| --- | --- | --- |
| `templates/crm/objects/product.json` | `purchase_price` 90 to 100, `default_supplier` 100 to 110 | T15I's `service_place` has 90 |
| `packages/server/test/crm-template.test.ts` | `service_place` before our two in the list of product fields | the same |
| `packages/server/test/device/open.test.ts` | T15I's reading of the tagged fields from the template stays; our list is checked as contained in it | T15IS17 tags `product.unit_price` too, so our list is no longer all of it |
| `packages/server/test/assistant/grounds.test.ts` | our four tables join the closed list (as in 7ba2cb5552) | not in the three commits; red without it |
| `docs/DECISIONS.md` | the 12 lines of T17OS04, and one on these adjustments | |

All else is as on the building line, compared patch against patch. Of T15I's tests only the two allowed ones were changed, as before. The reports and reviews of the step were not brought.

**Known red, left alone:** `packages/config/test/templates/crm-financial-tags.test.ts`, case "names those of `product`". It wants `unit_price` as the only tagged amount of a product; `purchase_price` carries the tag by our design D9. It is T15I's file and outside the two allowed. The fix is line 36: `product: ['unit_price', 'purchase_price'],`. The gate stays red until that is in.

## C, and the other tests against T15IS17a

- The case "operational locks" allowed two answers for a stale removal of a fixed line or order. The store now judges the version first and a removal is never merged, so exactly `CONFLICT` is expected. A stale save is merged with the system's and stays `document_posted`; a new line names no version.
- Every other refusal in that file names the stored version, so `document_posted` holds.
- The tests of T17OS02, 03, 06b and 04: the writes on a fixed document in `crm-template.test.ts` name the stored version, and `purchasing/support.ts` reads it before each write. `purchasing-guards`, `registry`, `triggers`, `part-17`, `context` and `support.test.ts` ask the store for no such refusal. Nothing to change.

## Silent conflicts

- **Template**, read by a script with the real parser: 20 types, 322 objects, no id and no order twice, no stack issue with or without purchasing. The upgrade from the CRM without purchasing plans 71 items without an issue; `company` and three roles (`admin`, `finance`, `viewer`) change.
- **Roles:** no role has a role-wide `tagRules` or a tag rule on a type. The viewer hides every tagged amount by field; `sales` keeps `unit_price`, has no rule on the four types, and reads `purchase_price`, as decided in T17OS04.
- **Money without the tag:** `deal.amount`, `quote.total`, `quote_line.unit_price` and `quote_line.amount`, as in main.
- **Tables:** restore kinds, export columns, client role and row factories hold both sides. `restore/versions.ts` names only `invoicing_settings`; ours are `guard`.
- **Migrations:** 1520 and 1521 of T15I, 1700 to 1702 ours.
- **Features:** both keys are off and in no helper plan.
- **`owner_id`:** T15I adds no caller to the list.
- **The assistant's rule rows:** none needed, for purchasing has no procedure yet.
- **T15I's loops over the schema** (`part-15-invoicing`, `calculate`, `financial-tags`, `hidden-state`, `invoicing-upgrade`): read, none closed against our types.
- **Erasure and page budgets:** only searched for names; no list there names the invoice or purchasing tables.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install --frozen-lockfile --prefer-offline` (on A) | 0 | lock file unchanged |
| `pnpm typecheck` (on the content of C) | 0 | 63 of 63 |
| `pnpm lint` (on C) | 0 | 62 warnings, 45 notes, no error |
| all entries of `tools/checks/index.json` but `deploy-build`, one by one (on C) | 0 | none red; `selftest` 292 fixtures of 49 checks |
| `node tools/checks/frozen.mjs --reviewed` (on C) | 1 | one line: `autobuild/reports/T17OS03.review.md` is missing; it waits in `reviews-pending` of the building line |

## To run once the database is free

`pnpm db:migrate`, `pnpm db:migrate --target test`, the check `deploy-build`, then, likeliest reds first:

1. `packages/config/test/templates/crm-financial-tags.test.ts` (one case known red)
2. `packages/records/test/documents/{operational-lines,stale-version,store-writes,dry-writes}.test.ts`
3. `packages/server/test/crm-template.test.ts`, `packages/server/test/device/open.test.ts`, `packages/server/test/assistant/{grounds,reactions}.test.ts`
4. `packages/config/test`, `packages/server-admin/test/{invoicing-upgrade,crm-upgrade,crm-upgrade-today,crm-upgrade-quote-lines}.test.ts`
5. `packages/db/test/tenant-tables.test.ts`, `packages/api-contract/test/contract.test.ts`, `packages/server/test/billing/plan-keys.test.ts`, `packages/records/test/owner/callers.test.ts`
6. `packages/server/test/{purchasing,invoicing,isolation}`, `packages/permissions/test/matrix/part-15-invoicing.test.ts`, `packages/server-admin/test/{restore,lifecycle,export-delete}`, `tools/seed`

## Not verified

- No test, migration, seed, browser suite, K1, K2, `deploy-build` or `pnpm verify` ran on any of the three commits, and nobody has reviewed them independently.
- `count-baseline.json` was not compared with a run. It still has old titles of tests that T15I renamed, and of `tenant-tables`.
- K1 has to be measured anew.
