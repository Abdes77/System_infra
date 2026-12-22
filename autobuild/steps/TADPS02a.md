# TADPS02a · [free] Types; cases of the pace
Mark: free. It needs nothing that is missing: type declarations of our own and JSON cases, worked out from the spec.

Requirements: Q41.1301, Q41.1302, Q41.1303, Q41.1304, Q41.1306. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1301
Q41.1302 Q41.1303 Q41.1304 Q41.1306`

Beside: nothing; it is built alone.

## Outcome

The types of the rules and the reader of the cases exist, and so do the cases that define the pace: what runs, what ran, what may
grow, wait, be refused or be cancelled. The next steps make them pass and may not edit them.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/steps/TADP-types.md sections 1, 2 and 5
- autobuild/SPEC.md, with `req`: Q41.1301 to Q41.1306
- packages/records/src/contract.ts lines 280 to 312 (`Expr`)
- packages/ads-signals/test/cases/types.ts and packages/ads-signals/test/cases/anomaly.ts (how a case with its calculation reads)

## Owns

- packages/server/src/advertising/policies/types.ts
- packages/server/test/advertising/policies/cases/{pace,pace-state,pace-sums,pace-verdict,pace-launch}.json
- packages/server/test/advertising/policies/cases/cases.ts (types and reader),
  packages/server/test/advertising/policies/cases.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Any file that is not listed under Owns.
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `types.ts` is section 1 of TADP-types.md verbatim (the formatter may move commas).
- Every case file is `{ "cases": [...] }`; every case has `id` (unique in all files), `title`, `why` (the arithmetic, in numbers)
  and `expect`. `cases.ts` exports `cases(name)` and `attackCase(id)`; an unknown name or id throws. `attacks.json` and
  `rule-sets.json` come with TADPS02c.
- `pace.json`: `{ fn, args, expect, step }` with the functions of Q41.1302. At least 25 cases, and each of the seven lines of
  Q41.1303 at least once: 47 h 59 min 59 s and 48 h; the last second of the slow start; every number of lines 6 and 7;
  `splitLimits` with a tie, a floor, a lock, and `null`. Cases of `fullDaily` carry `"step": "TADPS05b"`, because it needs
  `largestMovableDaily` of the kernel; their expected value comes from the examples in autobuild/specs/part-41/NOTES.md section 8
  (60,000 at Google, up to the 3rd: 1,714) and from nothing guessed. All others carry `"step": "TADPS04a"`.
- `pace-state.json`: `{ rows, expect }` for `paceState`; at least 20: each kind of thing in flight in `pace.items`, in `settled`
  and in `runningMinor`; start A of 200 confirmed while start B of 800 is unknown (to note: 200) and B then failed; two of 850
  with past end days, the end day of the first in flight; a safety pause of a campaign the plan names and of one it does not; an
  end day that passed yesterday, today and tomorrow; a person's campaign; an unknown budget.
- `pace-sums.json`: `sumAgo`, `withSum`, `paceAt` of section 2 of TADP-types.md; at least 15: no entry, only a 0, an entry just
  younger and just older than 48 hours, a gap of 60 days, the first start after a gap, two changes in one second, 201 entries, an
  entry offered before the last one.
- `pace-verdict.json`: `{ question, expect }` for `judgePace`; at least 40: every row of the table of Q41.1304, each with one that
  passes and one that does not; every basis on a raise and on a start; the blocked start that passes a minute later, 48 hours
  later, at the end of the slow start, and never; two of 850 with past end days beside a half of 857, moved one after the other:
  the second waits while the first is in flight and is refused or waits after it is confirmed; a raise the account's sum blocks
  (waits, is never refused); a waiting start that is overtaken in each of the three ways of section 2; a stale decision at 2 and
  at 3 days; rules off with a cut (goes on).
- `pace-launch.json`: at least 8 for `judgeLaunch`: a swap of equal size, 1,000 for 1,714, ten new ones of 200 beside 1,000, only
  pauses, a raise of 25 % beside a cut, the slow start, a raise 10 hours after another.
- No amount in a case is taken from running our code: there is none yet, and the cases judge it.
- docs/DECISIONS.md: one line says that an end day in flight counts like a start in flight, as a correction of Q41.1306, and one
  that the noted sum holds confirmed state only.

## Done when

- `cases.test.ts`: ids unique; every member of every case has exactly the names and types of the function's arguments and answer,
  written out per function in the test (a missing, extra or misspelt member fails); the smallest numbers above reached; each
  function, row and answer named above occurs
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/cases.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `free`
  exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS02a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Rule sets and attacks (TADPS02c), account days (TADPS02b). Any function.

## Review

By an agent that did not see the work, on Opus at high effort. Work out every case of `pace.json`, `pace-state.json`,
`pace-verdict.json` and `pace-launch.json` yourself before you read its `why`. A reviewer does not run the full `pnpm verify`
(contract section 1).
