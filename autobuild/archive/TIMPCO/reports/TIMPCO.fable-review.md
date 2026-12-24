yes, this may merge

Independent review of track TIMPCO (`setRecordOwner`), commit fcd62763 on base 869ea4c4. Judged from the code only. Nothing must change. Four SHOULD findings follow; none blocks the merge, because nothing calls the function yet. Line numbers are those of fcd62763.

Note on the branch: `origin/claude/final-build-timpco` has moved to d933e8a2, a merge of main b97228fc. `owner.ts`, `write.ts` and every owner test are byte-identical there to fcd62763 (`git diff --stat fcd62763 d933e8a2` on those paths is empty), so this review holds for that head too.

## Findings

**S1. SHOULD. The list of callers is not frozen.**
- Where: `packages/records/test/owner/callers.test.ts:13` (`CALLERS`), `tools/checks/frozen.mjs:3-4`, `docs/contracts/records.md:207` (§6.17).
- What: §6.17 says a new caller needs its line in `CALLERS`, a change of the clause and an independent review. Only the clause is frozen. The frozen set is `docs/contracts/*.md` and `packages/<name>/test/contract/`; the owner tests live in `packages/records/test/owner/`, `packages/server/test/isolation/` and `packages/permissions/test/matrix/`. No test under `test/contract` was added.
- Case: a later step adds `'packages/server/src/x.ts'` to `CALLERS` and imports the function. `callers.test.ts` passes, `frozen.mjs --reviewed` passes, no record line is asked for.
- Repair: keep the list in a frozen file, as `packages/permissions/test/contract/system-importers.allow.json` does: for example `packages/records/test/contract/owner-callers.allow.json`, read by `callers.test.ts`.

**S2. SHOULD. A workflow on `updated` starts on a hand-over, and the design still says the opposite.**
- Where: `packages/records/src/store/owner.ts:161-166` (event `record.updated`); `packages/server/src/jobs/workflows-trigger.ts:25-29,157`; `packages/server/src/workflows/triggers.ts:263-277`; `docs/design/part-40-settings.md:611` (case 52: "An owner change starts no workflow and no message").
- What: the trigger job takes every `record.updated`. A workflow with neither `fields` nor `when` matches. One with `when` only is evaluated and can match. One with `fields` does not match unless a computed value changed (the history entry of a hand-over has empty `changes`). It runs as the giver (`runAs: trigger`) or as the role.
- Stated: yes, in `docs/DECISIONS.md` (TIMPCOS01 and TIMPCOS04 lines) and at the end of the HOWTO section "Give a record another owner". Not in §6.17 itself, and the design line is unchanged.
- Case: the import's people step hands over 5,000 deals. A tenant workflow "on update of a deal, e-mail the customer" runs 5,000 times.
- Repair: one sentence in §6.17 that the event is `record.updated` and starts such workflows, when TIMPCP changes the clause anyway. TIMPCP must settle case 52 before its first call; that is already written down.

