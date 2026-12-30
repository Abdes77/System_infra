STATUS: DONE

Verify: exit 0 in 1153 s (1582 test files, 60556 tests)

Built in a lane, ahead of its turn; the full run is that of the reviewed code in the main checkout. Where this report calls `keep.test.ts` (TADSS22a) red and names TADS-F5 for it: that was the slow query plan of `core/keep.ts`, repaired in TADSS22a before this step came in; in `autobuild/FINDINGS.md` the number TADS-F5 is another finding.

## Done when

- **Two providers, one twice, `customers` only, one that throws; `readAt`**: `report.test.ts`, "providers of leads and customers" (7
  cases) and "figuresOf" (2). Pass.
- **`math.test.ts`**: 44 cases: amounts in USD, JPY and KWD, divisors of 0, negative and unsafe input refused, ads against campaigns. Pass.
- **`report.test.ts`**: 3 accounts, 2 currencies, 60 seeded days. Spending, views and clicks of every view equal the sums the test adds
  up itself; fee on the managed account only; with and without provider, port and rates; 400 days pass and 401 are refused; tenant B gets
  nothing. 22 cases. Pass.
- **Every row names its platform, and grouping by it gives the platform view**: `byPlatform` in the same test, for each view. Pass.
- **`advertising-schemas.test.ts` in both packages**: per form accepted and refused values, and an unknown member in every object of it;
  a new form without a line fails. `pnpm check` finds no new procedure. Pass.
- `node autobuild/steps/tads-checks.mjs tests` with the four files: `tads-checks tests: ok`, 132 tests.
- `pnpm test packages/api-contract packages/api-contract-admin`: 10 files, 171 tests passed.
- `node autobuild/steps/phases.mjs`: `typecheck: exit 0`, `lint: exit 0`, `check: exit 0`.
- `tads-checks.mjs free`, `scope`, `attacks --step TADSS25b`: ok, exit 0. Attack cases A2-21, A6-15 and A9-9 run; none added.
- `pnpm test packages/server/test/advertising` (asked for by the coordinator): **602 of 603 passed, 1 failed**, in each of 3 runs.
- 24 faults put into the code one at a time, each put back. 23 made a test fail; the one that did not (months of two budget currencies)
  showed a weak test, which now fails for it.

## The red test, not of this step

`keep.test.ts`, "keeps the sum of archive and rows at every slice", goes over its 5 s in 5 of 5 runs here, also alone. Cause: when
PostgreSQL thinks `ads_figures` has few rows, `clearFigures` works out its part `old` again for every figure of the tenant (6,240
times in the measured plan), and one slice takes over 7 s of the 10 s a transaction may have. That can also happen in production.
`with old as materialized (` ends the repetition: 12.5 s became 1.2 s for the statement in a rolled-back transaction. I did not test it
through the suite and changed neither file. Written down as TADS-F5 in `autobuild/FINDINGS.md`.

## For a decision before TADSS25c

The brief says that only what the table shows as `| null` is nullable. Followed, but two members will then refuse real answers:
- `budget.get`: `funds.nextChargeOn` is not nullable; `FundsPort.summary` may answer null.
- `accounts.discover`: `parentExternalId` is not nullable; `WireAccount.managerId` may be null, and `accounts.connect` takes null for it.

Also for TADSS26a: `limits.setCeiling` has no currency in the table, while `setCeiling` wants one.

Deviations:
- A2-21 against the brief: the brief leaves out a **row** with a foreign id, the case the whole provider. The case is followed, and what
  that provider gives counts as unknown, whoever else gives it. So `leadsFrom` can be `platform` although a provider of leads is
  registered.
- Two currencies at one platform give two rows with the same `key`; `key` and `currency` together name a row.
- `convertedTotal` is a function beside the report: the answer of `results` has no member for a total.
- `cursor` of `changes.list` may be left out. The staff table names no answers and no inputs for `plans.*`, `changes.decide` and
  `.undo`; those forms are made from the design and the briefs of TADSS18a, 18b and 21, and TADSS26a and 26b may correct them.
- Answers are strict, too. The label reads `data.headlines[0]`, then `data.name`; nothing in the code writes headlines there yet.
- Lines for these choices are in `docs/DECISIONS.md`.

Not mine in the working tree: the review patch of TADSS22a, applied by order: `sync/figures-store.ts`, `core/clock.ts`,
`clock.test.ts`, `keep.test.ts`, `sync/figures-store.test.ts`.

Relied on from TADSS22a: only the type `FigureLevel` of `sync/figures-store.ts` in the code, and `figures-setup.ts` in the tests.
`accountSpent` is not used: the report shows a campaign's spending on a day without a row of level `account`, where `accountSpent` is null.

Size: 1,072 + 1,486, above the 1,700 the brief accepts; most of the excess is the tables of the 50 forms.

Rule 14: no search, nothing generic here. Used: `roundHalfAway` and `convertAmount` of `@erp/money`, `accountsIn`, `checkedMinor`,
`rateOrNull`, `core/clock.ts`, `ADS_PLATFORM_KEYS`, zod. No new package, no copied file.

Provides: in `packages/server/src/advertising/report/`:
- `adsReport(db, { from, to, by }): Promise<{ rows: ReportRow[]; figuresThrough: string | null; leadsFrom: 'crm' | 'platform' }>`
- `convertedTotal(db, dayRows): Promise<{ spendMinor, feeMinor, currency } | null>`, for the rows of `by: 'day'`
- `figuresOf(db, { accountIds?, level, from, to }): Promise<AdsFigure[]>`, each with `readAt`
- `registerOutcomeFigures(provider, { gives }?): () => void` (the answer takes it away again), `outcomesOf(db, { from, to }):
  Promise<{ figures, gives }>`, `OutcomeFigure`, `OutcomeProvider`, `OutcomesUnreadableError` (`code` `OUTCOMES_UNREADABLE`)
- `schemas.advertising…` of `@erp/api-contract`; `packages/api-contract-admin/src/advertising/schemas.ts`, not exported yet (TADSS26a)

Skipped: nothing but the full run named above.
