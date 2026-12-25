# Review of TADKS11

One gap in the tests (small) and one incomplete comment found and mended. No wrong figure found.

## Found and changed

1. Small, missing test: `fundsNeeded` answers `unknown` when the sum of the managed accounts is outside the safe integers, but no test held it: with that check taken out all tests still passed. Added to `packages/ads/test/funds.test.ts`: three accounts of 2.6663 x 10^15 are summed exactly, a fourth makes the need unknown.
2. Small, comment: the text above `fundsNeeded` in `packages/ads/src/funds.ts` did not name that cause of `unknown`. It does now. No behaviour changed.

Checks: exit 0
(`pnpm test packages/ads/`: 2,829 tests; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full verify was not run: only files of `packages/ads` changed, documents apart, see TADK-common.md. The gate commands `cases spend TADKS11`, `run spend item`, `spot spend item`, `signatures worstCase`, `exports TADKS11`, `kept spend item guard watch`, `mended TADKS11` and `time 14`, 9.3 s, pass too.)

## Worked out by hand from the spec, then compared (all equal)

`this`; `next`; open up to the end; spent. Zone UTC, `b` 1,000, nothing read and 16 January 2027 at noon unless said otherwise.

- Google, end 10 February: min(16 x 2,000, 30,400) = 30,400; 30,400; 30,400 + 10 x 2,000 = 50,400; 0.
- Meta, `b` 950, end 3 February, 27 January at noon: 4 x 1,662.5 + 1,662.5 = 8,312.5, so 8,313; 4 x 6,887.5 + 1,662.5 = 29,212.5, so 29,213; 6,650 + 4 x 1,662.5 = 13,300; 0.
- Microsoft, end 10 February, `set_budget` to 2,000 in flight: min(16 x 4,000, 4,000 + 31 x 2,000) = 64,000; 28 x 2,000 = 56,000; 64,000 + 10 x 4,000 = 104,000; 0.
- LinkedIn, connected, no end day: 2 x 2,000 + 2 x 7,000 = 18,000; 28,000; 46,000; 0.
- Amazon, end 5 February, `since` 10 January with `p` 500: 16 x 2,000 = 32,000 (5e); 28,000; 32,000 + 5 x 2,000 = 42,000; 0.
- TikTok, managed, only a lifetime budget with 5,000 left, 700 read on the 10th (settled) and 300 on the 15th (open), 2,000 spent before: 6,000; 5,000; 5,300; 2,700. Funds needed 8,000.
- Conversion: 151 yen x 0.0066503 = 1.0042 dollars, so 101 cents; 0.308 dinar x 3.256 = 1.0028, so 101.

## Checked

- `Reference corrected: Q41.111, 8`: right. The spec says a costless item needs no end day only while its budget is 0 in the state counted; with 1,000 in flight state B has no last day, so the managed account has no figure. The new fixed case says the same and no other case changed.
- 27,000 further generated accounts (throwaway test, not kept) against the reference: end days in flight up to 220 days ahead, `since` from 60 days ago to 150 ahead, scattered rows and figures, unlisted items. All three figures equal, and `spentMinor` equal to a sum of its own.
- 19 deliberate mistakes put into `spend.ts` and `funds.ts` one at a time: 14 were caught. One was the gap above; the other four change no result (the same condition is also held elsewhere).
- Malformed data of Q41.116, each kind; the order of the ids; rounding per account; missing and invalid rates; the short cut for whole periods far ahead.
- The two test files outside "Owns" (`spend-items.ts`, `spend.test.ts`): only the calls follow the new signature, no assertion was loosened.
- No stub, no secret, no copied file, no new dependency, no frozen contract file changed.

## For TADKS12 to TADKS14

The two warnings in the build report hold: `isTooLarge` must refuse or pause by itself, and nothing here checks `total.limitMinor` and `funds.receivedMinor`, so the guard must.
