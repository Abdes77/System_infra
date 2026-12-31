STATUS: DONE

Done when:
- a case per bullet of Q41.108, per `reason.code` and per value of `pausedBy`: `packages/ads/test/diff-change.test.ts` (109 cases): `pnpm test packages/ads/`: pass. Most cases also apply their answer and ask again: no change, same problems
- the combined diff of TADKS03 to TADKS06 read once more for seams: what was found is under `Seams:`
- properties over 2,000 generated pairs, ten seeds of 200 in `diff-apply.test.ts`, `-2` and `-3` (generator and checks in `test/pairs.ts`): pass. Per pair: applied and called again gives no change; no two changes have the same key; another order of `live` gives the same bytes, and so does `live` without strangers' and other plans' objects; every id named is one of ours. Where nothing was in the way, what runs is also compared with the plan by code that does not use `src/diff.ts`. Once beside the gate: 100,000 pairs (500 other seeds): pass
- 21 small faults put into `src/diff.ts` one at a time: 18 were caught at once; cases were added for the other three, which are caught now
- `planVersionProblems`: a case for each member of a campaign, an ad group and a form; the type of the table sees to it that none is missing: pass
- `node autobuild/steps/tadk-checks.mjs exports TADKS07`: "9 values and every type"; `signatures planChanges`: "1 signatures"; `mended TADKS07`: "0 mended files named"
- `node autobuild/steps/tadk-checks.mjs time 8`: "1337 tests in 6.2 s of 8" (three runs of near this size: 6.2 to 6.6 s)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

Verify: exit 0
Verify time: 1490 s
Rule 14: nothing was searched for on the registry: comparing a plan with our own `LiveObject` list is platform-specific. Used what is there: `planPath`, `adContentHash`, `changeKey`, `objectMarker`, `inPlanOrder`, `pointer`, `canonicalJson`, `CAPABILITIES`, and `fast-check`.
Settled details: in docs/DECISIONS.md under TADKS07. The ones to look at first: (1) only a nearer end day is set, with a seventh reason code `plan_end_day`; (2) an ad group that stops gives one change, as a campaign does; (3) an `error` in a campaign keeps it from being switched on; (4) what still runs in an account the plan has left is named, not paused; (5) `planVersionProblems` also names a changed goal.
Plan changes needed: no brief contradicts the code, so none has to be rewritten. Three facts for later work. TADKS16 (a plan's new version in the stand-in): pass over `dates` at the `startDay` of a campaign that runs already, pause a campaign in place of sending a last day that is over, and pause what `account_unknown` names. TADKS19 (documents): the same three belong to what the caller owes. The server's track: `LiveObject` has no `platform`, so the last campaign of an account cannot be paused by `planChanges` when a version drops it; a member `platform` on `LiveObject` (design 14.5) would close this.
Provides: `test/apply.ts`: `applyChanges(live, changes)` gives the list as it stands once every change went through. `test/pairs.ts`: `pairs`, `provePairs(seed, seen)`, `expectWorth(seen)`.
Seams:
- `checkPlan` refuses a `startDay` before today and `planVersionProblems` a changed one, so every new version of a running plan has a `dates` problem. Both follow the spec's text; the comment on `planVersionProblems` tells the caller what to do.
- `checkPlan` takes two keywords that differ only in capitals or spaces for the same, but the path of a keyword is its exact text. Changing `Roof` to `roof` therefore creates one keyword and pauses the other; a platform may refuse the create as a repeat. Left as Q41.108 says (matched by path).
- Problems of `planChanges` now go through `inPlanOrder`, as those of `checkPlan` do. Paths and hashes agree.
- With the smallest `id` counting, a second campaign with a smaller id and nothing under it wins over the complete one, and the creates under it have the keys of the first creates. A journal that skips known keys would leave it empty. No money is at risk.
Found in an earlier step: diff-create.test.ts, change.test.ts, landing.test.ts: `fc.assert` of fast-check 5 gives a promise they do not wait for; a broken property still fails the run, but as an unhandled rejection under no test's name. Not changed: the first is frozen here, the others are not this step's.
Deviations:
- `plan_end_day` is not among the six codes of Q41.108; the difference may apply `endDay`, and no code of the six says so.
- a removed campaign whose platform cannot be known gives a problem in place of the pause Q41.108 asks for (see above).
- `/goal` in `planVersionProblems` is an addition, so that a changed goal is not ignored unsaid.
- three test files and one helper more than "Owns" names (`diff-apply.test.ts`, `diff-apply-2.test.ts`, `diff-apply-3.test.ts`, `pairs.ts`): the property takes about 7 s on one processor, and TADK-common.md asks to split over 3 s.
Skipped: none
