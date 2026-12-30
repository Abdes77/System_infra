# TS6B: merge of main 37dc321c4c (TADY, prepaid advertising money, pull request 314)

One merge commit, parents 642c9c442d and 37dc321c4c, "TS6B: merge main 37dc321c4c". Not pushed. `ab.mjs` was not run. No full `pnpm verify`, no K1, no browser suite. No independent review yet.

## What main brought

Seven migrations (platform 4106, 4172, 4173; tenant 4105, 4107, 4108, 4109), four tenant tables, two jobs (`advertising.funds`, `advertising.funds-closeout`), the staff procedures `advertisingFunds.*` with a page in the staff app, a branch in Stripe's webhook, three alert rules, a stage of the deletion that settles the money first, and the tools `kpi:ads-funds` and a larger Stripe stand-in.

## Joined

- **docs/KPI_LOG.md**: main's file with this track's six rows of its own. Main's 24 December rows and ours were the same rows at two places; a plain union would have held them twice. Every row of both sides is there once; against main the file only gains.
- **packages/api-contract-admin/test/contract.test.ts**: only the title of the first case conflicted. It names both sides' groups (`databases`, `advertisingFunds`); the list it compares, joined by git, holds both. Nothing was removed.
- **autobuild/.** plan.json, state.json, SPEC.md, steps and reports are this track's; autobuild/archive and autobuild/kpi.json are exactly main's.
- `pnpm install --frozen-lockfile` passed as joined. No frozen file needed a new record line.
- The migrations clash with no number of ours and are applied to the local databases by `pnpm db:migrate` and by the test run (`erp_multi_*`, `erp_moved_*`). 4172, 4173 and 4107 replace check constraints by wider ones; no table or column is dropped or renamed.

## Repaired

1. **A missing region guard in Stripe's webhook** (`packages/server/src/advertising/funds/events.ts:105`). The platform's own Stripe account has one event address, the EU's. An event about an advertising invoice of a tenant another region serves met the refusal of the pool, the webhook answered 500, and Stripe would have sent it again for days. It is now dropped with 200 and the line `region.misrouted`; nothing of the tenant is opened. The jobs of the tenant's region read the invoice themselves.
2. **The same for an invoice whose customer leads to no tenant and whose metadata names a tenant of another region** (`packages/server/src/advertising/funds/alarmed.ts:83`): staff are told, as for a deleted tenant, and the webhook answers 200.

Tests: two cases in `packages/server/test/advertising/funds/events.test.ts`, "a tenant another region serves". Both are red (500) with main's two files and green with the repair. Written down in docs/DECISIONS.md, docs/RUNBOOK.md ("A request reached the wrong region") and as finding `TS6B-F26`.

## Looked for, nothing to repair

- No new list of databases, no use of the queue's login, no queue figures. The search of the brief hits only `getTenantDb`, tests, DOM events and the stand-in's own `dispatch`.
- The two jobs go through `defineSchedule`, whose sweep is per region. Their isolation cases are in `packages/server/test/isolation-jobs/advertising-funds.ts`, those of the procedures in `isolation/advertising-funds.test.ts`.
- The staff procedures open a tenant by `staffTenantDb`. The new alert rules read platform rows only.
- The deletion looks at the region (`other_region`) before it settles any money, and again before its line.
- `tools/kpi/ads-funds*` makes a local database of its own.

Read whole: the migrations, the changes in packages/db/src and packages/server-admin/src, the job, the sync, the events and the deletion of the money. Not read line by line: the pages of the staff app, the arithmetic of the ledger, the invoice and refund code, the stand-in, the measuring tool.

## For the reviewer

1. `events.ts:105` and `alarmed.ts:83`: is only `WrongRegionError` swallowed? A list of databases that cannot be read must still answer 500.
2. What a dropped event costs in another region: up to 15 minutes for a payment, up to a day for a dispute, and an invoice older than 150 days is not read at all (`TS6B-F26`). It is not in `OPENING_WAITS_FOR`.
3. `packages/server-admin/src/lifecycle/delete.ts`, joined without a conflict: this track's words on `other_region` and main's `holdForFunds`.
4. docs/KPI_LOG.md: the place of the 16 rows of 24 December is main's.

## Checks

`pnpm typecheck`, `pnpm lint`, `pnpm check`, `node tools/checks/frozen.mjs --reviewed`: exit 0 on the final tree.

Tests, one run: 218 files, 6,539 tests, all passed, none skipped (706 s). It held every test file main changed or added (without `*.live`), those both sides changed, and packages/server-admin (contract, coverage, export-delete, lifecycle, restore), packages/server (regions, billing, health; isolation: client-functions, client-role, registry-worker, regions, jobs, tables, platform-api, staff, definer-temp-types), packages/db (regions, queue-figures, migrate) and packages/jobs/test/region*. `registry-worker.test.ts` was green.

Not run: slow files, split mode, `*.live` tests, KAD15 and KAD16, K1 to K7, the browser suites (main changed `e2e/a11y/admin.spec.ts`).
