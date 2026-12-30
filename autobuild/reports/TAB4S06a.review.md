# Review of TAB4S06a: what came out, in plain words

Seven problems found and repaired, all in sentences outside the 16 cases, all in packages/server-admin/src/experiments/result-text.ts (catalogue: locales/en.json). The 16 cases still read to the letter as `expected`. No frozen contract file changed, no path of point 5 changed, nothing copied.

## Found and changed

1. **Serious: a lead was told while only one version had results.** `reading.ts` drops a lead only when both sides together have no unit, so with results of one side `leadOf` answers a lead against the expected baseline. The text then said "version B is ... ahead of version A" with no result of one of them. Now a lead, and the second money figure, are told only when both have a result in the stages they shared (`isCompared`). Cases: "gives no lead while only version a / b has results", "gives no lead for results of stages in which the versions were not both given out".
2. **Serious from track TAB3 on: the length of the watch came from `watchedUntil`.** On origin/claude/final-build-tab3 (`moves.ts`, `watchedUntil`) that field is the time of the last look plus 60 or 180 minutes, so the text would have said "For 0 days it is watched". It is now the 14 days of the rules; a case ties the number to `nextMove`.
3. **Medium: "no difference" of two rates named wrong figures.** `compareRates` holds the difference against the share of both together (`sameWithin`), the sentence named the goal's tolerance and baseline: 30% and 32% with 10% expected read "less than 10% of the 10.0%". New key `why.sameClose`, without figures.
4. **Medium: rule R8 was not kept for `sure.worse`.** For measure `rate` it was said whatever `maxDays` was; now only up to 28 days, as `sure.winner`.
5. **Medium: tests of a kind that watches itself.** The range ("wrong in at most about 5 of 100") was told although the bound does not hold there; a return with the kind's own code read "A limit stopped it"; a decline with one read "Staff decided"; "For 14 days" and the tolerance of `why.same` are the engine's. Now: no range, no length of the watch, new key `done.returnedOther`, `done.kept`, `why.sameClose`.
6. **Small: a decline with an unknown code** said that staff decided. Only `by_staff` says so now.
7. **Small: the rule of 2% missing results stood a second time.** `missingResults` of `@erp/server/experiments` answers it now; the constant left only sets the decimals of the figure told.

New sentences, for reading:
- `why.sameClose`: "The versions are so close in these results that the test calls it no difference. That does not show that they are the same."
- `done.returnedOther`: "Version A came back (kind_said_so)."

docs/DECISIONS.md has one new line for these. The fixture `watching` of the test now has a `watchedUntil` of one hour, as TAB3 writes it; no test was loosened.

## The questions of the brief

- Is every sentence true, and does it say what is to be done? I read the texts of the report against the reports they come from; the faults are the ones above.
- "Done when": 16 cases, each its own test; every key has a case (the last test walks the catalogue, the two new keys with it); the reports of the 15 cases of `amount` and `share` equal `reportFrom`; the four changed parts of the spec's sentences stand in docs/DECISIONS.md.
- result-cases.json equals autobuild/steps/TAB4-result-cases.json as data (only its layout differs); the catalogue has only added keys, no given sentence is changed.
- Filling is strict, names and goal keys are filled once, an error is reported with its code alone. `minorDigits` and its line in the exact list are as the brief says.

## For later steps

- TAB4S06b: `watchedUntil` is not needed any more (the builder's report says it is). `figures` must hold the rows of the winner goal and of `<goal>:missing`: without them no lead and no `why.missing` is told.
- TAB4M3, when TAB3 is in: `WATCH_DAYS` is not exported by `@erp/experiment-rules`, so the 14 stands here as a constant that the case above guards.

## Left as it is

- A challenger that leaves the test because another one came into use has the drop code `shares` in TAB3: it reads "was taken out when its share was set to zero". True, but it does not name the reason.
- A goal's time under a day reads "within less than a day".

## Commands

- `node autobuild/steps/tab4-checks.mjs needs TAB2`: TAB2 merged
- `node autobuild/steps/tab4-checks.mjs tests --count '40:...result-text.test.ts' ...`: 89 tests passed
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'so only staff can put version B into use'`: 1 text
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `pnpm test` of kinds.test.ts and result-text.test.ts: 131 passed
- Not run: the full `pnpm verify` (TAB4-common.md, "For every reviewer"), and `verified` and `report` of the gate, which look at the builder's report.
