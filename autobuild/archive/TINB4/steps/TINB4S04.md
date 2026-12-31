# TINB4S04 · Merging: `mergeLeads`, the job `inbox.leads.merge`, resumption, merged leads hidden (KINB14)

## Outcome

Two leads that are one person become one, without deleting a record, without losing anything if a
run stops half-way, and without racing the ingest (`autobuild/SPEC.md` QINB.66, KINB14; design 13 L5):

- `packages/server/src/inbox/leads/merge.ts` (new):
  - `startMerge(tx, { suggestionId?, keepId, mergeId, decidedBy, strangersConfirmed? })` (in the caller's change): takes
    the pair's suggestion (or writes one with reason `member` when a member merges a pair without
    one), sets `state = 'merging'`, `keep_lead_id`, `decided_by` (null when automatic),
    `decided_at`, `merge_cursor = '{}'`, writes who the member confirmed (next point), queues
    `job.inbox.leads.merge { suggestionId }`. Refuses a pair of one lead, a lead already merged, a pair already `merging` with the other keep;
    repeated on a pair already `merging` with the same keep it writes nothing. Started from a suggestion
    between strangers (`TINB4-common.md` section 5, 4: `betweenStrangers(tx, …)`, exported here for S08) without
    `strangersConfirmed: true` it refuses with `inbox_leads_strangers`, in the same change, nothing written.
  - who the member confirmed (`TINB4-common.md` section 5, 4): tenant migration
    `3632_inbox_identity_confirmations.sql` (additive): `tenant.inbox_identity_confirmations
    (tenant_id, suggestion_id, identity_id, from_lead_id, confirmed_by, confirmed_at)`, key
    `(tenant_id, suggestion_id, identity_id)`, an index on `(tenant_id, identity_id)`, protected, no
    foreign key. When a member decides (`decidedBy` set; never for an automatic merge) `startMerge`
    writes one row for each identity that is the person of its side at that moment, on both sides: all
    proven identities of the lead (`provenIdentitySql`); on a lead without one its visitor when they are
    alone on it; else nobody. So a visitor who sat beside a proven person is confirmed by nothing. A
    merge that goes back to `open` deletes its rows in the same change; `startMerge` first
    deletes the rows the suggestion has already (a restore keeps this table and not the suggestion).
    `lead-scope.ts` reads them: in `SCOPE_IDENTITIES_SQL` a second step joins two identities of the
    same lead that have a row of the same suggestion, beside the step over equal proven keys (and as
    it, transitive). Nothing else widens: `leadPeople` stays as it is, so a confirmed visitor's chat
    still writes nothing to a proven person's record by itself.
  - `mergeLeads(db, actor, keepId, mergeId)` (the spec's signature; the job passes the system
    actor): runs or resumes the steps named in `merge_cursor`, each its own transaction or record
    write, the cursor advanced in the transaction that finishes a step:
    1. checks: both leads read through `inboxRecords`; the lead binding (`readLeadBinding`) present,
       else the suggestion goes back to `open` and the run ends `inbox_leads_not_bound`; for an
       automatic merge neither status is a `closed` value (won, lost), else back to `open`;
    2. identities and keys: `inbox_identities.lead_id` / `lead_type_id` and
       `inbox_identity_keys.lead_id` of the merged lead point at the kept one (one change, under
       the advisory locks of `leadLockKeys` for the merged lead's keys, as the ingest takes them);
    3. conversations: each conversation record whose `lead` is the merged lead gets the kept lead
       (`store.update`, a `commandId` written into the cursor before the write), slices of 50;
    4. assessments: a pending write of the merged lead's row (`writing_seq` set) is waited for (the
       run answers `again`; the sweeper finishes it); then the merged lead's
       `inbox_lead_assessments` row is deleted; the kept lead's own row is kept; no `written_*` or
       pending value ever moves to the kept lead (it is assessed again afresh, TINB4S07b);
    5. unread state: the merged lead's `inbox_lead_state` summed into the kept one, merged row 0;
    6. the kept lead's empty fields (bound fields of `INBOX_FIELD_KEYS.lead` and of the lead binding)
       filled from the merged lead, `channels` the union, latest message fields from the newer (an
       email or phone that is only a visitor's typed key fills nothing, and does not stay beside a
       proven one of the other side, unless the member confirmed that visitor; a value no typed key
       gave, so a member's, always stays);
       then the merged lead's status the binding's `merged` value and `merged_into` the kept lead;
       each a store update with its cursor `commandId`;
    7. re-check under the same locks: no identity, key, conversation or lead state still points at
       the merged lead (an ingest that ran between the steps); if one does, steps 2-5 run again;
    8. the suggestion `merged`; every other suggestion naming the merged lead points at the kept
       one, or is `dismissed` when that would pair a lead with itself or repeat a pair and reason.
    No record is deleted; every statement names the run's tenant.
- The ingest follows a merge: after step 2 of `ingest.ts`, the steps that use the lead id (the
  lead and conversation records, `leadPeople` and `updateLead`, `finish`'s lead state and event) read the
  identity's current `lead_id` again, so a merge between them lands on the kept lead: in statements
  that run anyway, no transaction of its own (`TINB4-common.md` section 6, KINB1). The automatic merge is queued
  from the ingest's last commit (`finish`, with the `shared_channel_key` ids TINB4S03 carries),
  with `runAt` 30 s later, never from step 2.
- `packages/server/src/inbox/leads/jobs.ts` (new): `registerLeadJobs()`, called from
  `registerInboxJobs()`; the job `inbox.leads.merge` (queue `automation`, feature `inbox.core`) on
  `job.inbox.leads.merge { suggestionId }`: an `open` `shared_channel_key` suggestion is started
  automatically (kept: the older lead record by `createdAt`, then id), a `merging` one resumed,
  anything else ends without a write; at most 15 s of work per run, then `{ again: { afterSeconds:
  1 } }`. Exports `INBOX_LEADS_MERGE_JOB`, `INBOX_LEADS_ASSESS_JOB` (`inbox.leads.assess`).
- `bindLeads` (`leads/binding.ts`) queues `job.inbox.leads.merge` for each `open`
  `shared_channel_key` suggestion in its change (they waited for a binding).
- The sweeper (`inbox/sweep.ts`): a `merging` suggestion not updated for 5 minutes, and an `open`
  `shared_channel_key` one older than 5 minutes when a lead binding is stored, get a new event
  (bounded like its other slices, ids only in the audit).
- Merged leads leave the member's views: with a lead binding, `inbox.leads.list` (`listLeads` of
  `inbox/leads.ts`) leaves out leads whose bound status is the `merged` value (a filter in the
  store query, the contract's shape unchanged), and `inbox.messages.send` with a merged `leadId`
  answers `VALIDATION` `inbox_leads_merged` (catalog key in `inbox/locales/en.json`).
- The isolation entry `inbox.leads.merge` in `packages/server/test/isolation-jobs/inbox.ts`.

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.66, KINB14; `docs/design/part-36.md` D3, 13 L5, L7
- `packages/server/src/inbox/{records,leads,sweep,jobs,ingest,lead-scope}.ts` (ingest: `ingestOnce`, `assignIds`, `finish`, `ensureLead`, `ensureConversation`)
- `packages/server/src/inbox/leads/{match,binding}.ts`, `inbox/leads-resolve.ts` (`leadLockKeys`, `provenIdentitySql`)
- `packages/server/test/inbox/ai/lead-scope.test.ts` (how a visitor, a turn and a scope are tested)
- `docs/HOWTO.md` "Add a job"; `packages/server/test/isolation-jobs/README.md`, `inbox.ts`; `packages/server/test/inbox/leads-kpi.test.ts` (seeding)

## Owns

- `packages/server/src/inbox/leads/merge.ts`, `leads/jobs.ts` (new); `packages/server/test/inbox/leads/merge.test.ts` (new)
- In `inbox/`: `ingest.ts` (re-read lead id, queue in `finish`), `leads.ts` (list filter, send refusal), `sweep.ts` (two slices), `jobs.ts` (one call), `leads/binding.ts` (the queue line), `locales/en.json` (one key); `packages/server/test/isolation-jobs/inbox.ts` (one entry); `docs/DECISIONS.md`
- `inbox/lead-scope.ts` (the second step of the scope)
- The migration `3632`, its Drizzle schema, its entry of `packages/db/src/tenant-tables.ts` (`keep`, as the identities it names), row factory, `client-role.extras.json` line, and the exact lists and counts of `packages/db/test/tenant-tables.test.ts` (41 keep in all, 39 without the feed tables) and `inbox-tables.test.ts`. The gate runs the migration checks and K4, as in TINB4S01.

## Do not change

- The tests of TINB4S01 to TINB4S03; TINB's `ingest`, `leads-resolve`, `leads-kpi`, `leads-unread`,
  `sweep` tests, `procedures/inbox.test.ts` and `isolation/jobs.test.ts` keep passing as they are, and
  so do TINB2's and TINB3's: `inbox/ai/**` (with `lead-scope.test.ts`), `leads-channels`, `kpi`,
  `whatsapp/**`, `messenger/**`, `meta/**`, `widget/**`, `send/**`. New cases go into `merge.test.ts`.
  Every frozen file (no new importer of `@erp/records/system`); `e2e/**`.

## Interfaces

**From the review of TINB4S03 (decided by the orchestrator, 23 December):** a pair a member dismissed (`state = 'dismissed'` with `decided_by`), for any reason, is never merged automatically, also not on a later `shared_channel_key` row: that row stays `open` for a member, and the sweeper and `bindLeads` do not queue it. A row dismissed by the merge itself (no `decided_by`) does not count. A member can still merge the pair. When a merge re-points a dismissed pair, the member's dismissal goes with it to the kept lead. One line in `docs/DECISIONS.md`, one test case for each sentence.

**From the review of TINB4S01:** a lead that existed before the upgrade has an empty `status` (a default is given only on create). Read empty as `new`: the filter that leaves out merged leads keeps it, and it can be merged. One test case for each.

- Provides `startMerge`, `mergeLeads`, `registerLeadJobs`, the job names, to TINB4S07a, S07b, S08.

## Reuse and port (builder rules 14 and 15)

- Reuse before port: the system store with `commandId` (T03), `inbox_lead_state`, `leadLockKeys`,
  the job worker's `again`, the sweeper. Line at the end of `docs/DECISIONS.md`: `- TINB4 (18
  December 2026), TINB4S04: reuse existing inboxRecords with commandId, inbox_lead_state,
  leadLockKeys, @erp/jobs and inbox/sweep.ts instead of port of the source's lead-store merge and
  Inngest steps: ...`. Rule 14 does not apply. The reviewer treats any duplicate as a MUST.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line); in it
  `merge.test.ts` runs its short form (20 people) and TINB's tests named above still pass; the new
  file takes at most 20 s
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/merge.test.ts` passes (KINB14; run it in
  the background, about 3 to 8 minutes; the gate runs it too) with this fixed fixture: 200 people
  in 2 tenants, each split over 2 to 4 leads by the test channel; every group whose leads share a
  verified key is one lead after `runJobsUntilIdle` (the others `merged` with `merged_into`); 0
  merges of pairs sharing only conversation or widget keys; 0 automatic merges of a won or lost lead
- in the same test: a crash seam after each of steps 1 to 8, then a run, ends with every identity,
  key, conversation, unread count on the kept lead, no record deleted, no record written twice; an
  ingest of the person between each pair of steps lands on the kept lead; the merged lead's pending
  assessment write is finished, not moved; an unbound map leaves the suggestion `open` and
  `bindLeads` queues it; the sweeper resumes a stale `merging` row
- in the same test, the scope after a merge (`leadScope` and the reply turn's `readContext`; visitors
  are real ones, `TINB4-common.md` section 5, 6): a member's merge of two people of different proven
  keys, and of a person with a visitor alone on their own lead (the suggestion the ingest wrote when the
  person wrote after the visitor), makes one scope in both directions; a visitor beside a proven person
  on either side, and two visitors on one lead, stay apart; an automatic merge writes no confirmation; a
  merge that goes back to `open` leaves none; a pair of two proven people whom only a visitor's typed key
  links, in both orders, is refused without `strangersConfirmed` and then changes nothing; a typed address never becomes or stays a proven person's
- KINB1 before and after, as `TINB4-common.md` section 6 says; the ingest's p50 at most 10 % higher
- `inbox.leads.list` leaves out a merged lead and `inbox.messages.send` to it answers `inbox_leads_merged`
- `pnpm kpi:k1 --gate` passes with `tenant jobs covered n of n` (run it in the background)

## Out of scope

- Member merges through procedures (TINB4S08); assessing after a merge (TINB4S07b); un-merging; screens.

## For the reviewer (independent: you did not see the work)

First check `merge.test.ts` against the fixed fixture text of "Done when" (sizes, crash seams,
interleaved ingests). Then: each step idempotent under a crash before and after its write; ids and
command ids before writes; no record deleted; the ingest race closed (locks, re-check, re-read of
the identity's lead); automatic merges only for `shared_channel_key`, never won or lost; the cursor
not steerable by input; one tenant per run; only what a member decided widens the scope, and only for
the people of the two sides (no visitor beside a proven person). Do not read `autobuild/reports/TINB4S04.md` before you
have formed your own findings.

## For the orchestrator

After this review, add to the track's `autobuild/FABLE_OWED.TINB4.md`: `| TINB4S04 | independent review of
mergeLeads and the job inbox.leads.merge (system store writes, tenant isolation) done on Opus at
high; Fable second look owed | git log --oneline --grep '^TINB4S04' |`.
