# Review of TAB2S01a

All 28 money stories and 12 window stories were worked out again from M1 to M13, from the inputs with the comments hidden. The method was one product or quotient at a time on a calculator, with the units left over given out by hand. No program that implements the rules was written. The answers of the window stories stood beside their inputs in the file I read, so those were not blind.

**Every answer as delivered was right.** No fault was found in a rule.

## Problems found and fixed

The problem was what the stories did not catch. Each fault below, made in the code, would have passed all 40 stories. I strengthened existing stories and added no new number, because the gates of TAB2S05b and TAB2S06a ask for `MS01..28` and `WS01..12` by name.

| # | Seriousness | Fault no story caught | Change |
| --- | --- | --- | --- |
| 1 | high | A refund shared out over the rows of the invoice instead of the weights (M7, M9). In every part refund both ways gave the same numbers. | MS18: the refund is 2012 instead of 1006. Right: +1098, −1283, −1827. Over the rows it would be +1098, −1282, −1828. |
| 2 | high | The rate of the period's first day taken instead of that of `paidAt` (M11). In every story that needs a rate and has a value, both were the same day. | WS08: the USD row is paid on 9 March for a period from 5 March, both days have rates. The value is 120794 (was 119970). |
| 3 | high | Days in both not kept at 0 or more (M10): a period long before or after the goal would count below 0. | WS03: a row whose period ended in September (0 days, value still 6943). WS06: a row whose period begins a month after the end (0 days). |
| 4 | medium | The days of a period counted from milliseconds instead of UTC days (M10). Every period of more than a day began and ended at the same time of day. | WS07: 23:11 to 00:30, still 31 days. WS03: 08:09 to 19:40, still 30 days. Values unchanged. |
| 5 | medium | With `total_excluding_tax` null, only exclusive tax taken off (M2). | MS03: `net` is null, its taxes are inclusive. Rows unchanged. |
| 6 | medium | Looking back to an older day when the latest stored day lacks the currency (M11). | WS10: ISK instead of KWD; 23 December has a rate for it, 29 December has none. Still null. KWD stays in MS16. |
| 7 | low | The final sum rounded half to even. | WS06: 4995 instead of 4985, so the sum is 8318.5. The value is 8319 (was 8309). |
| 8 | low | A missing rate of a row that does not belong to the unit makes the value null (M13). | WS07: the row of the older company is in USD, with no rate stored. Still 2046. |

The working in the comments was changed with each story. `revenue-stories.test.ts` has one new case for the periods, payments and rates of 2, 3 and 4, and two new expectations for 5. Nothing was loosened. The self-check cannot prove 1, 6, 7 and 8: they show only when code is run against the stories.

The tables in `autobuild/reports/TAB2S01a.md` are the builder's and were not edited. These entries are out of date there: MS18 (refund), WS06 (8319), WS08 (120794), and the descriptions of MS03, WS03, WS07 and WS10.

## Left as it is

- **Numbers beyond 2^53.** No story has amounts so large that JavaScript numbers go wrong where `BigInt` does not. The brief of TAB2S05b forbids number division, so its review should look for it.
- **A row with no day in common with the goal and no rate** (M11): 0 or null. The rules do not decide it and no story does. TAB2S05b must choose and say so.
- **M14 and M15, and a subscription unknown to `auth.subscription`** (M1) need the database and cannot be shown in these stories.

## Also checked

- The cases of the brief are all there. The Stripe objects agree with their lines, and `shapes.ts` works out no answer.
- The story files import only the SDK's types.
- No product code, no secret and no copied file; the scope was kept to the step. No frozen contract file was changed.

## Commands, after the last change

- `node autobuild/steps/tab2-checks.mjs passed 5 packages/server/test/billing/revenue-stories.test.ts`: 84 tests passed
- `node autobuild/steps/tab2-checks.mjs types` with the four files: the types hold
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0

No full `pnpm verify` was run: the brief and `TAB2-common.md` leave it to the next step.
