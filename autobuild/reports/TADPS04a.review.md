# Review of TADPS04a

`pace.ts` is right and was not changed. Two behaviours had no test; both tests are added.

Reviewed on: Opus 5.6

Changed after the full run: `packages/server/test/advertising/pace.test.ts`

No frozen contract file changed.

## Found

1. **Minor, fixed (missing test): a running campaign may run with less than it has, also above the pace.** The builder's DECISIONS line says so, but code that allows only exactly the present budget passed all 87 tests. Test added.
2. **Minor, fixed (missing test): an amount never leaves the safe whole numbers.** With `sumAgoMinor` near 2^53, 1.2 times it is held at the largest safe integer. Without that line of code all tests still passed. Test added.
3. **Minor, left as it is: a deviation reported as "none".** The brief says an unknown `id` throws `RangeError`. `mostDaily` does; `mayRun` takes an unknown id as a campaign still to be created. The builder wrote this in `docs/DECISIONS.md` and under "Deviations" in the report, but calls it a choice the brief left open. I kept it: it follows PL-21 (the review of TADPS02a), and it cannot open room, because the whole budget asked for is counted beside every running campaign. A caller of `mayRun` (TADPS05a and later, TADA) gets no error for a mistyped id.

## Checked

- **The shared text.** The code block is byte for byte the same in `autobuild/SPEC.md` (Q41.1302), `autobuild/specs/TADA/SPEC.md` (Q41.1411) and the string in `pace.test.ts`. The test compares every exported declaration of `pace.ts` with it, and only `fullDaily` is missing.
- **The answers.** I wrote `slowStartUntil`, `mostAccount`, `mostDaily` and `mayRun` a second time from Q41.1303 in a throw-away script and compared 60,000 generated accounts, with instants at and one second beside the 7 days and 48 hours: no difference.
- **`splitLimits`.** 60,000 generated splits: `null` exactly when locked amounts and floors pass the total; locked amounts kept; no account below its floor; the sum never above the total, and equal to it when an open account has a share; each part within one unit of the exact one; the order of accounts changes nothing.
- **The tests.** 14 faults planted one at a time in `pace.ts`: 12 were found by the builder's tests, the other two are items 1 and 2 and are found now. The file was restored each time (compared with a copy).
- **Errors** name the member and never the value. No secret, no placeholder, no import, nothing of `fullDaily` or of TADPS05a.
- **Rule 7:** no copied file, nothing for `THIRD_PARTY.md`.

## Checks after the change

- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/pace.test.ts`: 89 passed, ok.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`, `frozen`: ok (255 cases compared with f7136b111).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run (contract section 1: a reviewer does not). The builder's record says exit 0 in 1409 s; it was made before the two tests were added.
