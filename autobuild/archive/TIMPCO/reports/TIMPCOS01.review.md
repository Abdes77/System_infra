# TIMPCOS01: review

The step changes only its report and `docs/DECISIONS.md`. I compared its statements with the code and
the remote branches (`git fetch origin`, 22 December 2026). The conclusions hold. The faults below were
in the report and are corrected in `autobuild/reports/TIMPCOS01.md`. `docs/DECISIONS.md` needed no change.

## Problems found and corrected

1. **Medium. Wrong merge warning.** The report expected a conflict at records.md §6.8 with TINB2 and named
   none with T14E. It is the other way round: T14E adds a line right above §6.8; TINB2 changes the
   attachments line (:168), three lines further down. Tried with `git merge-file` on scratch copies, with
   stand-in lines for our clauses. The conflict with T12D after §6.15 is confirmed.
2. **Medium. Copies of the owner on a device were missing** from `Readers of owner_id:`, though the brief asks
   "the stored row now or a copy". `offline/local.ts` and `expr/evaluate.ts` filter and sort cached rows by the
   `ownerId` they hold, so a device without connection shows the old owner until it refetches.
3. **Low. Comment notifications.** The owner is read through the comment author's store. When the author
   may no longer read the record, nobody is told as owner. Added; it matters for case 74 and for TIMPCP.
4. **Low. Consumers.** `rehearsal.probe` in `tools/rehearse/worker.ts` also takes `record.updated`; added.
   That a workflow starts on a hand-over only in a tenant with `workflows.core` is now said.
5. **Low. Wrong line numbers.** `mayWrite` passes the raw policy at `rights.ts`:26 (the report said :207, the file has
   57 lines); `withCommand` claims at `commands.ts`:71-83 (said :141-153, the file has 111 lines); `authorize` of
   `locked` is at `write.ts`:421-431.
6. **Low. Test helper.** `may-write.test.ts`:61 passes `ownerId` only. The report now says that our tests must
   add `createdBy`, or the guard refuses every row.

## Checked and found right

- The shared functions of `write.ts` and the exports of the other `store/` files; how `linkSets` uses `computedSets`;
  `effectivePolicy` and the forgetting of totals in `createRecordStore`.
- `AUDIT_ACTIONS`, the backfill and its caller; the check on `record_versions.action`; `cleanDetail` hides both owner ids.
- `changedSince`, `entryOf`, `matchRecordEvent` and `oldRow` with `{}`. A workflow on `updated` with neither
  `fields` nor `when` does start, so design case 52 is rightly passed on to TIMPCP.
- The actors the report names: member, support session, portal, workflow as person and as role, the listed system and staff ones.
- Clause number §6.17: only T12D goes past §6.15. The list of unmerged branches, T12G included; none changes `write.ts`.
- No product code, test, contract or configuration changed. No secret, no copied file, no stub.

## Commands

- `node tools/verify.mjs --only check`: ok, run after the corrections.
- Full `pnpm verify`: not run. The brief says it is not needed, and no code changed.
- `git status --short`: this step's report, and `autobuild/state.json`, which was already modified when the
  review began (the orchestrator's; not touched). This file comes on top.

Not checked one by one: every line number of the report. I looked up most of them, and all that name a function the
later steps share.

Frozen contract files changed: none.
