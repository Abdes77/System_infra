# TADSS31 · Review of the whole track

- Mark: needs TADK and TADH. Exactly: everything before it. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ
  from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1107, Q41.1108, Q41.1151, Q41.1189. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1107
  Q41.1108 Q41.1151 Q41.1189`

## Outcome

One agent has read the whole core as an attacker and as an accountant, and every point other tracks handed to this one is done or
named.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/ARCHITECTURE.md, "Advertising: the server core"; docs/design/part-41.md lines 919 to 956
- `git diff origin/main...HEAD -- packages tools` folder by folder
- autobuild/specs/part-41/NOTES.md section 8, whole, also what was added since the plan

## Owns

- any file of the track, to mend a finding with its test

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Look at: lock order over all paths; the claim; nothing sends outside the door; routes; admin checks; where every platform id comes
  from; every catch that swallows; every place that turns "missing" into 0.
- A table `Notes:` with every point of NOTES section 8 that names TADS, and the test that proves it: total by calendar month and
  `month_turn`; the month after of 31 days for a connected campaign without an end day (TADSS13); the two Meta codes; `endDayMoved`
  only through `itemAfter`; `largestMovableDaily` and rare moves; the pause on the last day; `LiveObject.platform`; Meta's first
  cap; TikTok's read-back, repeated stop and account figures; LinkedIn's days times budget and `DATE_TOO_EARLY`; the body limit.
- LinkedIn reuses lead ids: that is TADI's; check only that no table of this track keys a lead by its id alone (`ads_assets` kind
  `lead` is a yes-list, not a receipt).

**Replan of 25 December 2026** (it wins over the lines above):

- Beside NOTES section 8: the 25 points of TADK (autobuild/PLAN_REVIEW.md, the table of the replan), each with its test; contract
  section 11, number by number and rule by rule (CF1 to CF15), in the code, with the switch and the setting as they stand (`TERMS_COUNTRY_FEES`, `OUR_PERCENT_ON`); the six points of TADT2 in the same file.
- `Notes:` also has the lines "Chain E (25 December 2026" of docs/DECISIONS.md.
- Every job of ours has its `account` as in contract section 8 (`jobs-account.test.ts` is strict), the two that settle have their reason in `main`'s list, and `every-stage.test.ts` passes on the merged tree. Read what a closed workspace still sends, and that a database without live advertising sleeps with our schedules registered.

**The money port's kit** (chain session, 25 December 2026): the report has a line `Money port:` that says for each of the six cases of `funds-view-kit.ts` by whom it was proven: our stand-in, or TADY's real ledger; and that managed charging is closed in code (`no_money_port`) until a filler is registered.

## Done when

- `Findings:` with severity, place, repair and test; none open above low
- `Notes:` complete
- `T`, KAD2 and KAD3 with `--gate` pass after the repairs
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising` passes, and so do the other commands of the plan for
  this step: `node autobuild/steps/tads-checks.mjs proof KAD2`, `node autobuild/steps/tads-checks.mjs proof KAD3`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS31` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`, `Findings:`, `Notes:`

## Review

By an agent that did not see the work, on Fable at high effort. Review I of the whole track: read the claim, the record, the stop,
what holds a platform's fee (contract section 11), ten of the 25 points of TADK in the code, and
the routes yourself. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the whole track (money, isolation, permissions). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS31 | second look at the whole track (money, isolation, permissions) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS31'` |
```
