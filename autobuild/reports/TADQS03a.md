STATUS: DONE

# TADQS03a · The facts

`packages/server/src/advertising/business-profile/facts.ts` turns Google's answer for a location into the facts we may keep. Its test is `packages/server/test/advertising/business-profile/facts.test.ts`.

## Done when

1. `facts.test.ts` runs every profile case with `[<id>]` in its title, and each rule without a case has a test of its own.
   `node autobuild/steps/tadq-checks.mjs tests TADQS03a packages/server/test/advertising/business-profile`
   `Test Files  2 passed (2)`, `Tests  84 passed (84)`, `cases asked for: 41`, `tadq-checks tests: ok`
2. Rules without a case (same run): U+0085, U+2028, U+2029 and U+00A0 between words; a cut that falls behind a space; a free service without a name; a service twice; periods with 24:30, with 8:75 and without `closeTime`; a website with a space inside and with spaces around it.
3. Also shown (same run): none of the price, person, coordinate, place id, label or store code of the full answer comes out; answers of about 1 MB are read in one go (the whole file of 65 tests ran in 240 ms); `__proto__` as a name does no harm.
4. `node autobuild/steps/tadq-checks.mjs scope TADQS03a`
   `scope: 5 changed files looked at`, `tadq-checks scope: ok`
5. Typecheck, lint and check: `node tools/verify.mjs --only typecheck|lint|check`, each `verify: ok` (lint has the repository's existing warnings, no error). The full run, `node autobuild/steps/tadq-checks.mjs full TADQS03a`:

Verify: exit 0 in 2774 s (2492 test files, 106286 tests)

The first full run (2580 s) was red in one test only, `packages/records/test/rollup/store-answer.test.ts`, with `Test timed out in 5000ms`. This is the known time-out of TADQ-common 1.4. I took the two files from 9bd16328a as written there, added the line to `docs/DECISIONS.md`, ran them alone (57 passed) and ran the full run again.

Also changed: packages/records/test/rollup/store-answer.test.ts, the known time-out; content of commit 9bd16328a (TADQ-common 1.4)
Also changed: packages/records/test/owner/stored-totals.test.ts, the second of the two files of the same repair (TADQ-common 1.4)

Provides: `packages/server/src/advertising/business-profile/facts.ts` exports `interface BusinessProfileFacts`, `readLocation(body: unknown): { id; verified; closed; facts }` (throws `RangeError` with message `location_body`, `location_name` or `location_title`) and `cleanText(value: unknown, max: number): string | null`; it imports nothing.

Rule 14: reused the grapheme cutting loop of `fitName` (`packages/ads-wire-linkedin/src/names.ts`, not exported, so written again as the brief's common part says), `Intl.Segmenter` and `new URL`. No registry search: the rest is the product's own field rules, and the file may import nothing of the server.

Deviations:
- `cleanText` also drops a lone surrogate half, which `jsonb` refuses (line in `docs/DECISIONS.md`).
- A `TimeOfDay` member that is not a number counts as missing and so is 0, as the rule on other types says (same line).

Skipped: none.
