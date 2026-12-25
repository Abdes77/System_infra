# TADVS08 · [needs TADS] Meters

- Mark: needs TADS (its tables, its job file). `advertising.leads` needs TADI: added only when `tenant.ads_lead_days` is in
  `main`.
- Requirements: Q41.2020, 2021. Print them: `node autobuild/steps/tadv-checks.mjs req Q41.2020 Q41.2021`

## Outcome

Staff see per tenant and day how much of the module is used, in numbers that a killed, repeated or late run cannot falsify.

## Read

- autobuild/steps/TADV-contract.md; docs/DECISIONS.md, "TADV: names that differ from the spec" (tables, states, TADI)
- packages/server/test/advertising/reach/cases/meters.json and cases.ts (the expected numbers)
- packages/server/src/usage-sweep.ts lines 60 to 125 (`usage_add` with `set: true`)
- packages/server/src/advertising/jobs.ts; docs/HOWTO.md, "Add a job" and "Add a schedule"; packages/jobs/src/account.ts when it is
  in `main`
- packages/server/test/isolation-jobs/README.md and advertising-tadv.ts

## Owns

- packages/server/src/advertising/reach/meters.ts (new): the list, the counting, the job; one line in
  packages/server/src/advertising/jobs.ts
- packages/server/test/advertising/reach/meters.test.ts (new); packages/server/test/isolation-jobs/advertising-tadv.ts (one entry)
- docs/HOWTO.md: a section "Add an advertising meter"

## Do not change

- packages/server/test/advertising/reach/cases/**, cases.ts, cases.test.ts; the tables of TADS and TADI; `usage-sweep.ts`;
  `usage.ts`.

## Interfaces and what is settled

- Metrics: `advertising.accounts_managed`, `advertising.accounts_connected`, `advertising.campaigns` (gauges, today only),
  `advertising.changes` (per UTC day of sending, those that ended `applied`), and `advertising.leads` (the sum of
  `tenant.ads_lead_days` of the day, which is the account's own day) only when that table is in `main`. If it is not, the metric
  is **absent, not 0**, no code mentions the table, and the report has the line `For TADI:` with the entry that track adds.
- `ADS_METERS`: a plain list `{ metric, kind: 'gauge' | 'per_day', count(tx, days) }`. A meter is one entry; nothing else knows
  the names.
- `measureAdsMeters(tenantId, now)`: one read transaction with one statement per entry, then **one**
  `platformApi().usage_add([...])` with `set: true` for all of today and the 14 UTC days before. A per-day number of 0 is written,
  so that a corrected day goes back to 0. Rows of other metrics are never touched.
- **The day of a change** is the UTC day of `ads_changes.first_sent_at`, which is set once; `sent_at` moves with every new try and
  would carry the change to another day (migration 4112, built on TADS's branch; TADVS01B checks it). An account counts when `status`
  is `active`; a campaign when `ours`, `kind` is `campaign` and `status` is `active`.
- Job `advertising.meters`: queue `bulk`, feature `'advertising.core'`, a schedule of 21,600 seconds. A tenant without the feature
  is never asked.
- **In which stages it runs: in all but a closed account** (`ok`, `past_due`, `restricted`, `shut`), so `account: 'records'`: it reads the
  tenant's own rows and writes how much there is; it starts, raises, sends and spends nothing. With `'waits'` a tenant that stays unpaid
  for more than 14 days would lose the pauses of its stop from the count for good, and staff would see no account where one still stands.
  While `packages/jobs/src/account.ts` is not in `main` the member cannot be written (today's runner runs the job in those stages by
  itself): then the report has the line `Account:` with `advertising.meters: 'records'` and `workflows.event-trigger: 'drops'`.
- No money, no quota, no price, no notification. `docs/HOWTO.md` says that what comes later than 14 days is not counted.

## Done when

- `meters.test.ts`: the five tenants of `meters.json` give exactly the expected rows; the job run twice, killed between reading
  and writing, and run after five missed days gives the same rows; the day changes at 00:00 UTC with an injected clock; a tenant
  without `advertising.core` has no row; a tenant in `restricted` and one in `shut` get their rows, a closed one none; a change sent
  again on the next day counts once, on its first day; tenant B's rows stay as they are; `usage.daily` of the staff API shows the metrics
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach packages/server/test/isolation/jobs.test.ts
  packages/server/test/jobs` passes
- `C needs`, `C scope`, the three `--only` phases pass; last `C save TADVS08`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`

## Out of scope

- What tenants or staff screens show of it (TADO).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Work out one tenant by hand from its rows; the plan of each statement with 10,000 changes of one
tenant; whether a change can be counted on two days.
