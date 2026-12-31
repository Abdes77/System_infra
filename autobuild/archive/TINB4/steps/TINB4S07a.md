# TINB4S07a · Lead writes: `writeAssessment`, member edits, ids first, the sweeper slice (KINB11)

**If you review this step: do not open `autobuild/reports/TINB4S07a.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Outcome

A lead's mapped fields hold the latest assessment, written once per assessment, and a value a
member set or cleared is never overwritten (`autobuild/SPEC.md` QINB.68, KINB11; design D3, D15):

- `packages/server/src/inbox/leads/write.ts` (from the source's `packages/leads/src/store/lead-store.ts`;
  header names the source): `writeAssessment(db, records, binding, leadId, assessment, {
  contactFacts })`, through the inbox's system store (`inboxRecords`, the bound lead type only):
  1. The lead is read through the store. A lead whose status is a `closed` value of the binding
     (won, lost) or its `merged` value is not changed at all.
  2. Member values: a field is written only when it equals what the inbox last wrote
     (`written_values`), or is empty and no entry of `store.history` after `written_version` by a
     non-system actor touched it; a value a member (or staff) set, and a field a member cleared
     since `written_version`, are kept. The status likewise (the assessment sets `qualified` or
     `not_a_fit`, or leaves it). `assessed_at` is always set.
  3. Ids first: one change sets `writing_seq = assessed_seq + 1`, `command_id` (`newId()`),
     `pending_values` (field id → value) and `pending_base_version` (the version read in 1) on
     `tenant.inbox_lead_assessments`. When a `writing_seq` is already there, its command id, values
     and base version are reused (a retry writes once). The spec's "commandId made from the lead
     and `assessed_seq`" is met by one stored command id per (lead, seq): CLAUDE.md forbids
     hand-built ids (one `- TINB4S07a:` line in `docs/DECISIONS.md`).
     A contact value (`name`, `email`, `phone`) that only a website visitor gave is never among the
     values of a lead that is not theirs alone: `writeAssessment` takes `contactFacts: boolean` (from
     TINB4S07b, which knows the conversation) and leaves the three out when it is false.
  4. `store.update(type, leadId, { expectedVersion: pending_base_version, values: pending_values,
     commandId })`. On `ConflictError`: if the command already landed (the store answers a repeated
     `commandId` as records.md §6.14 says; `commandIdOf` of `@erp/records` tells which save wrote a
     version) only step 5 runs; else the pending write is
     dropped (row cleared in one change) and steps 1-4 run again on a fresh read of the lead and its
     history, at most 3 times; then the row keeps `error_code = 'conflict'` and the same change
     queues `job.inbox.leads.assess { leadId }` with `runAt` 60 s later. (The store's merge rule, records.md §6.9, already lets the write pass over a
     newer version that changed other fields, such as the ingest's `last_message_*`; a conflict
     means a field this write sets was changed.)
  5. One change: `assessed_seq = writing_seq`; `writing_seq`, `command_id`, `pending_values`,
     `pending_base_version` null; `written_values` updated; `written_version` the version the
     write returned; `assessment_hash`.
- The sweeper (`packages/server/src/inbox/sweep.ts`): an assessment row with a `writing_seq` not
  updated for 5 minutes gets a `job.inbox.leads.assess { leadId }` event (by name; TINB4S07b
  registers the job, whose run finishes the write with the stored command id). Bounded like its
  other slices, ids only in the audit.
- Ported cases: those of the source's `packages/leads/src/store/store.db.test.ts` that apply to
  these writes go into `write.test.ts`; each group left out (the source's own lead table, its
  events, routing, reports) gets one `- TINB4S07a:` line in `docs/DECISIONS.md`.

**From the build of TINB4S04:** what an assessment wrote on a merged lead does not fill the kept lead (it would look like a member's value there); the kept lead is assessed anew.

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.68, KINB11; `docs/design/part-36.md` D3, D15, 13 L7
- `packages/server/src/inbox/leads/{binding,contract,merge}.ts`, `leads/assess/{assess,merge}.ts`
- `packages/server/src/inbox/records.ts`, `inbox/sweep.ts`, `inbox/ingest.ts` (`updateLead` and its rule for website visitors); `packages/records/src/contract.ts` lines 450-515, 560-660 (`UpdateInput`, `history`, `ConflictError`); `docs/contracts/records.md` §6.9, §6.14
- Source: `packages/leads/src/store/lead-store.ts`, `store.db.test.ts`

## Owns

- `packages/server/src/inbox/leads/write.ts` (new); `packages/server/test/inbox/leads/write.test.ts` (new)
- `packages/server/src/inbox/sweep.ts` (one slice); `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- The tests of TINB4S01 to TINB4S06; `packages/server/test/inbox/ai/**`, `inbox/sweep.test.ts` and
  `isolation/jobs.test.ts` keep passing as they are; every frozen file (no new importer of
  `@erp/records/system`); `e2e/**`.

## Interfaces

**From the review of TINB4S02:** the binding does not check the options of the bound `urgency` field, so the write leaves out an urgency that is no option of that field (the other fields are still written). One test case.

