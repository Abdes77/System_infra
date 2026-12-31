STATUS: DONE

# TINB4S07b: the job `inbox.leads.assess`, its hooks and its isolation entry

`packages/server/src/inbox/leads/job.ts` holds the job (its head describes one run and the fold). The reply commit
and the merge queue it in their own changes. The sweeper drops a lead write that no run can finish.

## Read first

1. **The job is registered under `inbox.core`, not `inbox.ai.leads`** (deviation 1). The feature is the handler's
   first check. The brief's wording turned two frozen tests red.
2. **The sweeper's feature check is passed in by the registered job** (deviation 2), because a frozen test sweeps a
   tenant without the feature and expects the write to be queued.

## Done when

- **Full `pnpm verify`**: first run, exit 0; 58,593 tests passed, 27 files skipped as before. See the `Verify:` line.
- **`job.test.ts`**: `pnpm test packages/server/test/inbox/leads/job.test.ts`, 26 passed. By item:
  - inbound only, and the fold (three messages through the real runner, one model call): "three messages through the
    real runner ...", "is an inbound message of this tenant ...", "folds what comes within the minute ...";
  - feature off, tenant not active, no binding, no model, `ai.route_eu` with only the default route: the group "a run
    that may not ask the model"; each has no call, no assessment row, no turn and an unchanged lead;
  - the limit: "past the daily limit the turn is `limit` ...";
  - keys and the suggestion: "stores the address found in the text as a conversation key ...";
  - the reply hooks, through real reply turns: "that noted facts asks for one assessment ...", "that marked spam ends
    with a lead that is no fit, and another judgement with a person (ported)";
  - the merge: "asks for one assessment of the kept lead, which reads what both wrote";
  - no text in the turn row (nor in the job's audit rows and events): the first test;
  - `LeadFactsMissingError`: "without a usable answer of the model is tried again at once ...";
  - the ported cases carry "(ported)".
- **Website visitors**, stored by the real ingest: "changes nothing of V's lead and sends nothing to the model ...",
  "and is alone on their lead ...", "of two on one lead ...".
- **The sweeper** (from the review of TINB4S07a), both ways: the group "the sweeper and a lead write nobody confirmed".
- **Time**: 10.5 s inside verify (limit 20 s).
- **TINB3's reply tests and TINB4S04's merge test**: unchanged and green in that verify.
- **`pnpm kpi:k1 --gate`**, on the final code: `K1: 0 leaks (2580 cases, 0 failed; ... tenant jobs covered 53 of 53)`.
  In the isolation entry A's own message is really assessed: one model call, whose prompt holds nothing of B or C.
- **`pnpm check:no-crm-code`**: `no-crm-code ok: 1471 files`.
- **K4** (`K4_STEP=TINB4S07b pnpm kpi:k4 --gate`): 0 failed of 5108, 0 jobs lost. It ran before the change of
  deviation 1. `check:migrations`, the client-role contract and `check:licences`: exit 0.
- **KINB1**, alone on the machine, in turn:

| Run | stored p95 before / after (ms) | `inbox.ingest` p50 before / after (ms) |
| --- | --- | --- |
| 1 | 2381 / 2482 | 47 / 49 |
| 2 | 2448 / 2518 | 48 / 50 |
| 3 | 2668 / 2481 | 51 / 49 |

  The median p50 went from 48 to 49 ms (2 %). The new job took 1 ms (p50) per message. The scratch copy with
  `inbox.ai.leads` granted, without a model: p95 2764 ms, ingest p50 50 ms.

Ten guards were taken out one at a time. Nine turned the test that covers them red: the visitor guard, the fold on an
unfinished run, the retry's wait, both checks after the model answered, the task filter of `stayedSilent`, both places
that finish an open write, and the late category. The tenth (V's own conversation when none is named) was a bad try:
it broke the SQL itself, so it shows nothing. The visitor test does assert that case.

## Deviations

1. **The feature.** Under `inbox.ai.leads` the runner ends the job `skipped` for a tenant without it. `inbox/kpi.test.ts`
   and `inbox/meta/kpi.test.ts` (both frozen) expect every run to end `done`; both were red. So the job is registered
   under `inbox.core`, and the handler reads the tenant's runtime row and stops without `inbox.ai.leads`. To go back to
   the brief's wording, add the key to the `grantFeatures` line of both files.
2. **The sweeper.** `SweepOptions.featuresOf` is always passed by the registered job. Without it the feature is unknown
   and nothing is dropped for it; `write.test.ts` calls `sweepInbox` that way. The binding is always checked.
3. **Dropped or confirmed.** A stored write whose record version exists already is confirmed, not dropped. Otherwise its
   values would pass for a member's and never be written again.
4. **An open write is finished first** (`settleWrite`), before the model is asked, and also for a lead without a
   conversation. A merge moves the conversations first and then waits for that write; nobody else would finish it.
5. **Asked twice whose words count**: also after the model answered. When the conversation counts no more, the answer is
   thrown away and the turn is `failed` with its tokens.
6. **A failed run's retry does not wait out the minute**: `again` would give it its attempts back, without end. So a
   failing model can be asked more than once a minute.
7. **A customer without words** (a picture only) is scored without a model call.
8. **Outside "Owns"**: `ai/reply/generate.ts` (`TurnDecision.notAFit`, which the hook needs, and `turnCost`),
   `leads/write.ts` (`settleWrite`, `assessmentChange`), `sweep.ts`, `inbox/jobs.ts`, one comment in `leads/match.ts`.
9. **A bug this step would have caused**: `stayedSilent` in `reply/commit.ts` read turns of every task. An assessment
   that ended `limit` would have kept the writer from getting the notice of TINB4S06d. It now reads `inbox.reply` only.

Known and left as the brief has it: a message on a won or lost lead still costs one model call. It gives keys and
suggestions, but writes nothing to the lead.

## Reuse

Rule 14 does not apply. Rule 15: `handlers.ts`, `observer.ts`, `jobs.ts` and `leads.db.test.ts` of the source; reused from
main: `@erp/jobs`, the `commitChange` outbox, `inbox.message.stored`, `activeRuntime`, `routeOf`, `stepsModelReady`, the daily
counter. `THIRD_PARTY.md` has two rows; `docs/DECISIONS.md` has the lines, one per group left out.

Screens left out (rule 16): none.

Skipped: none. No live model call was made; every test uses a mock model.

FINDINGS:
- F-TINB4-S07b-1: the month's quota `ai.tokens_month` (T06C) is not checked by `inbox.leads.assess` either, as by `inbox.reply` and the workflow step `ai` (`autobuild/FINDINGS.md`, 22 December 2026).
- F-TINB4-S07b-2: packages/server/test/inbox/kpi.test.ts and packages/server/test/inbox/meta/kpi.test.ts expect every job run to end `done`, so any job on `inbox.message.stored` whose feature their tenants lack turns them red (deviation 1).

Verify: exit 0 in 1321 s
