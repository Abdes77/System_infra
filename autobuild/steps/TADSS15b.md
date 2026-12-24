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

- `writeChanges(tx, { changes, state, by, now, planId? })`: `ready`, or `waiting` with `parent` when its parent is not applied; the
  row's `raising` is set by Q41.120's rule as the kernel exports it, else by action kind (budget up, active, later end day, create
  of a running campaign counted as raising); a row with that key is not written again, and is set back to `ready` only as `setBack`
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

## Done when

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
  --step TADSS15b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS15b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Approving and undoing (TADSS21); the claim.

## Review

By an agent that did not see the work, on Opus at high effort. Bring in a change that spends for another account. A reviewer does
not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS15b | second look at the entrance of the journal and `stopIn` (isolation, a change sent twice, the stop), who may use the basis `runner` (independent review done on Opus at high) | `git log --oneline --grep '^TADSS15b'` |
```
