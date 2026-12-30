# TADSS10c · Carrying out one change

- Mark: needs TADK and TADH. Exactly: as TADSS10b; `guard.effect` of the claimed row (TADSS15c). Read what TADSS01
  wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1103. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1103`

## Outcome

A change is carried out step by step through one function that can stop and go on anywhere, waits when the platform needs time, and
never sends a raising request that is not the last.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/core/{send,outcome,steps,order-of-steps,assets,facts,refuse,owned}.ts, binding.ts
- packages/server/test/advertising/sim/
- autobuild/steps/TADS-part-a.md, A: `ApplyStep`, points 1, 4 to 8

## Owns

- packages/server/src/advertising/core/apply.ts
- packages/server/test/advertising/{apply,apply-waits}.test.ts

## Do not change

- `core/send.ts` but for an export.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `applyChange(env, change)` of Q41.1103: it stores each finished step before it builds the next, asks `stillMine` (TADSS15a) with
  the claim's `attempt` before each, calls `checkStep` and `assertOrder` before each, and starts none with less than 17 s left.
- **Which entries a step sees**: `doneFor` (TADSS09a); the run's start is an argument.
- **For a good answer**: `waitWhen`, then `expect`, then `keep`, `carry`, `asset`. `waitWhen` ends the run with `again`, records
  nothing and is never counted. `carry` lives in the memory of this run and is never stored, logged or shown.
- `confirm`: the `readBack` is made after a good answer too, and the step is recorded only when it says yes. `whenFine`: a step that
  `fineWhen` ended has the value null, writes no asset, and raises its alarm.
- **Two rules on ids**: a step with `effect: 'change'` names at most one composed id (`isComposed`, TADSS10a), else it is our
  mistake and nothing is sent; what a read or a create of this change gave is recorded and is a source from then on.
- **A refusal of our own** (`AdsRefusal`): the change ends `failed` with its code, or waits when `onError` says so. When the refused
  change was to **lower** in the kernel's sense (a pause, a budget or end day that does not raise; never a bid), the answer says
  `pauseInstead: true` and TADSS16 pauses the campaign. A change that is `partial` is settled as half done instead, with its alarm.
- `idsOf` of the binding says which id belongs to which `planKey`; the default is one id for one change.
- **With none of the new members a binding behaves as before**: a test compares the requests of the five simulated wires.
- **Before each step with `effect: 'change'` is sent**, its key and `adsNow()` are written to `open_step` in a short transaction of
  its own (`noteOpenStep`, TADSS15a; null: no longer ours, nothing is sent). The transaction that records that step clears it; so
  does an answer that proves nothing was sent (`not_sent`, a refusal while it is built). Reads write none.

**From the finished steps (23 December 2026, chain C):**

- Out of `sending` or `unknown` to `ready`, `waiting` or `failed`, a row that still has an `open_step` needs `open_step: null` in `set` (TADSS15a). Give it only when the answer or the read-back settled the step, or when sending twice does no harm (a pause). To `unknown` give nothing: the step goes along.
- `noteOpenStep` throws while a step is open. The transaction that records a step, or an answer that proves nothing left, sets `open_step` null itself: there is no function for it. `steps` in a move is always the whole list.
- The transaction that records a changing step which is not the last sets `partial` true in the same write, for end days per ad group as for `open_group` (review of TADSS15a). The journal cannot check it, because `steps` also holds reads; without it the row can go to `ready`, be cancelled, and its money stops counting. Test it.

**Replan of 25 December 2026** (it wins over the lines above):

- **"Lowers"** is `guard.effect` of the claimed row, the kernel's word (contract section 13): nothing is worked out here.
- **A verdict is good for 60 minutes** (TADK, point 24; TADT2, point 5). The claim's instant is an argument; before each step with
  `raises` the run looks at `adsNow()`: more than 55 minutes after it, or after any `waitWhen` that ended a run, nothing is sent and the
  change goes back by `again` to the claim, which judges it anew. A video or an approval that takes hours therefore always meets a new
  verdict; the finished steps stay.
- **A cap** (contract section 12, 4): the core works out `facts.cap.counterMinor + moreMinor`. A changing step of a cap without `limitMinor` is `our_mistake`. Before each of its changing steps `capUnitsConfirmed` is asked (TADSS07d): not `true`: nothing is sent, back to `waiting`, `limit_unknown`, whatever the numbers say, a second step too. **Is its limit lower than the one that stands there now**, read in this run from the same object (`capCounter`, or none there and `withoutLimit` `endless`), it leaves, whatever the counter says, a second one of the same change too. Else it is a raise: it leaves only with the live
  counter of the same id and not lower than `facts.cap`, and not above that sum: a lower or another counter is `again` with `figures` due, a higher limit is `our_mistake`. A limit that is the one that stands there sends nothing and ends `applied`, `nothing_to_do`. The limit really set, the one that stood there before and the counter are kept in `noted`.
- **A step in doubt keeps `facts.cap` as it was when it was opened** (contract section 12, 1): asked again it gives the same limit, compared with what stands there; it is never worked out from a newer reading.
- A refusal with `waits` leads to `waiting` with that reason, asked again when the caps are judged; it is no failure and no alarm.

## Done when

- a binding that adds `moreMinor` to a live counter: nothing is sent; a counter that began anew before a raise: nothing is sent and the figures are due; one that began anew between the cap and the read after it: the second, lower step of the same change leaves; another `counterId` with a higher limit: the lower one leaves, a raise does not; **not confirmed**, before the first and between two changing steps, higher and lower: nothing is sent, and it leaves once it is confirmed; read 950.00, 200.00 more, 1,150.00 sent, the answer lost, then a reading of 1,100.00: asked again the step says 1,150.00 (planted fault: the newest reading: 1,300.00); the same with a counter that began anew in between: it arrived: ended; it did not: not repeated, judged anew; a start whose check finds no cap at work waits and leaves later; and: a create waits 61 minutes for its video: the raising step does not leave, the answer is `again`, the finished steps stay; called again with a new claim's instant it leaves; 54 and 56 minutes inside one run (the set clock)
- `apply.test.ts` on all five simulated platforms: every action kind, a crash between any two steps goes on without a repeat, time
  running out
- `apply-waits.test.ts`: `waitWhen` that ends, `confirm` that says no, then yes, `fineWhen` with its alarm, `carry` lost with the
  process, `paced` between a read and the change that uses its id (a create and a cap go on in the next run; a start begins again
  with its first read)
- `open_step` stands before the request leaves (looked up from inside the simulated platform) and is gone after its record, after
  `paced` and after a refusal; two composed ids in one change, a raising extra without `raises`: nothing is sent
- LinkedIn: `open_group`, then `start`, and `paced` after each of the five steps; a tie that fails with `transient` leaves its
  create whole
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/apply.test.ts
  packages/server/test/advertising/apply-waits.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS10c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Claim, record, stops between the steps (TADSS15c, 16, 16b); reading back after a lost answer (TADSS17).

## Review

By an agent that did not see the work, on Fable at high effort. Find an answer after which one request too many is sent. Then let a
raise leave on a verdict of yesterday. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: `applyChange`: the raising request last, ids of a run, refusals of our own (money, isolation). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS10c | second look at `applyChange`: the raising request last, ids of a run, refusals of our own (money, isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS10c'` |
```
