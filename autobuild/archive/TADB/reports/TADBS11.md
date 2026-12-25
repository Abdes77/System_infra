STATUS: DONE

# TADBS11: Goals, results, hashing, and maxResults measured

Built in `packages/ads-wire-microsoft`: `src/results.ts` (`listConversions`, `createConversion`, `sendResults`, `MAX_RESULTS`, `RESULT_NOTES`),
`src/hash.ts` (`hashedEmail`, `hashedPhone`, and `valueCutter`, which cuts values and hashes out of Microsoft's texts), `test/results.test.ts` and
`test/hash.test.ts`.

**`MAX_RESULTS` is 350.** The longest entry takes 694 bytes with its comma, so 377 fit 262,144 bytes. With a goal name in plain ASCII 530 would fit.

## Done when

- **`runFixtures` passes for every operation of this step, with `accountOf`.** The three calls stand at the top of `results.test.ts`. No fixture was changed.
  `node autobuild/checks/tadb-checks.mjs tests results.test.ts:22 hash.test.ts:10`: `2893 tests passed`, `tadb tests ok`.
- **Plain values found 0 times.** `results.test.ts`, "stand in no request, error or refusal, in any spelling": 16 generated inputs of 12 results
  each. It searches every built request, every error (`message`, `code`, `field`) and every `TypeError` (text, stack and cause) for the values as given, trimmed,
  lower-case, URL-encoded and in base64. The answers repeat each value in each spelling, also where the text is shortened at 1,000 characters. With the
  cleaning taken out for a trial, all 8 of these tests failed.
- **`maxResults is measured: the longest entries fit, 50 more do not`** passes under this name. The first half is the request `sendResults` builds, the second
  half the same request with 400 entries through `campaignRequest`, which refuses it (`too_large`).
- `node autobuild/checks/tadb-checks.mjs`, each exit 0: `fixtures listConversions createConversion sendResults`, `changed`, `wire`, `scope`, `scope frozen`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Full `pnpm verify`, first run, exit 0 (`verify: ok in 1604.0 s`):

      Test Files  1492 passed | 26 skipped (1518)
      Tests  58477 passed | 48 skipped (58525)

Verify: exit 0
Verify time: 1605 s

No earlier full run was red.

## For the reviewer

- **An error on the wrong entry.** `build` and `parse` both ask `plan(ctx, input)`; `parse` counts the sent entries up and takes the error at that place.
- **A click id is taken by its form only** (1 to 64 letters, digits, `-`, `_`), as the brief settles it. A caller who puts bare telephone digits into
  `msclkid`, or an address into the name of a goal, sends them in plain form; the wire does not look for that.
- **What the cutting does not find:** a telephone number that Microsoft writes with other spaces or brackets than we were given, unless it is
  the E.164 text or its bare digits.
- 350 answers, each with its own error text, take `parse` about 0.15 seconds, and about 0.6 seconds when every text is 1,000 characters long.

## Rule 14:

Used, all installed for this package before: `@noble/hashes` (MIT) for SHA-256 and `libphonenumber-js` (MIT) for telephone numbers. Nothing was
copied, no dependency added, no search on npm made. The e-mail preparation is Microsoft's own rule in a few lines.

## Deviations:

- Two earlier files outside "Owns" changed, neither to repair a fault. `src/request.ts`: the error that `refuse` throws is now made by an exported
  function `refusal`, because a refused entry needs the same error as a value; tested in `request.test.ts`. `src/media.ts`: `base64` got the word `export`.
- Beyond the brief, with lines in `docs/DECISIONS.md`: a goal name with a control character or half a surrogate pair is refused (`bad_name`), else 350 entries
  would not always fit; a `ctx.now` in another form than `at` is refused; a safe whole number too large to be sent exactly is `bad_value`; a currency
  that is not three capital letters is refused.

## Unconfirmed:

The notes name them: the e-mail and phone preparation for this operation, a repeat of an entry that has only hashes, and the form of
the answer when all went well.

## Skipped:

No live check belongs to this step (no call to an advertising platform is allowed), so there is no new entry in `docs/HUMAN_TODO.md`.
No screen was built or left out.