**From the review of TINB4S01:** a lead that existed before the upgrade has an empty `status` (a default is given only on create). Read empty as `new`: it is neither closed nor merged, so its assessment may set the status, unless a member cleared it. One test case. Also, no database check ties `pending_values` to `writing_seq`: every write that clears `writing_seq` clears `pending_values` too, asserted in `write.test.ts`.

- Consumes `inboxRecords`, `readLeadBinding`, `LeadAssessment`, the tables of TINB4S01.
- Provides `writeAssessment` to TINB4S07b (the job) and TINB4S08 (`assessment.get` reads its row).

## Reuse and port (builder rules 14 and 15)

- Reuse before port: record history (T03), `expectedVersion` and `commandId` of the store, the
  sweeper. Source, read-only: `/tmp/claude-0/s/147739543740/scratchpad/cs-src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1` (or `gh api …?ref=<commit>`). `THIRD_PARTY.md` rows for
  `write.ts` and the ported cases (URL, branch `claude/autobuild`, paths, commit, "owner's own
  code", changes). Rename `contact`.
- Lines at the end of `docs/DECISIONS.md`: `- TINB4 (18 December 2026), TINB4S07a: reuse existing
  record history (store.history, T03) instead of port of the source's own field history: ...` and
  `... TINB4S07a: reuse existing inbox/sweep.ts instead of port of the source's stuck-work recovery
  for lead writes: ...`. Rule 14 does not apply. The reviewer treats any duplicate as a MUST.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line); in it `write.test.ts` runs its
  short form (10 assessments) and passes:
  a member's value and a member's clearing are kept; a member's status is kept; won, lost and
  merged leads are untouched; a crash between the record write and step 5, then a run, writes the
  record once (one history entry) and confirms the row; a member edit between that crash and the
  retry is kept (the retry's `expectedVersion` fails, the write is recomputed); an ingest updating
  `last_message_*` between steps 1 and 4 does not lose the assessment; without
  `contactFacts` name, email and phone stay as they are and the other fields are written; the sweeper
  queues a stale write
- the new test file takes at most 20 s inside verify
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/write.test.ts` passes (KINB11; run it in
  the background, about 2 to 5 minutes; the gate runs it too) with this fixed fixture: 100
  assessments of 20 leads, each preceded by a member edit of a random mapped field (set or clear);
  0 member values overwritten, 0 duplicate leads (one lead record per person); readings printed
- `pnpm check:no-crm-code` passes

## Out of scope

- The job, its events and fold, the reply and merge hooks (TINB4S07b); procedures; screens (rule 16).

## For the reviewer (independent: you did not see the work)

**After the build (orchestrator, 23 December); check each, and repair the first:**

- **The gap with an empty status.** On a lead from before the upgrade the status is empty though the type requires it; when the assessment
  leaves the status alone, that write has no guard against the lead being won, lost or merged at the same moment. An empty
  status is read as `new` (TINB4S01), so write `new` there, as the inbox's own value: then every write carries a status and
  the guard holds. A required field cannot have been cleared by a member. Test: such a lead won, lost or merged between the
  reading and the write is not changed.
- **A cleared field stays the member's for good** (not only since `written_version`): right, decided. Check that a member can hand it
  back: when a member sets a value and later the lead is merged or bound again, nothing of theirs is lost or taken for the inbox's.
- **An equal assessment is written again** only for `assessed_at`: check that this does not fill the record's history with entries
  that say nothing, one for every message. If it does, skip the record write when nothing but `assessed_at` would change and the last
  one is less than an hour old; `assessed_at` on the assessment row is kept exact either way. Test it.


First check `write.test.ts` against the fixed fixture text of "Done when". Then: writes only into
the bound lead type of the run's tenant; the member rule against history (a member or staff write
counts, the system's does not; clearing counts); won, lost, merged untouched; ids, command id and
base version before the write; one write per seq under any crash; a conflict never overwrites a
member's edit. Do not read `autobuild/reports/TINB4S07a.md` before you have formed your own findings.

## For the orchestrator

After this review, add to the track's `autobuild/FABLE_OWED.TINB4.md`: `| TINB4S07a | independent review of
the lead writes (system store writes, member edits) done on Opus at high; Fable second look owed |
git log --oneline --grep '^TINB4S07a' |`.

**From the build of TINB4S05:** `LeadAssessment.facts` holds only the facts the rules used (quoted, firm, with a value); a declined answer is not in it. A lead can be `qualified` while a finding is only `unverified` or `contact_later` (it adds a reason): write both.

**From the review of TINB4S05 (decided by the orchestrator, 23 December):** a lead whose `not_a_fit_code` is `other` (the AI judged it not a fit for a reason no rule covers) can still meet the three conditions and come out `qualified`. Two opposite answers on one record mislead a member. For such an assessment write `qualified` false and leave the status as it is; score, facts and missing are written as usual, and `reasons` says that the AI judged it not a fit and a person should look (a catalog text; no customer text). A member's own values are kept as always. One test case, one line in `docs/DECISIONS.md`.
