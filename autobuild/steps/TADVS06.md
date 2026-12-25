# TADVS06 · [needs TADS] The public report: its shape, closed to everybody

- Mark: needs TADS (`adsReport`, the contract module `advertising`, the feature key `advertising.core`).
- Requirements: Q41.2010, 2012, 2013, 2030. Print them:
  `node autobuild/steps/tadv-checks.mjs req Q41.2010 Q41.2012 Q41.2013 Q41.2030`

## Outcome

`advertising.public.report` exists in the contract and the public document with a shape that can be kept for a year, answers the
numbers of the app's own report and nothing else, and refuses everybody until TADVS07 decides who may read it.

## Read

- autobuild/steps/TADV-contract.md; docs/DECISIONS.md, "TADV: names that differ from the spec"
- packages/server/src/advertising/report/{report,figures}.ts (`adsReport`, `DaysNotKeptError`), index.ts;
  packages/server/src/advertising/reach/off.ts
- packages/api-contract/src/contract/advertising/core.ts (`results`), src/contract/index.ts (where the module is mounted),
  src/schemas/advertising.ts; packages/server/src/procedures/advertising/core.ts (the handler of `results`), procedures/index.ts
- packages/api-contract/src/meta.ts, src/public.ts, test/public.test.ts; tools/api/openapi.mjs; docs/HOWTO.md, "Make a procedure
  public"
- docs/API.md; packages/server/src/procedures/public-api.ts (a public handler), packages/server/src/middleware/context.ts
  (`accessContext`) and packages/server/src/middleware/rpc.ts lines 280 to 330 (the order of refusals)
