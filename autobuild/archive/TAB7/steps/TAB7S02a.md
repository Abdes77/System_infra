# TAB7S02a · Cases first: the runner and the arithmetic

## Outcome

The expected answers of the arithmetic (lead, verdict, rates, split, forecast) are written down as data before any of it is built, worked out from the rules and not from code. One runner compares
any group of cases with `src`, for this step, for S02b and for every pull request after the track. From this step on these files are frozen; S03 must satisfy them.

## Read

- autobuild/steps/TAB7-rules.md: sections 1 to 6 and 11 to 13 (they quote the design; you need neither the design nor the spec)
- packages/experiment-rules/src/contract.ts and src/constants.ts
- packages/ads-signals/test/random.ts (the seeded generator) and, for form only, the first 60 lines of packages/ads-signals/test/reference.ts

## Owns

- below packages/experiment-rules: test/cases/{lead,verdict,split,forecast}.json, test/reference.ts, test/cases-run.ts, test/run-cases.mjs, test/cases.test.ts
- docs/DECISIONS.md: `- TAB7S02a: …` lines (rules section 12)

## Do not change

- src/** : if a type does not fit a case, say so in the report.

## Interfaces

Each case has `name` (what it shows, in words), `why` (section and line of the rules file), `input`, `expect`. At least:

- `lead.json`, 40: totals of 1 to 3 stages, `share` and `amount`, `more` and `less`; at least 8 at 80/20, 6 at 95/5, 5 with growing shares, 4 with shares in basis points, 3 with a stage where one share is 0, 4 on each side of
  50 units, 15 expected and 100 hits, 4 on `uncutLead` (number, below zero, null, units that differ), one without units; and 10 more that throw. A case keeps the values themselves as `[[value, how many], …]` per stage and version beside the totals.
- `verdict.json`, 36: every line of rules section 3, among them: worse without `enough` (nothing dropped), worse before `minDays` (dropped), ahead before `minDays`, ahead on the winner goal and worse on a guard goal, three challengers of
  which one was dropped earlier (`c` stays 3), the same totals with and without `watching`, `uncutLead` below zero and null, largest lead first and then checked, `leadsDiffer` on both sides of the tolerance, no difference with and
  without `enough`, `complete`, no challenger left, `broken` before all else; 12 of them for `verdictOfRates` (in a member `rates`), on both sides of `maxDays`.
- `split.json`, 16: for each df a count just below and just above p = 0.0001, shares 50/50, 80/20, 95/5 and four versions, a share of 0, no units. (S03 tests the distribution function itself against the nine printed values.)
- `forecast.json`, 14: the six figures of rules section 6 with `within: 0.25` of the medians, `hitShare` present and absent, 1 to 3 `challengers`, a minimum number that decides, null above 3,650 days, no units per day.

`test/reference.ts` is the second calculation, imports nothing of `src`, and goes another way than the formulas over totals: it walks through the single values, computes `g` for each unit, and mean and variance by Welford's method; the bound R with
its own code; chi-square from `simple-statistics` or by direct summation. The expected figures of `lead.json`, `verdict.json` and `forecast.json` come from it. The expected **answers** of a verdict are worked out by reading the rules, never by running code you wrote for that.

`test/cases-run.ts` exports `runGroup(group, functions): string[]`: the disagreements (case, member, expected, got), also when the call changed its input (compare a deep copy). A figure agrees when
`|got − expected| ≤ 1e-9 · max(|expected|, goal.baseline, 1e-3)` for lead and verdict (a lead near 0 comes from cancellation and has no digits of its own), else within 1e-9 absolute or of its size, whichever is larger; `within` where a case has it.
It reads the optional `test/disputed.json` as rules section 13 says.

`test/run-cases.mjs <group …>` loads `../src/index.ts`, runs groups (`lead verdict split forecast`, and `limits guard move` for S02b: write all seven, a group whose file is missing fails), prints `<group>: <n> of <n>` and every disputed entry, and exits 1
for a disagreement, a missing function, or fewer cases than the numbers above (S02b adds its own to the same table). `--self <group …>` needs no function: shapes, unique names, numbers of cases, every expected figure against `reference.ts`.

`test/cases.test.ts` (vitest) runs the `--self` part for every group that has a file, and, **for every group whose functions `src/index.ts` exports, expects `runGroup` to be `[]`**; other groups are listed as not built yet. So the cases guard
`src` in every `pnpm verify`, also after this track.

Rule 14: known algorithms (chi-square, Welford): `simple-statistics` is installed; use it where it has the figure, look once in npm if it has not; allowed licences only; copy no file (a copied one would need its row in THIRD_PARTY.md). Say in the report what was searched and used.

## Done when

- `node packages/experiment-rules/test/run-cases.mjs --self lead verdict split forecast` exits 0 and prints the numbers
- `node packages/experiment-rules/test/run-cases.mjs lead` exits 1 and names the missing function; the runner's own test shows with a stand-in function that a wrong figure, a changed input and a fourth disputed entry fail
- `pnpm test packages/experiment-rules` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report lists, per file, which line of the rules has which cases, and every place where the rules file left a choice, with the choice made (also in docs/DECISIONS.md)

## Out of scope

- Limits, guard, move (S02b); any function of `src`; simulations (S06a).

## For the reviewer

Work out at least ten cases of `verdict.json` by hand from the rules file before you look at `expect`, and three leads with your own few lines of code. Check that the runner can fail. A wrong case found later costs the most.
