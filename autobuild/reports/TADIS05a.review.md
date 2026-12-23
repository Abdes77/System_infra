# TADIS05a: review

One problem found, low, and fixed.

1. **Low, fixed: a year the database cannot store passed the checks of `writeOrigin`.** `at` or `landedAt` in the year 0000 was
   taken as an instant. PostgreSQL has no such year: the insert would have failed with a database error that repeats the value, and
   ended the caller's transaction, which the file's own rule excludes ("a malformed member is a `TypeError` before any statement").
   `at` at the end of 9999 with an eastern time zone threw a `RangeError` of `localDay` after the lock and the first read.
   `store.ts` now takes the years 1900 to 2999; three cases added to the table of malformed members in `store.test.ts`; one line in
   `docs/DECISIONS.md`.

Read and found right, nothing changed:

- `read.ts`: the caller's store is asked first; forbidden type, unknown type, hidden, deleted, foreign, unknown and malformed ids
  give one `NotFoundError` with one text, and no origin is read before. Timing: a type that may not be read and a malformed id
  are refused without any query, so they say nothing of the record. A hidden, deleted or foreign record and an id of nobody run the
  same single query of the record store and stop there; the origin query runs only for a readable record. What is left is the
  time PostgreSQL needs to judge the read condition on one row, which is the record store's and the same everywhere. This was read
  in the code, not measured.
- The answer holds no click id, lead id, account number or our ids; `originsForResults` says that no procedure may hand it on.
- `writeOrigin`: lock on tenant, type and record in lower case, repeat, first row, count once per record and platform in the same
  transaction, `counted_day`. `moveCount` never goes below 0 and never makes a lead.
- Consent: `denied` at the writing and later empties the same columns; `granted` afterwards brings nothing back.
- The agreed event `origin.consent.changed`: only the two ids, in the same transaction, for a new row with `denied` and for every
  `setOriginConsent`. The outbox marks a topic without a handler as processed, so it does not pile up before its reader exists.
- `address.ts`, the source list and its test seam (refused unless `APP_ENV` is `test`), the catalogs, the scope, no copied file.
- The tests against the attack cases landing-1 to landing-5, foreign-ids-5 and leaks-4: each case is really run as written.

For a later step (no fault here): consent belongs to an arrival. After `setOriginConsent` with `denied`, a new arrival of the same
record with `granted` or `unknown` is stored with its click id, as Q41.1606 is written.

## Commands

- `pnpm test` with the four files of the step: 4 files, 68 tests passed. `pnpm test packages/i18n`: 8 passed.
- `node autobuild/steps/tadi-checks.mjs free`, `attacks TADIS05a`, `scope TADIS05a`: each `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `pnpm verify` was not run, as the brief says; the joined run covers these changes.

Changed after the full run: `packages/server/src/origins/store.ts`, `packages/server/test/origins/store.test.ts`,
`docs/DECISIONS.md`.

No frozen contract file changed.
