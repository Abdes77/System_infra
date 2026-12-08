# Spec of track T14R: reference exchange rates

Part 14 of `docs/plan/BUILD_ORDER.md`, second piece of work group L1 of `docs/plan/ROADMAP.md`.
The design is `docs/design/part-14.md` (D1, D7, D15, sections 3.1, 4.1 "Rate adapter", "Fetch",
"Loader", "Live check", 5 cases 1 and 2, 8, 9); it holds the exact names and this spec points at
them. Step ids are `T14RS01` to `T14RS07`. Migration: platform `1400_money_fx_rates.sql`; no
online step. Branch `claude/final-build-t14r`. Needs: nothing; it starts on `main` as it is (the
MVP and track T00).

Words: the *ECB* is the European Central Bank, which publishes once each working day how many
units of about 30 currencies one euro is worth (*reference rates*). The *stand-in* is the
adapter's `fixture` source: fixed rates, no network.

## Where the track starts

- No exchange rate exists anywhere. The platform database (`packages/db/migrations/platform/`)
  holds functions in schema `platform_api` that the client role may run, each granted by name
  (`0003_platform_api.sql`); `usage_add` shows the pattern of a write function that checks its
  whole input and raises `INVALID_BATCH`; `job_cursor_get` and `job_cursor_set` keep cursors.
- `packages/db/test/client-role.extras.json` lists grants beyond the frozen allow list; the K1
  suite (`packages/server/test/isolation/platform-api.test.ts`) fails for a client-executable
  function without an entry in `packages/server/test/isolation-inputs/platform-api.ts`.
- `packages/server/src/cron.ts` holds `jobs: CronJob[]`, called every minute by
  `/api/internal/cron` for every tenant with a budget of about 20 seconds. Track T02A (running)
  keeps that list for platform-wide work (`docs/design/part-02.md` 2.8, 2.9); if it merges first,
  this track merges main and adds its entry to the list as it stands.
- Adapters live in `packages/server/src/adapters/` and are exported from its `index.ts`. Live
  checks are `packages/*/test/live/<name>.live.test.ts`, run by `pnpm test:live <name>`.

## Requirements

- **Q14.10 The table and the functions.** `1400_money_fx_rates.sql` creates `platform.fx_rates`,
  `platform_api.fx_rates_put` and `platform_api.fx_rates_on` exactly as design 3.1, with
  `EXECUTE` granted by name to `erp_client` and `erp_admin` and no grant on the table.
  `pnpm db:migrate` passes twice and the migration check passes. `PlatformApi` has
  `fx_rates_put(provider, batch)` and `fx_rates_on(provider, day)` with the types of design 3.1;
  rates are strings end to end and `fx_rates_on` returns them without trailing zeros.
  `client-role.extras.json` has the two lines.
- **Q14.11 The function refuses everything else.** Tested as `erp_client` in
  `packages/db/test/platform/fx-rates.test.ts`: each refusal of design 3.1 gives `INVALID_BATCH`
  and writes nothing (the batch is all or nothing); a second put of a stored day inserts nothing
  and changes nothing; `fx_rates_on` gives the latest day not after the asked day, nothing when
  none is stored, `UNKNOWN_PROVIDER` for another provider; `erp_client` gets `42501` for
  `select`, `insert`, `update`, `delete` on `platform.fx_rates`.
- **Q14.12 The adapter and its stand-in.** `packages/server/src/adapters/fx.ts` as design 4.1:
  `fxAdapter(env)`, `parseEcbXml`, the three sources of `FX_SOURCE`, the defaults by `NODE_ENV`,
  `FX_ECB_URL`, the 10-second timeout, the 20 MB limit, redirects only to the same host, and the
  refusals of a text without a day or with a day of fewer than 20 currencies. Tests read three
  fixture files under `packages/server/test/money/fixtures/` (a daily file, a 90-day extract, a
  malformed file) and a fake `fetch`; no test uses the network. The `fixture` source gives 30
  currencies for each of the last five weekdays before the given time. Vendor detail written from
  memory: the step checks the file names, the element and attribute names and the meaning of the
  rate on the ECB's page on euro foreign exchange reference rates when it can be reached; if not,
  it keeps them, keeps `fixture` as the default outside production, and adds the line of design
  section 8. `.env.example` names `FX_SOURCE` and `FX_ECB_URL`; the env check passes.
- **Q14.13 The hourly fetch.** `packages/server/src/money/fx-fetch.ts` with `FX_FETCH_CURSOR`,
  `fetchReferenceRates` and `fxFetchJob` (name `money-rates-fetch`) as design 4.1, added to `jobs`
  in `cron.ts`. Tested with a fake clock and a fake adapter: nothing happens with the adapter
  `null`, within five minutes of the last start in the process, within the hour stored in the
  cursor, or with less than 12 seconds of budget; a first run with an empty table takes the
  90-day file; a later run the daily file; a mismatching rate of a stored day is logged
  `fx.mismatch` and not written; a failing download is logged `fx.fetch_failed` and the next hour
  tries again; batches never exceed 5,000 items; days older than 120 days are skipped. Run with
  any tenant id, the job writes no tenant row.
