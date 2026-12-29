# TADBS09: review

No changes needed.

## What was checked

- **All 178 fixtures were read** against the brief, Q41.814 to Q41.821, the "Settled" lists of TADBS10 and TADBS11 and the
  research document, with the packed files unpacked. Every case the brief names is there. The day, number, rounding and refusal
  rules in them agree with the expected values when worked out by hand.
- **Hashes**: the four different hashes were worked out again with `printf '%s' '<text>' | sha256sum` (`jo@example.com`,
  `jo@mail.shop.example.com`, `joexample@example.com`, `+12025550142`): all eight uses match.
- **Packed files**: `make-report.mjs` run in the time zones UTC, Asia/Tokyo and America/Los_Angeles gives the committed bytes.
- **Microsoft's pages** (fetched again, REST part): addresses, body members and answer members of submit, both goal operations,
  `placesFileUrl` and `sendResults`; also the zone names, day form, columns of the places file and rules for goals.
  `pollReport`, `downloadReport` and `placesFile` have no JSON template on the pages fetched; for them the text of
  `guides/reports` and `guides/geographical-location-codes` was compared. The page of `pollReport`'s own request was not fetched.
- **Codes**: the 14 code, name and message triples in the fixtures stand like that in `guides/operation-error-codes`.
- **Against the error code that exists**: a throwaway test (removed) ran `faultOf` and `changeResult` over the faults of submit,
  poll, `placesFileUrl` and the goal operations, and over the answers of `sendResults` with something sent. No difference.
- **The loader change** asks for `ok: true`, entries, and an error in each, for `error*.json` of `sendResults` only. Other
  operations and `answer*.json` are judged as before; the tests cover each refusal the brief names. No test was weakened.
- The report's list `Unconfirmed:` has 71 files, as many as have `confirmed: false`.
- No secret and no real personal data; nothing copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Commands

- `tadb-checks.mjs fixtures <the eight operations>`, `changed`, `scope`: ok
- `pnpm test packages/ads-wire-microsoft`: 19 files, 2538 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run again: the brief leaves it to the builder, and nothing was changed.

## Limits

The downloads, the places file, the wire's own refusals and the request bodies have no code yet, so they were compared by reading only.
TADBS10 and TADBS11 are the first to run against them.
