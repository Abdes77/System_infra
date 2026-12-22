# TADVS06 · [needs TADS] The public report: its shape, closed to everybody

- Mark: needs TADS (`adsReport`, the contract module `advertising`, the feature key `advertising.core`).
- Requirements: Q41.2010, 2012, 2013, 2030. Print them:
  `node autobuild/steps/tadv-checks.mjs req Q41.2010 Q41.2012 Q41.2013 Q41.2030`

## Outcome

`advertising.public.report` exists in the contract and the public document with a shape that can be kept for a year, answers the
numbers of the app's own report and nothing else, and refuses everybody until TADVS07 decides who may read it.

## Read

- autobuild/steps/TADV-contract.md; docs/DECISIONS.md, "TADV: names that differ from the spec"
- packages/server/src/advertising/report/report.ts (`adsReport`), index.ts; packages/server/src/advertising/reach/off.ts
- packages/api-contract/src/contract/advertising/ (index and `results`), src/schemas/advertising.ts;
  packages/server/src/procedures/advertising/ (index and the handler of `results`)
- packages/api-contract/src/meta.ts, src/public.ts, test/public.test.ts; tools/api/openapi.mjs; docs/HOWTO.md, "Make a procedure
  public"
- docs/API.md; packages/server/src/procedures/records.ts (a public handler) and packages/server/src/middleware/rpc.ts lines 295 to
  330 (the order of refusals)
- packages/server/test/isolation-inputs/types.ts lines 200 to 235

## Owns

- packages/api-contract/src/contract/advertising/public.ts (new) and one line in its index; packages/config/src/features.ts (the
  key `advertising.public`) and its entry in the exact list of packages/api-contract/test/contract.test.ts
- packages/server/test/billing-stage/matrix.test.ts: `advertising.public.report` joins the list `reads`
- packages/server/src/procedures/advertising/public.ts, packages/server/src/advertising/reach/report.ts (new), one line in the
  index of the procedures
- packages/api-contract/openapi/v1.json (by `pnpm api:openapi`), packages/api-contract/test/public.test.ts, docs/API.md
- packages/server/test/advertising/reach/report.test.ts (new); packages/server/test/isolation-inputs/advertising-tadv.ts (new)

## Do not change

- packages/server/test/advertising/reach/cases/**, cases.ts, cases.test.ts. `report/report.ts` (TADS gives `platform` with every
  row; if TADVS01B found it missing, that one member may be added). The rule of the check `public-api`.

## Interfaces and what is settled

- Meta `{ feature: 'advertising.public', scope: 'tenant', effect: 'read', publicApi: true }`, no grant. Input `{ from, to, by }`
  strict, days `YYYY-MM-DD` that exist, `from <= to`. Output as in Q41.2010, member by member: no member of `adsReport` passes
  because it is there; the handler names each.
- `publicReport(db, input)` in `reach/report.ts`: the limits (400 days for `platform` and `day`; 92 days and 2,000 rows for `ad`),
  a call of `adsReport`, the order for `ad` (currency, spending from high to low, key), the cut with `truncated`. No arithmetic.
  The platform is `row.platform`, never cut out of a key. A key `other:<platform>` stays a row.
- The handler's order: `advertising.core` on and `publicOff` false, else `NOT_FOUND`, exactly as the middleware answers for a
  feature that is off; then **`FORBIDDEN` for everybody**: one line with the comment that nobody may read it until the right is
  decided. It is never opened "for now". Input errors come from the contract and from `publicReport` as `VALIDATION`.
- The context comes through `accessContext` when T09A is in `main`, else through what `records.*` use today.
- The isolation entry stands here, not in TADVS07 as the spec has it: K1 fails for a procedure without one. `valid: [403]` until
  TADVS07 makes it 200.
- `advertising.public` in `FEATURES`: "The advertising report for the workspace's own programs, read only; off unless granted".
- `docs/API.md`: what each member means; minor units with a currency; days are the account's days; two currencies are never added;
  impressions and clicks are never added over platforms (design A21), so a program must not either; how fresh the figures are
  (`figuresThrough`); an example.

## Done when

- `report.test.ts`: over a seeded tenant with 3 accounts, 2 currencies and 60 days, `publicReport` equals the answer of
  `advertising.results` row by row for every `by` within the limits; 401 and 93 days, days that do not exist and `from > to` are
  refused; 2,001 ads are cut to 2,000 with `truncated`, the order is as said; no account number, budget, limit, change, plan or
  person in any answer; 1,000 calls make no outgoing request; everybody is refused; the answers with a key off and with the switch
  off (through the seam of `reach/off.ts`) are the same
- a test proves that no other procedure of the module `advertising` has `publicApi`
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach packages/api-contract
  packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts` passes (one run)
- `C needs`, `C scope`, the three `--only` phases pass (`check` holds `public-api` and the contract); last `C save TADVS06`; the
  report has `Verify: exit 0 in <s> s`, `Rule 14:`, `Provides:`

## Out of scope

- Who may read it (TADVS07). Keys, `/api/v1`, their limits (T09A).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Every published member: can it be kept for 365 days? Compare one view with the database by hand. Call
it as an administrator: refused.
