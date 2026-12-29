# TADSS17 · Doubt

- Mark: needs TADK and TADH. Exactly: the door's fates through TADSS08a and b; `getObject`, `findByMarker` of the simulated wires.
  Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this
  brief.
- Requirements: Q41.1154. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1154`

## Outcome

A lost answer is cleared up by reading back, never by hoping, and what is found is recorded as what it is.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A: `readBack`, `markerSettleMinutes`, points 2 and 4; C (Q41.1589, the second table)
- docs/design/part-41.md lines 236 to 255
- packages/server/src/advertising/changes/{apply-job,record}.ts, core/{apply,steps}.ts, sync/pages.ts

## Owns

- packages/server/src/advertising/changes/read-back.ts
- packages/server/test/advertising/changes/read-back.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `marker`, `value`, `repeat` as Q41.1154. The kept one of several is the oldest; the others get safety changes `removed`.
- **TikTok**: `set_budget` on an ad group is read back also after an ok answer, before it is recorded; a stop that is `unknown` is
  sent again, not read first. A budget the answer leaves unknown stays unknown: `unknown`, tried again, alarm after 24 hours.
- "Equal within one unit downwards": the unit is the binding's `billedUnitMinor(currency)` (TADSS07b; Meta's whole units, Google's JOD, TND and RSD), never a list of platforms here; a value read back **higher** than
  sent is `changed_outside`.
- **Differs from Q41.1154 in a connected account** (TADSS02a, its review; a DECISIONS line): a person can copy our campaign, marker
  and all, while our create is in doubt, and the younger one is then theirs. With several found there, the oldest is taken as ours,
  **nothing is removed or paused**, the others are never `ours`, and `created_twice` is raised so that staff look. In a managed
  account it stays as Q41.1154 says: nobody but us creates there.
- **`readBack`** (Q41.1519, 4): the read that shows whether a `value` step took effect, by default `getObject` of the object **the
  unfinished step names**, not the change's: at LinkedIn the campaign for `start`, not the group. It says no: asked once more after
  60 seconds before the step is sent again (`unapplied` + 1). What its `keep` gives is stored in both cases. It says yes: the step
  is recorded under its own key and `nextStep` is asked again; only null makes the change `applied`. `open_group` in doubt goes to
  `ready` with `partial`, never to `applied`.
- `markerSettleMinutes`: the minutes between the two complete lists that prove nothing was made (default 1).
- Only `unapplied` is counted to 5; `again`, waits and reads that went well are not (TADSS15a).
- A create found here passes `plan_moved_on` of TADSS16b.
- **The step in doubt is rebuilt, never guessed** (TADF2): `nextStep` is asked with `ctx.now` = `open_step.at`, the entries that
  stood in `done` at that moment and, for `doneFor`, the row's `sent_at` as the start of that run. It must have the same key as
  `open_step`. `nextStep` is that of the **bare** binding (`bareOf`), and `build` of the step in doubt is never called
  (contract section 15). Another key, null or a throw: alarm `our_mistake`, once, the row stays `unknown`, so its money is counted; **no other
  step is ever sent in its place**. A pause is excepted as always: it is sent again.
- Without an `open_step` no changing request had left: the change goes back to `ready` and nothing is counted as unapplied.
- **Without the feature the read-back still works** once the door has its list of reads (TADHS16e; not in `main` on 29 December 2026: contract section 8, last look before you build): the door lets the reads of one object, its list
  and its figures out for an account we hold. So a change in doubt, a pause above all, comes to its end by itself. Should the door
  refuse all the same (`feature_off`), nothing is concluded from it: the change stays `unknown`, its money counted, asked again
  every 30 minutes.

**From the finished steps (23 December 2026, chain C):**

- Out of `sending` or `unknown` to `ready`, `waiting` or `failed`, a row that still has an `open_step` needs `open_step: null` in `set` (TADSS15a). Give it only when the answer or the read-back settled the step, or when sending twice does no harm (a pause). To `unknown` give nothing: the step goes along.
- Before `noteUnapplied` on a partial row ask `endsUnapplied(row)`: when true, call `settlePartial` first and give its `partial: false`; without it the fifth throws.
- Move a row from `sending` to `unknown` before `noteUnapplied`; out of `sending` it throws (review of TADSS15a).
- A row with a finished changing step has `partial` true (see TADSS10c); a read-back that finds it false on such a row must not let it be cancelled.
- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- A second attempt that is refused is read back after 60 seconds at the earliest: the first may still have worked (TADK, point 21). The
  second start and the second cap of one day have keys of their own (TADSS15b); their read-back looks at the object, so each is told
  from the other by its `open_step` and `sent_at`.
- **The read-back of a cap compares with the limit that left** (`noted`, contract section 12, 1), never with one worked out from a newer reading, and it is read back and ended also when the platform is not confirmed any more. Found not done: repeated with that same limit where number 4 allows it, else ended and `end_days` made due.

## Done when

- **a pause whose answer was lost** (contract section 15): sent again at once and then every minute, with no read before it; the platform had taken the first: the read after it shows paused, applied, one pause in the journal; never read: never done, counted, `pause_failed` after the third try; no longer wanted (a person started it with consent, the stop ended): no repeat leaves. A start, a create, a budget, an end day and a cap with a lost answer: nothing leaves before the read. Planted faults, one each way: the look put before the pause; the look left out before a start
- **a rule of places cannot hide a start**: a start whose answer is lost, then the places can no longer be vouched for (the wrapper refuses, its `build` throws): the read-back finds it active and records it; found not started: the change goes back to the claim and the refusal ends
  it there; no `build` of a step in doubt is called and no changing request leaves under a read-back, at all five platforms (counted by the observer of `core/send.ts`); LinkedIn's pause read with `readState`; and: two caps of one day, the first answer lost, the second sent: each row ends with what the platform holds
- `start` lost at LinkedIn with the group active: not `applied` before the campaign itself is; a step whose key or input depends on
  the clock, killed after the send and read back an hour later, across midnight too: the same step is rebuilt; a `nextStep` that
  gives another key: the alarm, `unknown`, nothing sent
- a `value` step that reads back no, then yes after 60 seconds; five times no: `failed`, `gave_up`
- one attack case of your own (contract section 4) in group `lying-platform`: a person copies our campaign, marker included, before
  the read-back: managed and connected
- each `after` with found, not found once, not found twice at 59 and 61 seconds, two found, a half list
- `unapplied` 5, then `failed` and `gave_up`, never for a pause; read-back that fails for 24 hours alarms
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/read-back.test.ts` passes, and so do the
  other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS17` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS17` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Kill points, objects made differently (TADSS17b). 1,000 random runs (TADSS29b).

## Review

By an agent that did not see the work, on Fable at high effort. Make the server create a campaign twice. A reviewer does not run the
full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: reading back (a change sent twice or lost), and what is removed when a marker is found twice. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS17 | second look at reading back (a change sent twice or lost), and what is removed when a marker is found twice (independent review done on Opus at high) | `git log --oneline --grep '^TADSS17'` |
```
