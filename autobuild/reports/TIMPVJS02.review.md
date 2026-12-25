# TIMPVJS02 · Review

Two small faults in the test-only checker fixed, one claim corrected. Nothing was checked against Jobber.

## Found and changed

1. **Minor, correctness.** `checkDocument` took a `$since` that does not exist (`2026-02-30T00:00:00Z`, `2026-04-31T00:00:00Z`, `2026-04-30T24:00:00Z`), because `Date.parse` rolls it over. TIMPVJS05 must send only a time that exists, and the fake built on this check would not have noticed a wrong one. It is now refused; tests `since on 30 February`, `since at hour 24`, and a good 29 February with a fraction and `+00:00`.
2. **Minor, correctness.** `checkDocument` took a `$first` that GraphQL's `Int` cannot hold (2^31, 1e300). It is now refused; test `first beyond an Int`. `costOf` uses the same rule, so such a `first` counts as missing (100).
3. **Minor, a claim that does not hold.** `docs/DECISIONS.md` says our cost "overstates rather than understates". True for the custom values, not for `pageInfo`: that it costs 0 is an assumption (F18). A line `- TIMPVJS02 review:` corrects it. `costOf` and the costs in the build report stay as they are, since the brief leaves both readings open. With `pageInfo` and each of its members at 1 point the dearest are `quote_lines` 5,700, `clients` 5,500, `invoices` 3,650, `client_notes` 3,250, `visits` 2,700: all under 8,000, so no page size changes.

Code files changed:
- `packages/server/test/intake/sources/fakes/jobber-schema.ts`
- `packages/server/test/intake/sources/jobber-schema.test.ts`

Also changed: `docs/DECISIONS.md` (one line at the end). No frozen contract file was changed by the step or by this review.

## Checked, nothing to change

- Every line of `JOBBER_SDL` read against the row of TIMPVJS01 it names. No `updatedAt` on visits, properties, users; no `updatedAt` filter on jobs, visits, properties, users; `status` required in the filter of users; no `salesperson`, `sortOrder` or lines of a request; the custom values are a union with the six kinds.
- Costs reckoned by hand: `clients` (66 + 1) x 50 = 3,350; `quotes` (40 + 1) x 50 = 2,050.
- With a throwaway test, since deleted: the text of every document in the build report passes `checkDocument` and costs what the report says (of the 36 definition texts one was tried this way; the step's own test runs all 36). Refused, each for the right reason: a mutation, a subscription, a query beside a mutation, introspection (also under an alias), misspelt names, a missing `first` (under an alias, in a named and in an inline fragment, under `@include(if: false)`), a negative `first`, a default value in place of the variable, unused and undeclared variables, a bare `label`, an empty filter of users, a cyclic fragment.
- The documents cover the columns of TIMPVJS04 and the operations and nested sizes of TIMPVJS05.
- The dependency is in its four places, for development only; no source file imports it. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands, after the last change of code

- `node tools/db/ensure.mjs`: `db ok` (run before the import order in `jobber-schema.ts` was put right)
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS02`, `types TIMPVJS02`, `graphql`: `ok` each
- `pnpm test packages/server/test/intake/sources`: 12 files, 785 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- No full `pnpm verify`, as the brief says: the run of TIMPVJS07 covers this step.
