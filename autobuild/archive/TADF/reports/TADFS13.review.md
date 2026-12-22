# TADFS13 review: Harden

The repairs hold and none brings a new fault. Two attacks of the brief still got through; both are repaired here with tests that fail on
the code as the step left it.

## Problems found

1. **Medium, fixed.** `src/hash.ts` (`holdsPhone`): one result whose phone is no text (a number, a list) still made `sendResults` throw,
   so no result of the request went out. The step's finding 5 ("refused alone") covered the e-mail but not the phone, because the check of
   the key reads the phone before each result is judged. Now such a result alone is refused with `bad_result`. Tests: three rows of
   "harden: a result with ... is refused alone".
2. **Low, fixed.** `src/targeting.ts` (`geoLocations`): the list of places was copied once for each place. 60,000 places took 14 to 18 s
   of blocked process before the size limit refused them. Now they are added in place; what is sent is the same. Test: "harden: 60,000
   places are refused at once and do not stop the server".

## Noted, not changed

- `docs/DECISIONS.md` says that a wait in a header counts for one day at most. That holds up to about 1.5e11 minutes; a larger number cannot
  be held exactly and counts as no wait at all, as `test/errors.test.ts` already demanded before this step.
- Half a character throws in a body, but in an address (a cursor, a search) it becomes the replacement sign. Only reads are concerned.
- `findTargets` with an absent `query` leaves the word out of the address. That breaks the contract's type, and it is only a read.

Fixture corrections: none
Shared ground changed: none
Frozen contract files changed: none, neither by the step nor by this review

## Checked without a finding

- **Shared ground of the track.** The diffs of `src/request.ts`, `src/errors.ts`, `src/account-of.ts` (TADFS04a review) and of
  `src/request.ts`, `src/errors.ts`, `src/money.ts` (this step) were read. Each is a repair; all fixtures of the 31 operations pass.
- **`checkDigits`.** Our table of digits was compared with `currencyDigits` of `packages/money` for every currency in it: no difference, so
  the new refusal hits no context that TADF2 fills from there.
- **`not_applied`.** Only a 4xx with a readable code gives it, and never the classes `transient` and `unknown`.
- **Slow texts.** Rows of 100,000 to 900,000 characters in phone, e-mail, click id and in Meta's message: each under 0.1 s.
- **Greatest `sendResults`.** 250 results with the longest key, click id, lead id and value: 259,760 of 262,144 bytes.
- **Secrets.** `packages/egress/src/request.ts` fills placeholders in address and headers only; text of an input is encoded in the address.
- **Changed test.** `test/ad.test.ts` now expects the `TypeError` the brief orders; it was not loosened.
- **Notices.** The search of `src` was repeated: none found. No file was copied, so `THIRD_PARTY.md` needs no row.

## Commands

- `pnpm test packages/ads-wire-meta`: 29 files, 1,979 passed.
- `tadf-checks.mjs` `cases s13`, `kad14`, `package`, `fixtures all`, `drift TADFS13`, `scope TADFS13`: all `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: all exit 0. No full verify, as the common file rules for reviewers:
  no code outside the package was changed.
