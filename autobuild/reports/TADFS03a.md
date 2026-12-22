STATUS: DONE

# TADFS03a: Vendor tables and the run over fixtures

`packages/ads-wire-meta` has Meta's tables (`src/vendor/{timezones,currencies,locales}.json`, read through
`src/tables.ts`) and the run that measures KAD14 (`test/conformance.test.ts`, `test/conformance/`).

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s03a` -> `tadf-checks cases s03a: ok`
- `pnpm exec vitest run packages/ads-wire-meta/test/conformance.test.ts --reporter=default` ->
  `KAD14 meta: 0 of 31 operations complete (0 %); open: listAccounts, getAccount, ... identityState` (all 31 names, as the
  common file's section 3 asks)
- The report lines below. The full `pnpm verify` ran once on the finished tree: `verify: ok in 1392.8 s`,
  `TADF-EXIT 0`. `tadf-checks.mjs package` and `scope TADFS03a` also pass.

Verify: exit 0

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files: none. The numbers were taken by a throwaway script from the saved text of Meta's pages (read 2026-12-22);
the country of a zone comes from this machine's `zone.tab`, by hand for the 19 names it does not hold, and agrees with
the time zones by country in Node (`Intl.Locale`) for every entry.

What the tables hold:
- Zones: 455 names. 433 of Meta's 480 names are places; 22 more are the other IANA name of a place Meta has under one name.
- Currencies: 11 whole, 54 hundredths (66 rows of the page without `FBZ`).
- Languages: `en-us`, `en-gb`, `en`, `de`, `fr`.

Deviations:
- The brief names nine old zone names missing from `zone.tab`. This machine's file (2026f) lacks 19 of Meta's place
  names. The other ten were mapped by hand too: Rainy_River, Montreal, Nipigon, Pangnirtung, Thunder_Bay, Yellowknife,
  Choibalsan, Asia/Istanbul, Currie, Europe/Nicosia. The total is the brief's 433.
- `digitsOf` also answers for currencies Meta does not list when `packages/money` has them in its table (KWD 3); other codes
  Meta does not list give null.
- The runner is stricter than the brief in a few places: header names must be in lower case in the request itself, and an
  undefined member in an answer, a JSON member named twice, a fragment in the address or an unknown member in a fixture
  fails. The percentage is rounded down.
- These choices are in `docs/DECISIONS.md`.

For the steps that write fixtures (TADFS03b to 03d):
- The default context is account `1001`, USD, `America/New_York`, identity `3001`, now `2026-12-22T12:00:00.000Z`. A manager
  operation needs its own `accountId` in `ctx`.
- A bare number too long for JavaScript in an answer needs `bodyText`; the runner refuses it in `body`.
- A file that cannot be read as a fixture does not count as its kind, and fails even while its operation is listed open.
- `open.json` must drop a name from `fixtures` as soon as the operation has one readable fixture of each kind.

Skipped: none
