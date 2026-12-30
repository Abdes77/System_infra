# TADSS15b · Writing changes into the journal, and the stop

- Mark: needs TADK. Exactly: `Change`, `ChangeAction`, `changeKey` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md
  ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1141, Q41.1150, Q41.1159. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1141 Q41.1150
  Q41.1159`

## Outcome

Changes enter the journal in one way only, each once, each checked to be this tenant's; and a stop is one transaction that everybody
uses.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/ads/src/change.ts
- packages/server/src/advertising/changes/journal.ts, accounts/rows.ts, core/objects.ts

## Owns

- packages/server/src/advertising/changes/{write,propose,stop}.ts
- packages/server/test/advertising/changes/{write,propose,stop-in}.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `writeChanges(tx, { changes, state, by, now, planId? })`: `ready`, or `waiting` with `parent` when its parent is not applied; the row's `raising` is true but for a pause or a removal: "not judged yet", the claim says it (contract section 13); a row with that key is not written again, and is set back to `ready` only as `setBack`
  allows. It queues `advertising.apply` with `jobEvent` in the same commit (a plain name: the job comes with TADSS16; until then the
  event has no taker).
- `proposeChanges(db, actor, changes)`: at most 200; each key computed again with `changeKey` and compared; accounts and `objectId`s
  are rows of this tenant and of that account; `basis` `safety` is refused here; **`runner` only for `set_status` `paused` of an ad
  of ours** (TADA; reason `claim_gone` and the like), for any other action it is refused: the guard lets `runner` past the modes
  `approve` and `suggest`, so it must never be a way to raise; the platform is the account's. One bad change refuses the list with
  its index, and nothing is written.
- `stopIn(tx, { level: 'tenant' | 'account', accountId?, cause, by, now })`, in the order of Q41.1141: note the stop, `cancelOpen`,
  one safety change per active campaign of ours, queue `advertising.pause` with `jobEvent` (the job is TADSS19c's). A `partial`
  change stays. A `failed` or `refused` safety change of the same key goes back to `ready` by `safety`. `cause` may also be a code
  of a part of the system, `system_<code>` (TADM stops an account whose access is taken away): `endSystemStop(tx, { accountId,
  cause, by, now })` ends exactly a stop with that cause, and never one by staff or the tenant, nor `changed_outside`. One stop per
  account is kept, the stronger: staff, then `changed_outside`, then a system's, then the watchdog's; ending it starts nothing by
  itself. Used by disconnecting (TADSS11b), changes by others (TADSS14b), the tenant's stop and the watchdog.
- Removed members, unknown action kinds or a `planKey` out of form are refused by a zod schema of this file; the kernel's types are
  the source.
- The basis `test` (TADX) is accepted: its `testId` is a uuid, or `<uuid>:<n>` with n from 1 to 9999, nothing else and never longer.
  Its key follows from it, so the same wish twice is one row and the next `n` is another.
- `pauseCampaign(tx, { objectId, cause, reason, now })` beside `stopIn`: one safety change for one campaign of this tenant, the same
  rows and queue, `cause` of the same form; one that is open already is not written twice. Used by TADSS15d, 16, 16b, 17b and by
  Microsoft's binding.
- **`pauseCampaign` cancels nothing, whatever its cause** (TADF2): no other change of the campaign is touched, unlike `stopIn`. A
  start of that campaign that was written before the pause is refused by the claim (TADSS15c), so it cannot undo it.

**From the finished steps (23 December 2026, chain C):**

- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)
- Every statement over many rows gets a case in test/advertising/linear.test.ts. It joins nothing row by row: what it needs is read into an array or a hashed "in". (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- **A key of its own for a second change of one day**: `runnerBasis(tx, { accountId, action, day, cause })` by contract section 12, whole: the row with the highest number, the same `cause`, not
  `cancelled`; n above the highest; the table of kinds. `cause` is kept in `reason.figures.cause`, a text of at most 200 characters. The form of the basis is checked by the zod schema here: a day, or a day with
  `:<n>` from 2 to 99. The caller holds the tenant's lock.
- `proposeChanges` with the basis `runner` (a pause of our ad, TADA): the key given is the one with the plain day; the writer changes it for the next number when an ended row stands under it and the ad may be active,
  and answers the key it wrote. **A pause, `pauseCampaign` and `stopIn` above all, is never held back by a key of the same day**, only by one that is open or under way.
- `removeLeaving(tx, { objectId, removalId, now })`, beside `pauseCampaign`: `set_status` `removed` of **our** campaign, basis `runner`, `cause` the id of the removal (contract section 12), for the path on which an account is left (TADM). `proposeChanges` never takes `removed`, whoever asks. Like a pause it only closes: it is claimed in every stage, under a
  stop and without the key. One a stop cancelled, or that failed, may be asked again: a new number, at most 4 a day.
- **Every pause for money has the basis `safety`, cause `funds`, `limit` or `total`**, and its finer reason in `reason.code` (contract section 12): the kernel's list of causes is closed.

## Done when

- `removeLeaving`: twice for one removal: one row; again after it failed, and after a stop cancelled it: a new one; the fifth of a day: none; a campaign of a person, of another tenant: refused. **Attack case of your own** (group `foreign-ids`): a planner, a policy, a test and the runner ask `proposeChanges` for `removed`: refused, nothing written; and: the same proposal written ten times, also at once and after a stop: one row; **one case for each kind of the table in contract section 12**, each with a repeat (nothing new),
  a second true one (a new key) and one after a cancelled row: a cap paid, refunded and paid again to the same sum: three; the limit taken away by somebody after our cap: the same cap has a new text; the same proposal asked ten times: one; stop, on, stop before sending, on: the second start is written; a pause of an ad started again in
  between; W to X to W to X for an end day; a pause with the plain day after a `:2` takes no number twice;
  `:1`, `:0`, `:100` and a day that is none are refused
- basis `runner`: a pause of our ad passes; of a person's ad, a start, a budget and an end day are refused; `pauseCampaign`: twice,
  of another tenant, beside a start in flight; with a waiting budget change, a proposal and a ready end day beside it: all three
  stay as they are
- the basis `test` with a bare id, `:1` and `:9999`; `:0`, `:01`, `:10000`, two colons and 200 characters are refused
- one key written by twenty callers at once is one row
- another tenant's account, object, plan and a key made for another account are refused (attack cases of group `foreign-ids`)
- 200 and 201 changes; a list whose 150th is bad writes nothing
- `stop-in.test.ts`: 0, 1 and 40 campaigns; repeated; beside twenty writers of new changes; one account only; a partial change
  stays; a system stop ended by its own code, by another code (refused), and under a stop by staff (refused)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/write.test.ts
  packages/server/test/advertising/changes/propose.test.ts packages/server/test/advertising/changes/stop-in.test.ts` passes, and so
  do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS15b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Approving and undoing (TADSS21); the claim.

## Review

By an agent that did not see the work, on Fable at high effort. Bring in a change that spends for another account. Then get the same
change written twice by calling it another cause. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the entrance of the journal and `stopIn` (isolation, a change sent twice, the stop), who may use the basis `runner`. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS15b | second look at the entrance of the journal and `stopIn` (isolation, a change sent twice, the stop), who may use the basis `runner` (independent review done on Opus at high) | `git log --oneline --grep '^TADSS15b'` |
```
