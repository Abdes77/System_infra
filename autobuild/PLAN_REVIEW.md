# Plan review of track TINB4 (18 December 2026)

Three read-only critics, all on opus at high (Fable reviews wait for the owner): A completeness and architecture (in place of fable), B step design, C model/effort/cost. One round. The planning agent checked each finding against the code before applying it and found none wrong. `node autobuild/ab.mjs validate`: 12 steps (S07 split into S07a and S07b), 0 errors, 0 warnings.

Orchestrator notes:
- `plan.models` is `["haiku","sonnet","opus"]`, so no retry goes to fable (C3). The archived TSCH plan does the same.
- Every independent review (S01, S03, S04, S06, S07a, S07b, S08, S09) runs on opus at high by an agent that did not see the work. Each adds a row to autobuild/FABLE_OWED.md.
- Verify time: main is already near or over the 1,000 s verify limit (autobuild/FINDINGS.md). TVSP2 was not added to the needs (owner's "Keep going" rule). Instead:
  - each step's new test files have a budget of at most 20 s inside verify;
  - the scale forms (KINB10, KINB11, KINB14) run in a small form in verify, and in full behind `INBOX_KPI=1` as a gate check;
  - a timed-out gate is run again.

## Applied

### MUST
- **A1/B2 (S06):** a forced tool choice runs one step only, with no last-step override and no LAST_STEP_NOTE; the type is named TurnDecision.
- **A2/B3 (S07b):** the stepsModelReady() gate; assessments share the daily counter with replies (DECISIONS).
- **A3 (S03/S04):** no ingest-merge race.
  - The automatic merge is queued from the ingest's finish commit, 30 s later.
  - mergeLeads ends with a re-check under leadLockKeys.
  - The ingest re-reads the identity's lead.
  - The test interleaves an ingest between merge steps.
- **A4 (S04):** merged leads are left out of inbox.leads.list; sending to a merged lead answers inbox_leads_merged.
- **A5 (S04):** no written or pending assessment state moves across a merge.
- **A6/B4 (S01/S07a):**
  - pending_base_version is passed as expectedVersion; a conflict means a member edit, so the write is recomputed.
  - A field a member cleared counts as a member value.
  - Tests cover both cases.
- **B1/C1:** the verify-time budgets above.
- **C2/C4 (S10):** no review, skip_verify.
- **C3:** models without fable.

### SHOULD
- **A7/B5 (S06):** KINB10 cases are named and labelled, with n ≥ 20 and the count asserted; it reuses TINB3's test helpers.
- **A8:** budget in integer minor units, with a settings currency.
- **A9:** mark_not_a_fit leads to a not_a_fit assessment.
- **A10 (S08):** the suggestions cursor follows F-19.
- **A11:** the sweeper re-queues stranded shared-key suggestions, and bindLeads queues them; a RUNBOOK line covers restore.
- **A12:** the source's store.db and leads.db tests are ported, or a DECISIONS line is written per dropped group.
- **A13/B8:** protect lists widened.
- **A14/B6 (reuse):**
  - S02 reuses the zod parts of inbox/ai/settings.ts.
  - S05 reuses dataShort.
  - S06 reuses and extends quoteIsOnPage and moneyAmounts.
- **A15/C5/C6:** S03 and S06 get independent opus-high reviews.
- **B7:** the THIRD_PARTY check loops over the files that exist.
- **B9:** every reader of the key table filters source='channel' where a key is proof.
- **B10:** queueing the assess job from a merge moves to S07b.
- **B11:** the attack count is distinct titles, at least 9.
- **B12:** automatic merges only on channel-verified keys; widget, Messenger and Instagram keys give suggestions only (S09 attack 9).
- **B13:** S10 does not own FABLE_OWED; the duplicate check moves to S11's reviewer.
- **B14:** names fixed (countRequest in auth/rate-limit.ts; S05's grep scoped).
- **B15:** the KINB11 and KINB14 fixtures are stated as fixed text.
- **C7:** S07 split into S07a (write) and S07b (job).
- **C10/C11:** builders run the full KPI forms in the background; redundant gate checks dropped.
- **C12:** S09's review focuses on the seams; S11's reviewer checks the documents.

## Not applied
- **C8** (one milestone plus an integrate step): kept the five milestones. S09's whole-track review covers the seams.
- **C9** (S05 built on sonnet): quality first, so it stays on opus medium.