- **Q14.14 History and repair.** `tools/fx/load.ts`, script `fx:load` in the root
  `package.json`, as design 4.1, connected as `erp_migrator` with the settings `pnpm db:migrate`
  uses. `tools/fx/test/load.test.ts` (fake adapter): `--history` inserts only missing days and a
  second run inserts nothing; `--replace <day>` replaces exactly that day; an unknown argument
  prints the usage and exits 2.
- **Q14.15 Live check.** `packages/server/test/live/fx.live.test.ts`: skipped unless
  `ERP_LIVE=1`; with it, downloads the daily and the 90-day file through the adapter with
  `FX_SOURCE=ecb` and checks that each day has at least 20 currencies and a rate for `USD`.
- **Q14.16 Isolation.** K1 cases 1 and 2 of design section 5 in
  `packages/server/test/isolation/part-14.test.ts` (inputs in
  `packages/server/test/isolation-inputs/money.ts`), and the two registry entries of
  `isolation-inputs/platform-api.ts`. `docs/THREAT_MODEL.md` gains the residual risk of design
  section 5, reviewer item 1.
- **Q14.17 Documents.** `docs/ARCHITECTURE.md` (a section "Exchange rates": the table, the two
  functions, the fetch, the loader), `docs/RUNBOOK.md` (the two variables, the log lines,
  `pnpm fx:load`, what to do when the fetch fails for days), `docs/HUMAN_TODO.md` (the T14R lines
  of design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the two new functions covered; cases 1 and 2 pass | `pnpm kpi:k1 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (one migration) | `pnpm kpi:k4 --gate` |
| KR1 stand-in fetch | a fresh database gets five days of 30 rates from one run of the job with `FX_SOURCE=fixture`; a second run in the same hour inserts 0 | `pnpm test packages/server/test/money/fx-fetch.test.ts` |
| K2, K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k2 --gate`, `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

## What changes for people using the app

Nothing visible. The platform starts storing reference rates (the stand-in's outside
production). Track T14E shows them.

## Frozen clauses changed

None. The functions enter through `client-role.extras.json`; `docs/contracts/tenancy.md` §3 is
not edited (design 3.1). If a frozen test fails because of them, the step stops and reports.

## Out of scope

- Tenant tables, manual rates, the rate a tenant sees, any procedure or page (T14E).
- A paid rate provider; currencies the ECB does not publish.
- Running `pnpm fx:load` or the live check against a hosted database or the real ECB in the
  build: owner lines in `docs/HUMAN_TODO.md`.

## Decisions taken by default

- Reference rates are stored once in the platform database, not per tenant (design D7).
- The fetch is an entry of the cron list, not a job per tenant (design D15).
- The function never updates a stored day; repairs go through `pnpm fx:load --replace` as the
  migrator.
- A rate more than 50 % away from the stored rate of up to ten days before is refused; a real
  move of that size needs `fx:load`.
- The stand-in is the default outside production, so no local run, test or browser suite uses
  the network.

## Step outline

Tier and effort are suggestions. T14RS01 changes isolation (a write function the client role may
run) and has a Fable review. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T14RS01 | Table and functions | build | `packages/db/migrations/platform/1400_money_fx_rates.sql`; `PlatformApi` methods in `packages/db/src/contract.ts` and `platform-api.ts`; extras lines; registry entries in `packages/server/test/isolation-inputs/platform-api.ts`; `packages/db/test/platform/fx-rates.test.ts`; K1 case 1 in `isolation/part-14.test.ts`. Proven by `pnpm db:migrate` (twice), `pnpm test packages/db/test/platform`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | fable, high (isolation) | Q14.10, Q14.11, Q14.16 |
| T14RS02 | Adapter and stand-in | build | `packages/server/src/adapters/fx.ts` and its export; fixtures; `packages/server/test/money/fx-adapter.test.ts`; `.env.example`; the vendor check of Q14.12 and its result in the step report. Proven by the test, `pnpm check` | opus, medium | opus, medium | Q14.12 |
| T14RS03 | Hourly fetch | build | `packages/server/src/money/fx-fetch.ts`; the `jobs` entry in `cron.ts`; `packages/server/test/money/fx-fetch.test.ts`; K1 case 2. Proven by the test, `pnpm kpi:k1 --gate` | opus, medium | opus, high | Q14.13, Q14.16 |
| T14RS04 | Loader and live check | build | `tools/fx/load.ts`, the `fx:load` script, `tools/fx/test/load.test.ts`, `packages/server/test/live/fx.live.test.ts`. Proven by `pnpm test tools/fx`, `pnpm test:live fx` exiting with the test skipped when `ERP_LIVE` is unset | sonnet, high | opus, medium | Q14.14, Q14.15 |
| T14RS05 | Harden | harden | `docs/THREAT_MODEL.md` lines; a test that the whole path (fixture adapter, job, function) stores what `fx_rates_on` returns, with every refusal of design 3.1 reached once through the job; repairs of what the review of T14RS01 left open. Proven by `pnpm kpi:k1 --gate`, `pnpm test packages/server/test/money` | opus, high | opus, high | Q14.11, Q14.16 |
| T14RS06 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start; KR1 in the step report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T14RS07 | Documents | docs | The added lines of Q14.17. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q14.17 |

Order and dependencies: T14RS01 and T14RS02 need nothing and may run in either order. T14RS03
needs both. T14RS04 needs T14RS02 (and T14RS01 for the table it writes). T14RS05 after T14RS03
and T14RS04. T14RS06, then T14RS07, last.
