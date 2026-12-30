# TADSS16b · Before and after a start

- Mark: needs TADK and TADH. Exactly: the door; the simulated platforms. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names
  that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1155. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1155`

## Outcome

No raising request leaves after a stop, a campaign that failed its check or was dropped by a newer plan does not run, and a change
that waits for a person says for whom and does not wait in silence.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/changes/{apply-job,record,claim,effect,stop}.ts, core/{apply,outcome}.ts
- autobuild/steps/TADS-part-a.md, A: `ErrorVerdict`, points 3 to 5; C (Q41.1588); E (Q41.1576, 3)

## Owns

- packages/server/src/advertising/changes/{between-steps,verdict}.ts, a call each in changes/{apply-job,record}.ts
- packages/server/test/advertising/changes/{between-steps,verdict,moved-on}.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **Before every step that raises, and before every `setStatus` active** (LinkedIn's `open_group` and `resume` too), the stops are
  read again: tenant, account, platform, everything. A stop: nothing more is sent, the change goes back to `ready` with `partial`
  kept, and the next claim refuses and settles it.
- **A plan that moved on** (TADA): when a create of a plan is recorded as applied, by its answer or by a read-back, and its plan key
  is not in `ads_plans.running_version`, the record writes a pause of the new object in the same transaction, basis `runner`, reason
  `plan_moved_on`. One function, for TADSS16's record and for TADSS17.
- **`pauseAfterFailedCheck`** of the binding: a check before a start that ends `not_confirmed` calls `pauseCampaign` in the same
  transaction, whatever the mirror says, and makes a structure read due. Without the member the campaign is left as it is (LinkedIn,
  Q41.1588, 2). No binding edits `record.ts`.
- `verdict.ts` carries out `ErrorVerdict`: `plan_limit`: `failed` with its code, no alarm `our_mistake`. `person`: `need`,
  `need_who`, `need_since`; `then: 'wait'`: `waiting`, reason `account`, `next_at` in 24 hours or when the need ends; `holds:
  'account'`: `holds_account`. `not_the_account`: `failed`, never toward `lost_access`. When the change is sent without that error,
  need and hold are gone. `changeNeeds(db)` answers them for `status` (TADSS25c), staff's apart.
- **No wait in silence**: a verdict that waited on 3 different days, and a start whose reads did not fit into one run for 6 hours
  since `first_sent_at`: alarm `change_stuck`, once.
- A check before a start (also of going on) that refuses with `waits` (it reads limit and counter anew: no cap of ours at work yet, or more could leave than was judged, because somebody took the limit away or raised it: TADSS07b, contract section 12, 3) is no failed check: the start waits (`funds`) and is judged again when the caps are; the campaign is not paused for it and no alarm rises.

## Done when

- a stop of each level between any two steps of a start and of an end day for three ad groups: nothing raising leaves after it;
  after `open_group` the group is paused
- a create in flight, version 2 without that ad launched, the answer comes at once and by read-back: the ad ends paused; a create
  that was only `ready`: nothing is sent
- a failed check with and without the member; at LinkedIn the group stays
- each verdict: state, need, hold, alarm on the third day, end of the need; a start that never fits: the alarm after 6 hours
- the attack cases of TADSS16 that need this are run here (contract section 4: their `step` moves)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/between-steps.test.ts
  packages/server/test/advertising/changes/verdict.test.ts packages/server/test/advertising/changes/moved-on.test.ts` passes, and so
  do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS16b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Cancelling the open changes of an older version (TADSS18b); reading back (TADSS17).

## Review

By an agent that did not see the work, on Fable at high effort. Put a stop between any two requests and look for one that raises
after it. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the stops between two steps, the pause of what a newer plan dropped and after a failed check, and what holds an account (money path). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS16b | second look at the stops between two steps, the pause of what a newer plan dropped and after a failed check, and what holds an account (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS16b'` |
```
