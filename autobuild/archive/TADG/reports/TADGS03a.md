STATUS: DONE

# TADGS03a · Fixture tools

## Done when

1. `pnpm test packages/ads-wire-google` passes; each address has its right and its wrong cases in `tools.test.ts`.
   - `pnpm test packages/ads-wire-google`: `Test Files 9 passed (9)`, `Tests 717 passed (717)`.
   - `tools.test.ts` has a right body and wrong ones for `googleAds:mutate`, `assets:mutate`, `campaignCriteria:mutate`,
     `adGroupCriteria:mutate`, `accountBudgetProposals:mutate`, `:createCustomerClient`, `events:ingest` and `googleAds:search`.
     A wrong name must give exactly the expected entry of `unknownNames`; a request with right names that asks for something
     else must fail in `expectRequest`. A kind of mistake an address cannot have is not there: no mask on `:createCustomerClient`,
     `events:ingest` and `googleAds:search`; no order or second operation on `:createCustomerClient`.
2. `v26-fields.json` is under 400 kB, and making it again gives the same file.
   - 180,971 bytes: 356 Google Ads types, 26 Data Manager types, revisions 20261216 and 20261212.
   - `extract-fields.mjs` on the downloads in `.tmp/tadg/` (`ads.json`, `dm.json`), then `pnpm exec biome check --write` on the
     file, then `cmp` with the file from before: the same. The documents were already on disk from an earlier step; not downloaded again.
   - Ten fields were compared with the definition document by a script; form, enum values and list or single value agreed.
3. `fixtures.test.ts` and `tools.test.ts` run in under 2 s together: `Tests 213 passed (213)`, `Duration 268ms`.
4. `pnpm verify` ran to its end, once; no file but this report changed after it started. Log: `.tmp/TADGS03a.log`.

Verify: exit 0 in 1527 s

1527 s is above the 1,000 to 1,400 s the brief calls normal. No limit was raised and the cause was not looked into.
`packages/server/test/limits/import-start.test.ts`, run alone before it, passed (9 tests).

## Further checks

- The test files are outside the package's `tsconfig.json` (`include: ["src"]`), so verify does not typecheck them. They were
  typechecked once with a temporary config outside the repository: no error.
- With temporary fixtures (`getAccount`, `leadHook`, `errors`; removed again) `fixtures.test.ts` covered the new folders without a
  change, and reported the one with a wrong name: `getAccount/build-bad.json: Google does not know customer.idd`.
- The five complete queries of `docs/research/advertising-wire-google.md` and the field lists of `listObjects` give no unknown name.

## For the next steps

- `Fixture.file` is `<operation>/<name>.json`. A body `null` means no body (request) or an empty one (answer).
- `context` is always there, `{}` when nothing differs; `note` may not be empty; an `error` in an `answer` has all six members.
- `fixtures.ts` also exports `requestOf`, `readFixture`, `rawFixturesOf` and `fixtureProblems`; `fields.ts` also `jsonBody` and `readQuery`.
- `leadHook` files: only the head members and the rules on invented values are checked; TADGS11 adds their own form.

## Deviations

- `v26-fields.json` has one more member, `lists`: which members are lists. Without it a list and a single value look the same,
  and a mask that names a whole object (correction C3) passes.
- `unknownNames` is stricter than the brief: it refuses `UNKNOWN` and `…UNSPECIFIED` in a body, a list for a single value and the
  reverse, a mask or query field that ends at an object with fields of its own, and a query path through a list. The query rule
  can be too strict: Google may let a query select a single object as a whole. No query of the research document does so.
- `expectRequest` is stricter: other `segments.*` than in the fixture fail; a member written twice or a number that loses digits fails.
- `GET customers:listAccessibleCustomers` gives `[]` instead of throwing: TADGS15a wants an empty list for every built request.
- `setStatus`, `setEndDay` and `setBid`: the research document names `campaigns:mutate` and others; the brief's list and TADGS03c use
  `googleAds:mutate`. The brief was followed, so the other addresses throw.
- Web addresses in a fixture's values must be at `example.com` or on a Google host (not in `page` and `note`).

What the tools cannot see: types of plain values (text or number), members Google only lets one read, two members of which Google
takes only one, and whether two resources may stand in one query. `expectRequest` finds these only when the fixture itself is right.

## Existing code

No search was made: the extract, the comparison and the reader for the queries we write are specific to these tests. Used: vitest,
`writeCursor` of the package, Node and the language. No SDK was opened, nothing copied, no dependency added.

## Skipped

None. No live check belongs to this step.
