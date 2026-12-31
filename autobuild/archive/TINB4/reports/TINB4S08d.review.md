# Review of TINB4S08d

Three faults found and repaired, each with a test that was red before the repair. Nothing else needed a change.

**The review was not blind.** The brief says not to open the builder's report before the findings are written down. I printed it in the same command as the brief, and the
diff contains it too. The findings below come from the code and the tests; none is in the builder's report.

## Problems found and repaired

1. **Medium: a merged lead showed its unproven facts as confirmed.** Step 4 of a merge deleted the merged lead's row of `inbox_lead_assessments`, and the marks with it. The facts
   stay on that record, which members can still open, so `inbox.leads.assessment.get` answered `unconfirmed: []` for a forged phone number and budget.
   - Repair (`leads/merge.ts`): step 4 makes the row anew with the marks and nothing else. `checkNothingLeft` no longer counts such a row as something left; it still counts
     one with a run, a request or a write in it.
   - Test: "carries the name nobody confirmed to a lead without one, marked, and no other fact" now also asks the merged lead.
2. **Low: a member's value could get the mark.** A write of a form was stored and cut off, a member then set the same value, and the repeated run marked it as not confirmed.
   - Repair (`confirm` of `leads/write.ts`): a value a member set, which the write itself did not change, gets no mark.
   - Test: "a write of the form that ends after a member set the same value marks none of theirs".
3. **Low: proven words did not replace every marked fact.** When a workflow of the company had rewritten a marked fact, it kept its mark and V's words never took its place
   (outcome 4: "either replaces it"). Only the name gave way.
   - Repair (`valuesFor` of `leads/write.ts`): a run of proven words writes over every marked fact a member has not touched.
   - Test: "proven words also replace a marked fact that a workflow of the company wrote anew".

`docs/ARCHITECTURE.md` (the merge line) and three lines at the end of `docs/DECISIONS.md` say this. No test was loosened.

## Found and left

- **Low, mends itself.** A form's text gives a name to a nameless lead, the run is cut off between the record write and its confirmation, and V's proven email with a name comes
  in just then. The ingest sees no mark yet, so the lead keeps the form's name, marked, until V's next proven email with a name. Read in the code, not reproduced.
- The builder's open point stands: a workflow a company builds itself can send to a lead's marked address (`workflows/steps/email.ts`). Outside the brief; for chain session A.

## What was checked

- **As a stranger:** no way found to change a value of a member or of V, to set V's status or score, or to have something sent to a number of mine.
- **Contact details:** I searched the inbox and scheduling code for readers of the lead's phone, email and name. The booking tools take them only from `ReplyContext.lead`,
  which has null for a marked one. Replies go to the identity's address.
- **`unconfirmed`:** names only keys whose value the caller sees; the history it reads passes the caller's own rights.
- **`senderProven`:** one definition, null for a staged, outbound, non-email or not-believed message. The ingest keeps null as null. No reader takes null for proven.
- **Migration 3635:** additive, ids only. The rows of 3634 are not on `origin/main`, so there is no older data without marks.
- **Tests:** the two changed cases of `forged-sender.test.ts` are those the brief allows. No frozen contract file changed. No copied file, so no `THIRD_PARTY.md` row.

## Commands

| Check | Result |
| --- | --- |
| `unconfirmed-facts.test.ts` | 37 passed; 14.5 s of 20 s in the full verify |
| Existing tests of check 3 | 125 files, 2,220 passed; run before repair 3. After it: `inbox/leads`, 19 files, 458 passed, and the full verify |
| KPIs | KINB10 97.1 %, KINB14 0 weak and 0 closed pairs merged (both before repair 3); KINB11 0 member values overwritten (repeated after it) |
| `pnpm kpi:k1 --gate` | 0 leaks, 3,426 cases; repeated on the final code |
| typecheck, lint, check | green in the full verify |
| Full `pnpm verify`, test database built anew, 02:07 to 02:51 UTC | 84,510 passed, 62 skipped, none failed |

KINB1 was not measured again: `ingest.ts` is unchanged by this review.

Verify: exit 0 in 2605 s