**S3. SHOULD. The new owner is any lower-case UUID; the first caller's review must prove the member check.**
- Where: `owner.ts:95-97`; §6.17 ("the store knows no members, so the caller has checked that it is one"); pinned by `packages/records/test/owner/write.test.ts:425`.
- What: the function gives a record to a user of another tenant, to one that does not exist, to a deactivated one. That user gets no access (access needs membership; `commentRecipients` and the like build the person's own store first). The harm is on this tenant's side. Stated in the clause and the HOWTO.
- Case 1: a role may run a rule "where `ownerId` is not me" (a delete rule, or on newer main a named action such as approve). The giver hands their own record to a random UUID and now passes that rule on their own work, alone. §6.17 says such rules should ask for `createdBy`, and `record-owner-review.test.ts:128` pins the behaviour. The CRM template has only `eq ownerId user.id` rules, so it is not affected.
- Case 2: after one hand-over nobody can change the owner again: not the new owner (did not make it), not the giver (no longer owns it), not an administrator. A record given to a wrong or departed person stays there. Stated (HOWTO: "not for ... a person who left").
- Repair: none in this track. Membership is in the sign-in store, so the check cannot run in the write's transaction. The review of TIMPCP must show the check directly before each call (design case 44) and what happens when the person leaves between check and write.

**S4. SHOULD. The record's own history shows nothing of a hand-over.**
- Where: `packages/records/src/store/history.ts:262-264` (`entryOf` drops an `update` entry with no changes); `owner.ts:145-148`.
- What: the history row is written (needed for merges), but `store.history()` leaves it out unless a computed value changed. Who gave the record to whom is only in the audit row `record.owner`.
- Case: the new owner opens the history of an imported deal and sees no trace of when it became theirs.
- Repair: when a user-facing caller is built, show the owner pair from the audit row, or let the history entry of a hand-over carry it. No change needed now.

## Answers to the questions

**A. Take, give across tenants, race.**
- Take: no. `owner.ts:89-91` refuses unless `created_by` and `owner_id` of the locked row both equal a string `actor.userId`. No policy opens it (`systemPolicy()` too; `rights.test.ts:497`). An actor without a user is refused.
- Another tenant's record: not found. The row is read through the tenant transaction of `deps.db` (`write.ts:173-193`); test `packages/server/test/isolation/record-owner.test.ts:298` with a control in tenant B.
- New owner not a member: accepted, see S3.
- Race: the check and the write are not one statement. They are one transaction under a row lock. `lockRow` selects `for update of r` (`write.ts:188-189`); `commitChange` runs authorize, validate, apply, audit and outbox in one transaction (`packages/db/src/write-path.ts:273-286`); the guard reads the locked row; the `UPDATE` also asks `version = expected` (`write.ts:448-451`). Only `owner.ts` writes `owner_id` after create, and nothing writes `created_by`, so the lock is enough. Proven by `write.test.ts:781` (two hand-overs: the second is forbidden) and `review.test.ts:101` (owner changed while the hand-over waits, version unchanged: forbidden).

**B. "Made by the caller and still owned".**
- Read from `r.created_by` and `r.owner_id` (`get.ts:135,137`) of the locked row.
- Set only by `create`, both from `actor.userId` (`write.ts:314-338`). My own search of `packages`, `apps`, `templates`, `tools` found no other product write of either column. `update` takes field ids only; `ownerId` in `values` is `unknown_field`, beside `values` the API drops it (`record-owner.test.ts:384`). No restore path exists (`record.restored` is named in the feed map only). `records-split.ts` and `tools/rehearse/tenant-restore.ts` copy rows unchanged. `@erp/records/testing` (`insertRawRecord`) can set both; no shipped file imports it.
- Imported records: the CSV import builds the importer's own store (`packages/server/src/jobs/records-import.ts:296`), so `created_by` is the importer. That is what the design wants.

**C. Rights.**
- `update` is the real engine on both rows: `compileRule` with `via` branches through `writeAccessOrNull` (`access.ts:55-72`), tested by SQL on the stored row (`write.ts:426-427`) and on the written row (`owner.ts:149-152`), inside the transaction. Field rules, hidden fields and tag rules do not gate the owner (a system field); they only shape the answer. No named action is asked.
- Old owner under "only the owner reads": loses the record at once. The first answer still carries the row; a repeat is `NotFoundError`. Intended and stated (§6.17 third bullet; permissions.md §4.5).
- Rule "owner = me" on update: the after-row fails, `ForbiddenError`, nothing kept (`record-owner.test.ts:352`). Sound: a hand-over can never move a record into or out of the caller's `update` set, except that the caller may lose `read`, as with `update`. A rule with another branch that holds on the new row lets it through (stated in permissions.md §4.3; test `record-owner-review.test.ts:170`).
- What others gain: the new owner, their leads (`user.colleagues`) and `via` rules follow the new owner, also onto third persons' records that point at this one. Stated in §6.17. Everything opened that way was readable by the giver before.

**D. Isolation, audit, events.**
- Only `deps.db` and `commitChange` (`commands.ts:64,105`). No raw connection, no platform join.
- Audit row: action `record.owner`, object the record, detail `{ typeId, version, changes, owner: [old, new] }`, `actor_user_id`, `actor_staff_id`, request id (`owner.ts:155-160`, `write-path.ts:71-89`; exact rows in `write.test.ts:614-660`). One outbox event `record.updated`, one feed row.
- Workflows: see S2. Other listeners of `record.*`: only `formula-recompute`.

**E. Caches.**
- Totals: forgotten for the tenant in this process after the write (`owner.ts:175`), as the store does. Other processes: at most 60 s, about 5 s once the feed head moved (`totals-memory.ts:55-64`). The key holds the compiled read condition with its parameters, so the user id (`totals.ts:440-489`). No worse than `update`. Tests `write.test.ts:698`, `record-owner.test.ts:668`.
- Rows: lists read the table with the read condition. No other table holds a copy of the owner (the scan in `callers.test.ts:254` pins every file that names `owner_id`). Search and index rows are rewritten by `afterSave`.
- A stored `job` value on a linked record that reads the owner follows only after the recompute job (`write.test.ts:525`), as after any update.

**F. Clause and tests.**
- Code against §6.17, §6.8, §6.12 and permissions.md §4.3: I compared each sentence; the code does that and no more. Hashes in `tools/contract-frozen.json` match the files; both CONTRACT lines are in `docs/DECISIONS.md`.
- Tests attack: second user, second tenant, controls that succeed, an independent model for 1,200 generated roles (`rights.test.ts:86-150`), a separate oracle for 648 matrix cases, steered races. I found none that passes without proving its point.
- The pin: a text scan for the name `setRecordOwner` and for any quoted path to `store/owner` over `packages`, `apps`, `templates`, `tools` (`callers.test.ts:87-88`). Re-exports, renamed imports and dynamic imports are caught. A name built at run time escapes the name scan; `callers-review.test.ts:68-76` closes that by refusing any shipped file that holds the whole of `@erp/records` as a value. Left open: S1.

**G. Outside the function.** Product code changed: `owner.ts` (new), one export line in `index.ts`, the word `export` on six names in `write.ts`. Nothing else touches permissions, sign-in or isolation.

## Newer main (b97228fce, T12D)

None of the findings depends on it. I read `git diff 869ea4c4 origin/main -- packages/records/src/store`. `write.ts`, `access.ts`, `condition.ts` and `commands.ts` are unchanged. `afterSave` now passes the staff id to `claimFiles`; a hand-over changes no attachment. Tag rules become `fields` entries before the policy is built and cannot touch the owner. Named actions are read-only checks through `allows`; the function asks none, and S3 case 1 becomes a little more likely because a named action may carry a "not the owner" rule. `typesWrittenByOthers` (used by the role delegation check) reads history actors; a hand-over writes its row as the giver, and the record's data is still the giver's, so that check stays right. The new audit reader (`audit-detail.ts`) treats `record.owner` as a record row by its object kind and keeps the `owner` pair only for readers of the record.

## Checked and found right

- Guard on the locked row; row lock plus version guard; one transaction.
- Refusal order as §6.17; unreadable, deleted and foreign records answer alike.
- After-row check on the written row; rollback leaves no history, audit, event or command (`write.test.ts:895`).
- Repeat with `commandId`: nothing written, answered through the caller's own `get`.
- `effectivePolicy` applied; conflict and answer without hidden fields.
- Computed `save` values and type rules evaluated with the new owner; a computed field is never long text or unique.
- Layout-copy triggers fire on any column update of `tenant.records`.
- Support session: member's user id, staff id in audit and history.
- Frozen hashes and record lines.

## Could not check

- I ran no test: the database and the bundle run were not to be touched. All test judgements are from reading.
- How the device (offline) copy drops a row the giver can no longer read.
- Whether tenant admins can read `record.owner` audit rows on a screen at fcd62763.
- The import people step (TIMPCP) does not exist yet; S2 and S3 are for its review.


---

Kept by the chain session of chain D (23 December 2026). The review ran on the stronger model, by an agent the chain session started, which had not seen the work. S1 was done in the track (commit dfbd020f7: the list of callers is the frozen file `packages/records/test/contract/owner-callers.allow.json`). S2 to S4 are recorded in `docs/DECISIONS.md` for TIMPCP, the first caller.
