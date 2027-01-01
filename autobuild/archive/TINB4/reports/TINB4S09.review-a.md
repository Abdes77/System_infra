# Review A of TINB4S09: who a person is and which leads are joined

Verdict: PASS after one repaired defect (F-TINB4-2, medium) and one missing index (low). No way was found to
cross a tenant, a record right or a person's scope. The findings were written down before any report was opened.
No full verify was run for this review.

## Repaired

1. **F-TINB4-2, medium.** `packages/server/src/inbox/leads/merge.ts`, `writeLeads`. A rule of the workspace that names no
   field, or that the kept lead broke before, refused what the merged lead gives. Step 6 then failed on every run:
   people, bookings and conversations had moved, the merged lead was not marked, and both leads were refused for
   any other merge. Now the kept record stays as it is and the merge ends.
   Test: `packages/server/test/inbox/leads-merge-refused.test.ts`, red on the old code (`ValidationError`), green now.
2. **Low, speed.** `tenant.inbox_identity_keys` had no index by lead, so judging a pair (`unprovenPairSql`) and the merge steps
   read the whole table. 100 suggestions with 100,000 keys: 1,093 ms without, 2.6 ms with the index. Migration
   `3639_inbox_identity_keys_lead_idx.sql`, `schema/tenant.ts`, one line in `packages/db/test/inbox-tables.test.ts`.
3. **F-TINB4-S09-1, the timing test.** `unsent-meeting.test.ts`, "200 conversations of the day". The 2,000 ms stay, taken from the
   quickest of at least three sweeps. Added: under 100 reads and under 40,000 pages for one sweep (`explain (analyze,
   buffers)`). Five runs: 60 reads, 7,400 to 9,800 pages, 260 to 351 ms. A sweep made to repeat its search per
   conversation took 407 ms, which the time alone lets pass, and is red by its 110 reads (149,044 pages).

## Open, all low, read in the code and not run

- F-TINB4-S09a-1: inbox, merge job, low.
- F-TINB4-S09a-2: inbox, merge suggestions, low.
- F-TINB4-S09a-3: inbox, merge job, low.
Their details are in the reviewer's final answer.

## Attack cases, guarding line taken out and put back

| Case | Line (under `packages/server/src/inbox/`) | Without it |
| --- | --- | --- |
| 1 | `leads/match.ts` `suggestMerge` (lead unknown to the tenant); `leads/merge.ts` `checkLeads` | red; red |
| 2 | `leads/api.ts` `updatableLeads` (`mayUpdate`) | red |
| 6 | `leads-resolve.ts` `joins`; `leads/match.ts` `reasonOf` | red; red |
| 9 | `leads-resolve.ts` `verified` of `leadsHolding` | red |
| 9 | `leads-resolve.ts` `VERIFIED_KEY_KINDS` without the unproven channels | green: other lines still hold it |
| 10 | `ingest.ts` `if (!people?.proven)` | green here; two cases of `ai/lead-scope.test.ts` are red |
| 11 | `leads/merge.ts` `confirmPeople`; the strangers' refusal | red; red |
| 16 | `leads/merge.ts` `moveCallerHolds`; `leads/merged.ts` `leadMergedAway` | red; red |

For case 10 the builder's own line (`leads/job.ts`, a typed-only visitor) was not tried again.

## The brief's points of this part

- **1, merge and assessment.** Step 8 queues one assessment of the kept lead. Step 4 waits for an open write of the merged lead and moves nothing of it.
- **2, the sweep.** Stale merges, open verified suggestions and lead writes: at most 200 each, own tenant, judged again in the change, resumed by stored ids.
  The slice for dead runs: at most 25, the lease is given back only after staff were told, a live run keeps its lease.
- **4, conversation keys.** Every reader that takes a key for proof asks for `source = 'channel'`; no conversation key names a lead or fills a record in the ingest.
- **7, bookings only.** The booking lock comes first in step 2; `leadMergedAway` reads the step the same change writes; step 7 looks for bookings left.
- **S01, S04, S08c, S08d** (identities): read blind. Tables start with `tenant_id`, are protected, and stand in the export and restore lists.
- Points 3, 5, 6 and the reply half of 7 are reviewer B's. Not reviewed here: `leads/write.ts`, `leads/job.ts` beyond its calls, `ai/reply/**` beyond `deadTurns`, `leftUnanswered` and `holdLease`.
  The restore was checked by its test, not read line by line.

## Checks

- `packages/server/test/inbox/leads/`, the new test and `procedures/inbox-leads.test.ts`: 469 passed.
- `isolation/inbox`, `ai/lead-scope`, `ingest`, `unsent-meeting`, `dead-run`, `db/inbox-tables`: 162 passed.
- `db` inbox and tenant tables, restore of the leads, `part-36.test.ts`, `dead-run`: 617 passed.
- typecheck, lint, check: ok. `findings.mjs --schema`, `--report`, `--closed TINB4S09`: ok. K1 and K2 were not run again.

`SHARED WITH TEVL2:` none. Frozen contract files changed: none. Copied files: none.
