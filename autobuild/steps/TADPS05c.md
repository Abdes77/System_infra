# TADPS05c · [after TADS] The pace in the claim [REVIEW ON FABLE, see PLAN_NOTES]
Mark: after TADS. It needs of TADS the claim, the journal's wait reasons and transitions, and the KAD2 tool with its histories.

**For the reviewer: look first at Q41.1304 and Q41.1306.** The pace of 20 % in 48 hours holds for each campaign and for the sum of
the daily budgets of the account. The last corrections of the spec there (end days that are past; an account held still by a start
that can never fit) were checked by its writer only.

Requirements: Q41.1301, Q41.1304, Q41.1305, Q41.1329. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1301 Q41.1304
Q41.1305 Q41.1329`

## Outcome

No start and no raise, whoever asks for it, leaves the house faster than the pace allows. A change that must wait waits until a
named instant; one that can never fit is refused with the largest budget that would.

## Read

- autobuild/reports/TADPS05a.review.md, "For later steps", and the TADPS05a lines of docs/DECISIONS.md
- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1301, Q41.1304, Q41.1305, Q41.1306, Q41.1329
- autobuild/steps/TADP-types.md section 2
- packages/server/src/advertising/policies/{pace-rows,pace-state,pace-verdict,parts,rules}.ts
- packages/server/src/advertising/changes/{claim,journal,fresh,effect}.ts, packages/server/src/advertising/plans/, and their tests
- tools/kpi/ads-server.mjs, tools/kpi/ads-server-run.ts and the test of Q41.1198

## Owns

- packages/server/src/advertising/policies/pace-check.ts, packages/server/test/advertising/policies/pace-check.test.ts
- packages/server/src/advertising/changes/claim.ts (one call), packages/server/src/advertising/changes/journal.ts (the reason
  `pace`)
- tools/kpi/ads-server-run.ts and the test of Q41.1198: the budgets of the histories
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/ads/**; the gates and invariants of tools/kpi/ads-server.mjs; more than one call in claim.ts
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `PaceQuestion.action` for an end day has `wasPast` and no `toDay`; `judgePace` throws `pace: wrong rule` for basis `policy` with
  `rule: null` (TADPS13a.md, "Plan changes needed"): the claim never asks so, and a policy change without its rule is refused, not thrown.
- `paceVerdict(tx, change): Promise<PaceAnswer>` builds a `PaceQuestion` from rows of the claim's transaction and asks
  `judgePace`, both through `policyParts()`. Called after `guardChanges` said `allowed` and before the exposure is written; not
  called when the guard did not allow. A test records the order.
- `waiting`: reason `pace`, `next_at` as answered. `refused`: `guard.pace` with the code, the largest budget in the figures.
  `cancelled`: the reason. No alarm and no failure count for any of them, so the breaker does not open.
- Basis `policy`: the numbers of the rule set and of the tenant's rule are read from `reason.figures` (`ruleSet`, `tenantRule`),
  which TADPS10a writes, and compared with `rulesIn(tx, …)`; `rulesInUse` is read where the claim reads the stops again after its
  locks. The account day comes from the basis.
- **A start that waited can outlive its reason.** `overtaken` is also true for a start whose plan does not run any more, whose
  campaign the running plan version does not name, or whose campaign was paused by a later change (section 2 of TADP-types.md). It
  is `cancelled` then, however long it waited.
- An end day that lets a campaign run again is judged as a start, and while it is in flight it counts as one, with the later end
  day.
- A joined change (Google's budget and end day of one campaign) is judged with what it is joined to.
- **KAD2 and the test of Q41.1198**: the histories start campaigns near `largestDaily` and raise by more than 20 %. Their
  generator is in `packages/ads` and is not edited: `ads-server-run.ts` lowers the budgets it gives, and lets half of the
  histories begin with `first_active_at` 8 days back and a recorded sum. No gate (raises allowed in 80 %, refused in 50 %), no
  invariant and no planted fault changes. **The 50 % count refusals of the guard only**: a row the pace refused (`guard.pace`) or
  let wait is counted apart and printed, else the pace would hide a guard that refuses nothing. When a gate cannot be met so:
  `STATUS: BLOCKED` with the reading.

## Done when

- while `known` is false (a running campaign of ours without a known budget, which stands as 0 in the pace) no start, no raise and no
  end day that lets a campaign run again is sent, whether the guard (`unknown_budget`) or the claim refuses it; a test for each of
  the three; what happens when it stays unknown (wait, then cancelled as stale) gets a DECISIONS line
- a raise of a campaign that is not ours never reaches `judgePace` (it would throw `pace: wrong id`); a test
- 20 workers on real connections with 20 raises of one campaign: exactly one is sent; two starts of 850 with a half of 857: one;
  two of 850 with past end days, both moved: one
- every row of the table of Q41.1304 once through the real claim, with basis, journal row and `next_at`
- a swap repeated ten times under new keys: the running sum never passes 1.2 times what it was 48 hours before
- the feature key off for one tenant, and the switch off for all: a waiting raise of a rule ends `rules_off` at its next claim, a
  proposed cut goes through
- a start that waits while its plan ends, while a new version drops the campaign, and while staff pause it: `overtaken` each time
- KAD2 passes with its gates unchanged and finds all its planted faults; its shares, guard and pace apart, stand in the report
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/pace-check.test.ts
  packages/server/test/advertising/changes packages/server/test/advertising` passes, and so do `node
  autobuild/steps/tadp-checks.mjs proof KAD2`, `node autobuild/steps/tadp-checks.mjs proof KAD2-planted`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS05c` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS05c` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- The launch and the preview (TADPS05d).

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required because this code limits money. Read
the claim from its first lock to its commit. Look at: Q41.1304 and Q41.1305: the claim that holds everybody to the pace, and the
changed histories of KAD2. Both report files and the line `Reviewed on:`: contract section 2. A reviewer does not run the full
`pnpm verify` (contract section 1).
