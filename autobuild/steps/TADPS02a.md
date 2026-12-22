# TADPS02a · [free] Types; cases of pace, rule sets and attacks
Mark: free. It needs nothing that is missing: type declarations of our own and JSON cases, worked out from the spec.

Requirements: Q41.1301, Q41.1302, Q41.1303, Q41.1304, Q41.1306, Q41.1310. Print them: `node autobuild/steps/tadp-checks.mjs req
Q41.1301 Q41.1302 Q41.1303 Q41.1304 Q41.1306 Q41.1310`

Beside: nothing; it is built alone.

## Outcome

The types every later step is written against exist, and so do the cases that define the pace, the check of a rule set and the
attacks the track must stand. The next steps make the cases pass and may not edit them.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/steps/TADP-types.md, all of it
- autobuild/SPEC.md, with `req`: Q41.1301 to Q41.1306, Q41.1310, Q41.1311
- packages/records/src/contract.ts lines 280 to 312 (`Expr`, `VarName`, `Scope`); packages/ads-signals/src/defaults.ts
- packages/ads-signals/test/cases/types.ts and packages/ads-signals/test/cases/anomaly.ts (how a case with its calculation reads)

## Owns

- packages/server/src/advertising/policies/types.ts
- packages/server/test/advertising/policies/cases/{pace,pace-sums,pace-verdict,pace-launch,rule-sets,attacks}.json
- packages/server/test/advertising/policies/cases/cases.ts (types and reader),
  packages/server/test/advertising/policies/cases.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Any file that is not listed under Owns.
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `types.ts` is section 1 of TADP-types.md verbatim (the formatter may move commas).
- Every case file is `{ "cases": [...] }`; every case has `id`, `title`, `why` (the arithmetic, in numbers) and `expect`.
  `cases.ts` exports `cases(name)` and `attackCase(id)`; an unknown name or id throws.
- `pace.json`: `{ fn, args, expect }` with the functions of Q41.1302. At least 25 cases, and each of the seven lines of Q41.1303
  at least once: 47 h 59 min 59 s and 48 h; the last second of the slow start; every number of lines 6 and 7; `splitLimits` with a
  tie, a floor, a lock, and `null`. Cases of `fullDaily` carry `"step": "TADPS04b"`, because it needs `largestMovableDaily` of the
  kernel; their expected value comes from the examples in autobuild/specs/part-41/NOTES.md section 8 (60,000 at Google, up to the
  3rd: 1,714) and from nothing guessed. All others carry `"step": "TADPS04a"`.
- `pace-sums.json`: `sumAgo`, `withSum`, `paceAt` of section 2 of TADP-types.md; at least 15: no entry, only a 0, an entry just
  younger and just older than 48 hours, a gap of 60 days, the first start after a gap, two changes in one second, 201 entries, an
  entry offered before the last one.
- `pace-verdict.json`: `{ question, expect }` for `judgePace`; at least 35: every row of the table of Q41.1304, each with one that
  passes and one that does not; every basis on a raise and on a start; the blocked start that passes a minute later, 48 hours
  later, at the end of the slow start, and never; a raise the account's sum blocks (waits, is never refused); a stale decision at
  2 and at 3 days; rules off with a cut (goes on).
- `pace-launch.json`: at least 8 for `judgeLaunch`: a swap of equal size, 1,000 for 1,714, ten new ones of 200 beside 1,000, only
  pauses, a raise of 25 % beside a cut, the slow start, a raise 10 hours after another.
- `rule-sets.json`: `{ value, cleared, tenant, expect: [{ code, path }] }`; at least 30 bad ones: every code of `RuleProblem`,
  every parameter below its smallest and above its largest value, a parameter of the pace by name (`raisePerMille`), `minPoints`
  above `window`, 21 nodes, a variable the signal does not give, `gt` on true and false, a `field` operand, a prototype name, an
  amount in a rule, a number as text, null, a list; and at least 5 good ones with `expect: []`, the most aggressive legal set
  among them. `tenant: true` goes to `checkRule`.
- `attacks.json`: `{ id: "A-<n>", title, given, attempt, expect, step }`, at least 25. `step` is the first step that can really
  run it, and one whose checks in autobuild/plan.json have `attacks --step <its id>`. Among them: another tenant's account,
  campaign and plan; a rule that names an amount; a parameter for the pace; a rule set changed between decision and claim; a raise
  approved by staff on the fourth day; two raises at once; a pause and a larger start under a new key, again and again; a start in
  flight that nobody counts; an end day past and moved later; a reconnected account that starts at full; an undo of a large cut a
  month later; a term with control characters, one of 81 characters, one that is a tenant's brand; a truncated list of words; the
  last ad paused twice in one day; a decision stored and never handed over; the rules switched off while a raise waits;
  `split_accounts` switched on without the confirmation; a condition that throws.
- No amount in a case is taken from running our code: there is none yet, and the cases judge it.

## Done when

- `cases.test.ts`: ids unique, every member filled, the smallest numbers above reached, each code, function and row named above
  occurs, `attackCase` throws for an unknown id
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/cases.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `attacks --complete` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS02a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- The account days (TADPS02b). Any function.

## Review

By an agent that did not see the work, on Opus at high effort. Work out every case of `pace.json`, `pace-verdict.json` and
`pace-launch.json` yourself before you read its `why`; then add the attacks that are missing. A reviewer does not run the full
`pnpm verify` (contract section 1).
