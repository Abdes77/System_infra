# Review of TINB4S04: merging leads

Verify: exit 0 in 1478 s

Three faults found in the merge and one that follows from it in the ingest; all four are repaired, with tests.
The brief asks the reviewer not to read the builder's report before forming findings. I printed it together
with the brief, before I had seen that sentence, so this review is not blind to it. The findings below come
from the code; none is named in that report.

## Found and repaired

1. **A conversation a member placed on another lead was given to the wrong lead** (serious: wrong data,
   without a trace for the member). `movedOf` in `packages/server/src/inbox/ingest.ts` took a conversation
   whose lead was in any merge, also one that had moved nothing yet, and gave it to the lead of the person who
   wrote. A member puts B's conversation on lead W, W is being merged into K, B writes: the conversation left W
   for B's lead. Now it follows W to the lead W was merged into, and only once the merge has moved W's
   identities; before that the merge takes it along itself. No statement more.
   Test: "a conversation a member gave the merged lead goes with it, not to the lead of who writes there".
2. **A value the store refuses stopped a merge half-way for ever** (serious where it applies). When a
   workspace has made the lead's email or phone unique, step 6 gave the kept lead the value the merged lead
   still holds, the store answered `not_unique`, and every later run failed at the same place: everything
   moved, the merged lead not marked, both leads refused for any other merge. Now a filled value the store
   names in its refusal stays on the merged lead and the merge ends. A typed address that has to go is still
   taken off.
   Test: "a value the kept lead may not take, a unique one the merged lead holds, stays there and does not
   stop the merge".
3. **The person's next message would then not be stored** (same cause, in `updateLead` of `ingest.ts`): it
   fills the kept lead's empty phone again and is refused. The message is now stored without that value. Only for
   `not_unique` on the email or phone field; an ordinary message is written as before. Same test as 2.
4. **What an assessment wrote could pass for a member's value** (minor, a narrow race). Step 4 read the merged
   lead before it locked the assessment row. A write that ended in between was not recognized, and its
   value (a score) filled the kept lead, where TINB4S07a would never overwrite it. Step 4 now compares
   `written_version` with the record it read and reads again.
   Test: "a write that ends after the merge read the lead is still known as one of an assessment".

The three tests failed on the code as it was committed and pass now. (The next message of point 3 was added to
the second test afterwards, so that part was not run against the old code.) Two lines were added to
`docs/DECISIONS.md` for points 1 to 3.

`merge.test.ts` now checks the people of KINB14 four at a time instead of one after another, with the same
assertions: 47 tests in 17.2 s in the full verify (limit 20 s; 19.1 s with 44 tests before).

## Left as it is

- The status "won" or "lost" is checked in step 1 only, as the brief says. A lead that a member marks won
  while an automatic merge is already past step 1 still ends `merged`; its history keeps "won". The gap is
  about a second, but at least 30 s when step 4 waits for an open assessment write.
- A workspace rule that refuses every save of one of the two leads, and names no filled field, still keeps the
  merge `merging`; the sweeper asks again every 5 minutes, and it ends once the rule or the record is
  corrected.
- When a visitors' lead is merged into a proven person's, its latest message, and its name when the person has
  none, go to the kept lead. The brief's step 6 asks for it.

## Checked without a finding

- `merge.test.ts` against the fixture text: 200 people, 2 tenants, 2 to 4 leads, a crash after each of the 8
  steps and after each record write, a message between the steps, both orders of the strangers' pair.
- Command ids are in the cursor before the writes; no record is deleted; the cursor takes nothing from input;
  each statement names the run's tenant.
- The locks of the merge, the ingest and `recordConversationKeys`; two runs at once; the re-check of step 7.
- Automatic merges only for `shared_channel_key`, and never for a pair a member dismissed, also after it was
  re-pointed.
- The confirmations: proven identities, or the visitor alone on their lead; none from an automatic merge; none
  left when a merge goes back to `open`.
- The list filter with a hidden status and with an empty one, the refusal to send, the sweeper, `bindLeads`.
- Migration 3632, its Drizzle schema, its table entry and the isolation entry.

## Commands

- Full `pnpm verify`: the line above; 58295 passed, 0 failed, 50 skipped. An earlier run of mine ended `exit 1`
  after 120 s at the check `no-crm-code`, on a variable I had named `contact`; I renamed it and ran again.
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/merge.test.ts`: 47 passed. `KINB14 people=200 groups=160
  one_lead=160 merged_leads=300 weak_pairs_merged=0 closed_merged=0 merge_runs=780 took_ms=68781`
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (2579 cases, 0 failed; tenant tables covered 101 of 101; tenant procedures
  covered 229 of 229; tenant jobs covered 52 of 52)`
- KINB14 and K1 ran before that rename and nothing else changed after them.
- Not run again: KINB1 (the path of an ordinary message has no statement more or less) and K4 (no migration
  changed).

Frozen contract files changed by the step or by this review: none. Nothing was copied from elsewhere, so
`THIRD_PARTY.md` needs no row.
