# TADSS23b · Going on after a safety pause

- Mark: needs TADK and TADH. Exactly: `guardChanges` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that
  differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1177. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1177`

## Outcome

A safety pause ends by itself when its cause has ended, one campaign after another, and never flaps.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/watch/{job,act}.ts, changes/{claim,stop,resume}.ts
- docs/design/part-41.md lines 265 to 294

## Owns

- packages/server/src/advertising/watch/resume.ts, one call in watch/job.ts
- packages/server/test/advertising/watch/resume.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `watch/resume.ts`: Q41.1177 as a table cause → who may end it. Each start is a change with basis `runner`, judged by the claim;
  refused with `total_cap` in two months it waits as `month_turn`. At most one start by itself per account in 6 hours;
  `changed_outside` and a stop by staff never by itself; `stopped`: TADSS19c. A campaign without an end day ahead gets one first.
- Causes that never end by themselves, only by a person going on: a failed check before a start (`not_confirmed`), an object made
  differently (`answer_differs`), a start of LinkedIn that ended half done. Each is a line of the table; a cause that is not in the
  table never ends by itself.
- Only what `paused_by` `safety` paused is started, never `policy` (the loser of a test, an ad whose claim is gone), `staff`, `plan`
  or `platform`.
- The table is data, one cause a line, and takes more: TADF2 adds the cause that an account's share is used up.

**Replan of 25 December 2026** (it wins over the lines above):

- Each start has a basis from `runnerBasis` with the id of the safety pause it ends as `cause` (contract section 12); a start that was cancelled does not hold the next one back.
- The table also reads `reason.code`: `last_day` and `no_end_day` never end by themselves; `cap_full` ends when contract section 12, 3 allows a start (the caps fit, confirmed, no sign), in the very run that sees it; the 6 hours do not hold for it, the 4 starts of a day do.
- **The 6 hours do not hold for a pause with the cause `funds` when money was received after it** (differs from Q41.1177, a DECISIONS line): that is a person's act and cannot flap; the 4 starts of a day stay.
- The funds came back: a cap is made due (`end_days`) before the start is proposed, so that the campaign does not start against a
  used-up cap.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- A pause with `reason.code` `collection_ended` (contract section 17, 5) ends only when `budgetInForce` has a budget again, by a person who paid. Money that is still in the funds is on its way back and starts nothing; the exception of the 6 hours for money received holds only together with a budget in force.

## Done when

- collection ended with 400.00 left: no start in 40 days; money received without a budget in force: no start; a new budget paid: it runs
- two pauses and two goings-on of one campaign on one day: two starts; the same going-on asked ten times: one
- each cause ends as the table says over 40 days on the set clock; a limit that fits two of three campaigns: two start; at most 4
  starts of one account in a day
- an unknown cause, each of the three above, `last_day` and `no_end_day`: no start in 40 days; `cap_full`: a start as soon as the caps fit, without a cap being written; paused by a refund at 10:00, paid at 10:30: it runs before 11:00, and a fifth start of that day does not come
- an ad paused for `claim_gone` stays paused when its campaign goes on
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/watch/resume.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS23b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Going on by a person (TADSS19c).

## Review

By an agent that did not see the work, on Fable at high effort. Make it flap; make it start something a person or a rule paused. A
reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: starting again after a safety pause (money path). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS23b | second look at starting again after a safety pause (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS23b'` |
```
