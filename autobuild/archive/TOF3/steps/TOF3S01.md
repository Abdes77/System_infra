# TOF3S01 · Running trials and the figures of an offer, on the server

Depends on: nothing of this plan. In `main`: TOF1S06. Requirements Q42.301, Q42.302.

**Touches:** money no, sign-in no, permissions no (two reads with `tenants.read`, which exists), tenant isolation no (staff only). It reads sign-in tables, in the folder where that is allowed.

## Outcome

Staff's API answers which trials run and when each ends, in pages, and for every offer how many signed up, how many companies there are and how many pay. Every number can be found again by counting the rows.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test packages/server-admin/test/trials/`, `pnpm test packages/api-contract-admin/`, typecheck, lint, check. The gate runs the tests of the touched packages.
- The whole `pnpm verify` is not run in this step, neither by you nor by the reviewer; it is due at the next third step.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.301, Q42.302, KOF4; `docs/design/part-42.md` 3.4
- `packages/server-admin/src/procedures/trials.ts` and `tenants.ts` (its list cursor), `src/keyset.ts`, `src/auth/subscription-end.ts` (the model: a query of a sign-in table in its folder), `src/procedures/index.ts`
- `packages/api-contract-admin/src/contract.ts`: `trials`, and the list of companies with its cursor
- the newest body of `platform_api.billing_state`: which cases answer `trialing`
- `packages/server-admin/test/trials/{support,trials.test}.ts`; `tools/kpi/plans.mjs` and its test (made by TOF2S06 or TOF1S07; when it is not there yet, make it as `tools/kpi/billing.mjs` is made)

## Owns

- `packages/server-admin/src/auth/trial-figures.ts` (new), `src/procedures/trial-figures.ts` (new), its lines in `src/procedures/index.ts`
- `packages/api-contract-admin/src/contract.ts`: `trials.running`, `trials.offers.figures`
- `packages/db/migrations/platform/4241_offer_figures_idx.sql` (new)
- `packages/server-admin/test/trials/{running,figures}.test.ts` (new); the lists of procedures in `packages/server-admin/test/{gate/gate,coverage,overrides/no-record-data}.test.ts` and `packages/api-contract-admin/test/contract.test.ts`, rows only; the indexes in `packages/db/src/schema/platform.ts`
- `tools/kpi/plans.mjs`, `tools/kpi/test/plans.test.ts` (KOF4)
- one line at the end of `docs/DECISIONS.md`

## Do not change

- `procedures/trials.ts`, `tenants.ts`, every function of `platform_api`, the client's packages.

## Interfaces

```ts
trials.running        tenants.read  { cursor?, offerFamily?, cardRequired? } -> { trials: RunningTrial[], next: string | null }
RunningTrial = { tenantId, name, planKey, offer: { id, family, code, title } | null, cardRequired, lastDay }
trials.offers.figures tenants.read  { families?: string[] } -> { offers: { family, versions: Figures[], all: Figures }[] }
Figures = { id?: string, signups: number, workspaces: number, paying: number }
```

- **Running:** without a card: `tenant_billing.trial_ends_at` to come, never subscribed (the condition of `billing_state`, word for word), no debt, not closed. With a card: the current subscription is `trialing`; the last day is its `trial_end`. Offer null: a trial whose offer nobody stored. The order is last day, then company id; the cursor holds both and is refused when it is not one of ours (`invalid_cursor`, as the list of companies). 50 rows, by one statement and never by one `billing_state` per row.
- **Figures** as Q42.302 says, by one grouped statement. `all` counts a company once, also when it has rows on two versions of the family. An unknown family is left out of the answer.
- **`4241`:** indexes for these two reads only: `tenant_billing (trial_ends_at, tenant_id)` where it is set, `trial_uses (offer_id, tenant_id)`, `signups (trial_offer_id)`. Leave out one that the plan of the statement does not use; say so in the report. Additive, no table of 59xx.
- **KOF4** makes its own database with 5,000 companies on trials, 50 offers of two versions, and measures the first page, the last page and the figures of all.

## Done when

- `running.test.ts`: order, equal last days, a page border among equal days, the last page, a wrong cursor, both filters; companies of each state, and the list equals the companies for which `billing_state` answers `trialing`, asked one by one
- a trial extended, bought, ended or closed between two pages neither repeats nor hides another row
- `figures.test.ts`: a trial with and one without a card, a refused trial, a company that took a second offer, one that pays, one overdue, one that cancelled, a deleted one, two versions; each number equals a count made in the test from the rows by another way
- `support` may read both, a member of staff without `tenants.read` neither
- KOF4: a page at most 50 ms and all figures at most 150 ms at p95, from `node tools/kpi/plans.mjs --only KOF4 --gate`; the report has `KOF4: <reading>`
- `docs/DECISIONS.md` has `- TOF3S01: ...` with the three definitions; the report `autobuild/reports/TOF3S01.md` holds `Red first:`, `KOF4:`, `Deploy:` (one additive migration), `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Count one offer by hand in the test's database and compare. Is there a company `billing_state` calls `trialing` that the list lacks, or the other way round? Does a page of 50 stay one statement at 5,000 companies? Is anything personal in the answer that staff's list of companies does not show?

## Out of scope

- The page (S02). Extending a trial (built). Figures over time and conversion of a test (TAB5). Links that use an offer (TIP5).
