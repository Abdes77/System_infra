# Review of TAB2S01b

I worked out FS02, FS11, FS12, FS13, FS14, FS16 and FS17 with my own transcription of the formula of design 5.2, without `@erp/experiment-rules`. Every number in the stories agrees, also those in the comments that name a wrong reading. Then I asked for each rule F1 to F15 which story fails when code breaks it. No product code was changed, by the step or by this review.

## Problems found and what was changed

1. **Serious: FS17 demanded something its home could not give.** It called `keep` two minutes after the last verdict and expected nothing new. The five minutes of F15 belong to the pass of the tick (TAB2S07a). `keepVerdict` (TAB2S04c) works the verdict out whenever it is asked, so with the story frozen TAB2S04c would have been blocked, or would have hidden a wait in its test adapter. The brief also says "the next `keep` keeps a new verdict".
   - That call and its check are gone. It is a correction of a wrong check: TAB2S07a has its own test, `a verdict within five minutes`.
   - `keep` in `home.ts` says where the five minutes belong. There is a line in `docs/DECISIONS.md`.
   - The memory home still waits five minutes. With that and its list of reasons taken out, all 17 stories passed too, so both kinds of home can be told them.
   - The line in the builder's report "FS17 calls it two minutes after the last verdict and expects no new one" no longer holds.
2. **Medium: eight ways to break a rule that no story found.** Each now has steps in an existing story and a faulty copy of the memory home that only the named stories find:

| Rule | Fault | Found by |
| --- | --- | --- |
| F5 | an amount below 0 is added (the only -1 told was of a share) | FS03 |
| F5 | a unit the answer never names is asked for ever, never missing | FS04 |
| F12, `settledUntil` | a unit not counted is waited for, so the test is never complete | FS12, FS13 |
| F13 | the 28 days of `compareRates` instead of the test's `maxDays` (the story had 28 too) | FS11 |
| F14 | missing units of every goal, not of the winner goal | FS13 |
| F15 | no new verdict after new results alone | FS17 |
| F15 | no new verdict when only a day has passed, so `minDays` never names a winner | FS11 |
| F15 | no new verdict when only `complete` changed | FS12 |

FS13 now also tells that the kept verdict follows the 2 % rule, not only the report.

## Checked, no change needed

- Every story can be told through `FiguresHome`. The two extra members, `keptVerdicts` and `forget`, are needed and recorded.
- FS14 has all four places, each with its own faulty copy. FS17 holds the bound for two challengers.
- `measured-kinds.ts` builds on the stand-ins that exist; there is no second copy. No third-party file was copied, and no frozen contract file was changed.

## Left open

- F2 (length of a goal key, `:` in it), the report of a wrong value, the alert for missing results, a kind without `measure`, and `rev` as a reason for a new verdict cannot be seen through `FiguresHome`. The builder's report lists them for the later steps.
- `waitingFor` of a `rate` goal with a proven leader before its least days: the rules can be read as `days`; the memory home says `units`. No story tells it, so TAB2S04a decides.

## Commands, after the last change

- `tab2-checks.mjs tree TAB1S04b TAB7`: exit 0
- `tab2-checks.mjs named 'memory FS01..17: |a faulty home' …/figure-stories.test.ts`: 41 tests passed, every asked name among them
- `pnpm install --frozen-lockfile`, `pnpm check:imports`, `tab2-checks.mjs kept-out`: exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0

No full `pnpm verify`: TAB2-common.md says a reviewer does not run it, and the next step's full run covers this change.