- packages/server/test/api-keys/access.test.ts ("each public one answers with a key's context") and stage.test.ts ("each of them
  answers plain JSON its output schema accepts"): both compare what answered with the list of all public procedures
- packages/server/test/isolation-inputs/types.ts lines 200 to 235

## Owns

- packages/api-contract/src/contract/advertising/public.ts (new) and one line where the module `advertising` is mounted (`contract/index.ts`
  by TADS's plan, which has no index in the folder); packages/config/src/features.ts (the key `advertising.public`, last) and its
  entry in the exact list of packages/api-contract/test/contract.test.ts
- packages/server/test/billing-stage/matrix.test.ts: `advertising.public.report` joins the list `reads`
- packages/server/src/procedures/advertising/public.ts, packages/server/src/advertising/reach/report.ts (new), one line in the
  index of the procedures
- packages/api-contract/openapi/v1.json (by `pnpm api:openapi`), packages/api-contract/test/public.test.ts (its exact list, its
  title and the groups of the reduced contract: ten procedures become eleven), docs/API.md
- packages/server/test/api-keys/{access,stage}.test.ts: the new procedure is asked there too. In this step it answers `FORBIDDEN` to
  an administrator's key: it is asserted by name and joined to the list compared, never left out of it; TADVS07 turns it into an answer
- packages/server/test/advertising/reach/report.test.ts (new); packages/server/test/isolation-inputs/advertising-tadv.ts (new)

## Do not change

- packages/server/test/advertising/reach/cases/**, cases.ts, cases.test.ts. `report/report.ts` (TADS gives `platform` with every
  row; if TADVS01B found it missing, that one member may be added). The rule of the check `public-api`.

## Interfaces and what is settled

- Meta `{ feature: 'advertising.public', scope: 'tenant', effect: 'read', publicApi: true }`, no grant. Input `{ from, to, by }`
  strict, days `YYYY-MM-DD` that exist, `from <= to`. Output as in Q41.2010, member by member: no member of `adsReport` passes
  because it is there; the handler names each.
- `publicReport(db, input)` in `reach/report.ts`: the limits (400 days for `platform` and `day`; 92 days and 2,000 rows for `ad`),
  a call of `adsReport`, the order for `ad` (currency, spending from high to low, key; `adsReport` orders by platform first), the
  cut with `truncated`. No arithmetic. The platform is `row.platform`, never cut out of a key. A key `other:<platform>` stays a row.
  A row is named by `key` **and** `currency` together.
- **Unknown is never published as 0 (differs from the spec, whose table of members is older; agreed by the chain session on 25 December
  2026).** Each row has `known` (false: no figure was read, so its amounts and counts say nothing), and `feeMinor` is **nullable**
  (null: a managed account spent and nobody can say our fee; 0: only connected accounts spent). The answer has `customersKnown`. All three
  are always published, as in TADS's `advertisingResultsAnswerSchema` (`packages/api-contract/src/schemas/advertising.ts`, its step 25a).
  `total`, `figuresReadAt` and every other new member are **not** published.
- **Where these come from:** on TADS's branch `adsReport` gives a fee nobody knows as 0 until its rows are `AdvertisingResultsRow`; only
  `advertising.results` answers the whole form. So the report takes the rows from the same source as `results` (TADVS01B names the
  function). If only a source with such a 0 can be called, the step reports BLOCKED; it never passes that 0 on and never guesses.
- **Days that are not kept:** `adsReport` refuses days older than 25 months (`DaysNotKeptError`, built on TADS's branch). The public report
  answers it as the app's `results` does: `VALIDATION`, path `from`, with the first kept day. `OutcomesUnreadableError` is an error, never
  a report with a part of the leads.
- The handler's order: `advertising.core` on and `publicOff` false, else `NOT_FOUND`, exactly as the middleware answers for a
  feature that is off; then **`FORBIDDEN` for everybody**: one line with the comment that nobody may read it until the right is
  decided. It is never opened "for now". Input errors come from the contract and from `publicReport` as `VALIDATION`.
- The context comes through `accessContext` (T09A is in `main`), never `tenantContext`, which throws for a key. `accessContext` throws
  too, when no access was built: so it is called only **after** the question who may read, which takes the plain `RequestContext`.
- The isolation entry stands here, not in TADVS07 as the spec has it: K1 fails for a procedure without one. `valid: [403]` until
  TADVS07 makes it 200.
- `advertising.public` in `FEATURES`: "The advertising report for the workspace's own programs, read only; off unless granted".
- **What `spendMinor` is:** what the platform **reported as spent**. It is not what was billed: Google adds country surcharges of up to 5 %
  to its invoice (Austria, United Kingdom, Spain, France, Italy, Turkey) and they are not in this figure. The words "billed", "charged"
  and "invoice" are never used for it, in docs/API.md, in the descriptions of the contract and in the public document; docs/API.md has
  the sentence that the invoice can be higher.
- **No text of ours shows money.** The answer has minor units and a currency code, and the example shows the same. If a text ever needs an
  amount, the digits come from `currencyDigits` of `@erp/money`, never from `Intl` or a division by 100.
- `docs/API.md`: what each member means; minor units with a currency; days are the account's days; two currencies are never added;
  impressions and clicks are never added over platforms (design A21), so a program must not either; how fresh the figures are
  (`figuresThrough`); what `known: false` and `customersKnown: false` mean (the numbers beside them say nothing); that `feeMinor: null` is not 0; an example.

## Done when

- A test has a managed account whose fee nobody knows, for every `by`: `feeMinor` is null and not 0, equal to `advertising.results`; an account
  never read gives `known: false`; unknown customers give `customersKnown: false`.
- `report.test.ts`: over a seeded tenant with 3 accounts, 2 currencies and 60 days, `publicReport` equals the answer of
  `advertising.results` row by row (by `key` and `currency`) for every `by` within the limits; a row without a figure and a provider of
  customers that is not believed say so; 401 and 93 days, days that do not exist, `from > to` and a day older than those kept are
  refused; 2,001 ads are cut to 2,000 with `truncated`, the order is as said; no account number, budget, limit, change, plan or
  person in any answer; 1,000 calls make no outgoing request; everybody is refused; the answers with a key off and with the switch
  off (through the seam of `reach/off.ts`) are the same
- a test proves that no other procedure of the module `advertising` has `publicApi`
- docs/API.md has the section of `advertising.public.report` with the words "reported as spent" and without "billed" for the figure
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach packages/api-contract
  packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts packages/server/test/api-keys
  packages/server/test/limits/main-paths.test.ts` passes (one run)
- `C needs`, `C scope`, the three `--only` phases pass (`check` holds `public-api` and the contract); last `C save TADVS06`; the
  report has `Verify: exit 0 in <s> s`, `Rule 14:`, `Provides:`

## Out of scope

- Who may read it (TADVS07). Keys, `/api/v1`, their limits (T09A). The app's Results screen (TADU1).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Every published member: can it be kept for 365 days? Compare one view with the database by hand. Call
it as an administrator: refused.
