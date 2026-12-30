STATUS: DONE

Verify: exit 0 (the step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each exit 0; no whole `pnpm verify`, as the brief says).

This is attempt 2. Attempt 1 failed only because it exported `chance` from the protected `test/documents.ts`. That file is as committed again; the tests now take their chance from a new helper, `packages/market/test/chance.ts`. The rest of attempt 1's work was read, kept, and measured again here. Attempt 1 left no report, so what is said below about its order of work comes from the files.

## Done when

**`pnpm test packages/market/test/secrets.test.ts`**: exit 0, 15 tests.
`extra members: 0 of 500 accepted`, `free texts: 0 of 500 accepted`. Every way, place, member name and language was used, or the test fails. The table `WAYS` names the 13 pairs of way and kind left out, each with its reason; `leftOut` names two more limits (only the condition keeps a line feed; a unit of 10 characters is too short for some writings). Where a telephone number has further digits next to it (over 15 together), the test asks that the issue overlaps the number, not that it covers it: where such a number ends is a guess.

**`pnpm test packages/market/test/auction-model.test.ts`**: exit 0, 31 tests, ten of them the model by hand.
`auctions compared: 10000`, 0 different. Among them: more than 60 late bids 1,230 auctions; stops 8,744; the seller bids 10,466; a wrong currency 9,847; over the largest 3,570. All 28 counts have a least number in the test.

**`pnpm test packages/market/test/hostile.test.ts`**: exit 0, 148 tests.
`calls 80000, threw 0, slowest 4.85 ms, measured again 10`. The slowest includes single first readings under 5 ms, with their pauses. With the limit set to 2 ms for one run by hand, so that every slow value was read five more times, the worst value took 3.3 ms. Growth: 67 cases of ten times the size, the most 15.1 times (limit 20).

**`pnpm test packages/market/test/speed.test.ts`**: exit 0, 54 tests. Readings alone:
- `matches`: 56.9 ms for 100,000 pairs (target 200, half is 100); 4 times the pairs 52.7 to 212.6 ms, 4.0 times (limit 8).
- `textIssues`, 4,000 characters, 25 texts: slowest 1.31 ms (target 5, half is 2.5), honest texts 0.87 ms; 32,000 characters at most 11.0 times (without width 0.29 to 3.19 ms; honest texts 0.30 to 3.18 ms; limit 20).

**Planted faults**, each tried by hand in this attempt and taken out (the sums of all files of `src` were the same afterwards):
- secrets: `price` takes any member: found (10 of 500 accepted); other digits not folded: found (56 of 500).
- auction-model: 120,001 for 120,000 ms: found, with the smallest auction shown.
- hostile: what the input throws is passed on: found; the limit on a row of marks lifted (time): found.
- speed: `matches` with extra copies: found (2,498 ms); `textIssues` working out the letters again for each hit: found (up to 10.7 ms).
- Two tries showed nothing: one replacement did not apply, and one made the code so slow that I stopped the run.

**`text.test.ts`**: `honest texts with a hit: 2 of 300` (0.7 %, limit 2 %).
**`pnpm test packages/market`**: exit 0, 17 files, 897 tests; bundled 34,720 bytes of 40,000.
**`--only typecheck`, `--only lint`, `--only check`**: exit 0 each.

## The five KPIs

| KPI | Reading | Target |
|---|---|---|
| KSHO17-pure | 0 of 1,000 | 0 |
| KSHO11-pure | 0 of 10,000 | 0 |
| TSHO18-honest | 2 of 300, 0.7 % | 2 % |
| TSHO18-hostile | 0 throws in 80,000, slowest 4.85 ms | 0; 5 ms |
| TSHO18-speed | 56.9 ms; 1.31 ms | 200 ms; 5 ms |

## The second model

Model: written without reading the code. This holds for attempt 2 as seen by me: I did not open `src/auction.ts` or `auction.test.ts`, and I checked the model against the brief's rules. For attempt 1 it rests on its files and cannot be proven: the model imports nothing and has a shape of its own (a list of all that happened).

- `sha256sum` of `auction-model.ts`: `861238c68e16d311b2af86924a102aefec93c7115a77e5652989f98382be4554`, the same before and after this attempt.
- The model file was last written at 05:46:35, before `auction-model.test.ts` (05:49:17) and before `src/auction.ts` was last touched (05:49:59, with content equal to the commit of S04). So it was not corrected after that; whether an earlier sum existed is not known.
- Differences found in this attempt: none. Attempt 1 left no list of its own. One trace is in the test and in `docs/DECISIONS.md`: no rule says what `reached` is without a reserve, and the test reads it as "would end as sold", so `true`. S06 should judge that reading.
- `src/auction.ts` was not repaired. For the planted fault it was changed by a replacement of the number, without opening it, and put back.

## Repairs in `src` (from attempt 1, kept)

- `docs.ts`, `parse.ts`, `form.ts`: inputs that took a parser over 5 ms. A text with more than 30 marks in a row is `not_text`; reading stops at 65,536 bytes of texts (then only `too_large` is told) and at 100 issues; an issue's path has at most 20 names; of an object with more than 200 members only those with a name of a document are read on. Cases in `docs.test.ts`.
- `text-phone.ts`: a number of 7 or 8 digits from `0` behind a small number (`9 0701234`) was missed. Cases in `text.test.ts`, also for prices that stay free.
- `text.ts`, `text-fold.ts`, `text-address.ts`: quicker, with no change of what is found intended.
- No existing expectation in the tests of S01 to S04 was changed, only cases added.

Decided: the three lines `TSHO18S05` at the end of `docs/DECISIONS.md` (limit on marks and reading; numbers behind a small number; `reached` without a reserve).
Decided: `test/chance.ts` repeats the short generator of `documents.ts`, because that file is protected and does not export it.

Existing code (rule 14): `fast-check`, already installed, makes the values of any shape; nothing else in this step is generic, so nothing was searched or copied.

Deviations: the order "sum, then run" of the model could not be witnessed for attempt 1, see above.

Skipped: none.
