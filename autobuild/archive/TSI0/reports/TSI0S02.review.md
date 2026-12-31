# TSI0S02 · Review

No expected answer was wrong. Five gaps were found, none serious; all are closed. One reading of the design is passed on to Review F, unchanged.

## Found and changed

1. **Three definition cases did not prove their clause** (medium). Their base was refused as well, so `defineAutomation` would have thrown without the rule in question.
   - define-018 (two parts with one key): the base also held an undeclared part. It now has two parts `prompt` and a base that fits.
   - define-068 (`maxChars` 0) and define-072 (`maxItems` 0): the base was too long for the limit. It is now empty there.
2. **"The returned object is frozen" (Q44.102) had no check** (medium). `define.run.test.ts` now asks, for every accepted definition, that the answer and everything inside it is frozen.
3. **Stage 4 over tenants: the 14 days had no case** (low), because the early figure of every start takes 30 days. New: next-118 (exactly 14 days, `finish`) and next-119 (one second less, `stay`, `time`), with an early figure of 10 days.
4. **Stage 3 with an incomplete list and no verdict had no case** (low). New: next-120 (`stay`, `figures`; plan P19 and rule 4f of S06).
5. **Links in capitals had no case** (low). The rule table of S03 says "in any case" for amounts only. New: content-127 (`WWW.FIRMA.SE`), with a line in `docs/DECISIONS.md`.

Counts now: contents 127, next 120, all other files as reported.

## For Review F: choose-044

Stage 4, the tenant takes part no more, the unit was drawn for the old version: the case answers `against`, not counted.
- For it: rule 3 of Q44.105 ("arm `old` gives `against`") and design 5.5 ("a unit keeps the version it was given, until a return or a freeze").
- Against it: design 5.5 and 5.6 ("the version in use only"), which read by the letter would give the version in use.

The design says both and the spec decides, so the case stays. Either answer is an accepted version and counts nothing.

## Checked

- All cases of the eight files were read against the design, the spec and the "Rules" of S03 to S06, more than the sample the brief asks for. No function under test was written for it.
- Worked out again with a calculator, all in agreement:
  - `numbers.json`: `harm` 078 to 092 from the sums written out by hand; all 16 fixed points of `splitLeast` by the sum of binomial terms, each with the value one lower failing (for 5 % against 0 and 1 the least of three decides).
  - By hand: the t values of number-105 to 118; the byte counts of content-007 to 010; the day counts of `next.json`; the bounds of return-085, 089, 090, 092 and next-052; the split sums of return-024 and 037 to 039.
- `load.ts`, `shape.test.ts` and the nine runners: no runner can pass on `not built` or on an empty list. Characters that cannot be seen stand as escapes in the JSON.
- The builder's claim "no function under test, also not in the scratch folder": the folder holds simulations with a `harm` and a split (`proto.mjs`, `proto2.mjs`, `p3.mjs`), but their times (02:12 to 02:14 UTC) are before the build session began (02:33). They belong to the planning.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No secrets. No frozen contract file changed.

## Commands, after the changes

- `node autobuild/steps/tsi0-checks.mjs tests cases/shape`: 29 passed, "tsi0 tests ok"
- `node autobuild/steps/tsi0-checks.mjs runners-red`: "tsi0 runners-red ok"
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (`check` again after the line in `docs/DECISIONS.md`)
- The full `pnpm verify` was not run: the brief forbids it in this step.
