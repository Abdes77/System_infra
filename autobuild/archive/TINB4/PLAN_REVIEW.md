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

# Plan check after the merge of main, 22 December 2026

One agent (opus) compared `plan.json` and all twelve briefs with the code after about 40 pull requests of main came in (old base 8d334160, HEAD a16a3a8f). No step was built yet. The decisions above stand; requirements, KPIs, steps, models, efforts, reviews and protected paths are as they were. `node autobuild/ab.mjs validate`: 12 steps, 0 errors, 3 warnings (below).

## The gate (COORDINATION.md section 7, CHAIN_C.md difference 8)
- Steps S01 to S09 and S11 have `skip_verify`. Their gate runs the step's new test files, the existing test files it could break (listed one by one), the step's other checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the report line `Verify: exit 0 in <n> s` (the form of T14E, T14C, T15V, T17P).
- **Time budget (20 s for new tests):** the old check read `.tmp/verify/vitest.json`, but every `tools/verify.mjs` run, also with `--only`, empties `.tmp/verify/`. The builder now copies the report of its green full verify to `.tmp/tinb4-verify-<id>.json` (the form of T14U) and the check reads that copy, with the same 20 s and `success: true`. Without the copy (a new container) it reads the gate's own run.
- **S10** runs the full `pnpm verify` as its own check with 2,400 s (the form of T13F), and leaves the `verify` suite out of `accept:run`: that suite stops at 1,000 s, which main's own suite now exceeds on these containers (1,000 to 1,900 s). `verify_timeout_s` and `tools/accept/suites.json` are unchanged; a time over 1,000 s is reported as missed.
- What all steps share (how to run the full verify, a run that ends on time only, ids, new rules on main, reviewers) is in the new `autobuild/steps/TINB4-common.md`, first under "Read" in every brief.

## Ids
- `tools/checks/findings.mjs` accepts only `F-` and digits, and an open finding must cite a `HUMAN_TODO.md` item `<n.n>`. So `docs/security/findings.json` gets `F-3630` to `F-3639` (the track's migration block; no other track can pick them) with `F-TINB4-<n>: ` at the start of the title, and such an item is `9.<finding number>`. Both forms were tried against `findingProblems`. Lines for `autobuild/FINDINGS.md` carry `F-TINB4-S<nn>-<n>`; other items of `HUMAN_TODO.md` are `9.TINB4-<n>`.
- Rows for Fable go to the track's `autobuild/FABLE_OWED.TINB4.md` (three columns), as that file says.

## New reuse (main has it since the merge)
- **S02, S05:** the US states come from `@erp/country-packs` (T14U), compared entry by entry with the source's lists: equal, plus Puerto Rico. The server's `package.json` gains that one dependency.
- **S07b (and S06):** the tenant's AI route (`routeOf`, T13C) and the reply job's `activeRuntime`; a tenant with `ai.route_eu` is never sent to the default route.
- **S08:** `countDailyKey` (T13E) instead of a call of `countRequest`; `inbox.leads.assessNow` carries the quota `ai.tokens_month` (T06C) and stands in `QUOTA_SITES`.
- **S06:** `toMinor` of `@erp/formula/eval` for minor units; both evaluation tools of main were checked (no labelled lead conversation).
- Checked and not on main: lead finding (part 39, pull request 50), matching rows by a field (T09F, part 40), TINB2. `packages/ads-wire-meta` and `packages/ads-signals` hold no lead table, matching, merging or scoring.

## Corrected because the code changed
- **S01:** the restore manifest test counts 53 `restore` tables (55 after the step); line numbers of `tenant.ts` and `tenant-rows.ts`; K4 now applies the branch's migrations under load; T10D's CRM template tests are run too.
- **S02:** place of the feature key and lines of `contract.test.ts`.
- **S06:** `runModelSteps` was rebuilt (T13C, T13E: task, route, `stopWhen`, `lastStepNote`, fallback); the forced tool must leave builder help as it is, so `pnpm kpi:ai --gate` joins its gate and S10's. The extraction passes `maxOutputTokens` 4,096: a run without a task is cut at 1,024.
- **S08:** the quota, and the tests main added around procedures (`limits/quota`, `request-path`).
- **S11:** `report.mjs` is red on main (no row for the suite `kpi:ai`); the step adds the row. The count of reuse lines is 18.

## Warnings of validate, answered
- The briefs of S01, S02 and S06 are a few lines over 140 (they were 139, 130 and 131): the added lines are the common pointer, the new reuse and the exact line numbers, not more work. Splitting would part things decided together.

## State when the run was paused
- **Fully checked and corrected:** `plan.json`, `TINB4-common.md` and all twelve briefs (S01 to S11, with S07a and S07b). None is partly done or untouched. No finding is left unapplied in them.
- **Not changed, for the orchestrator:** (a) `plan.json` `commit_trailer` still names Claude Opus 5.5; (b) `SPEC.md` lines 158 to 168 still say "Proven by `pnpm verify`" and name the `verify` suite in S10's command: the briefs and the plan decide; (c) `state.json` has TINB4S01 as current, attempt 1, with a base of 18 December (196b224c).
- **RED, cause open:** `pnpm kpi:k1 --gate` exit 1 after 273 s: 1 of 2,510 isolation cases failed (tables 96 of 96, procedures 225 of 225, jobs 49 of 49 covered). The tool deleted its report, so **the failing case is not known**, and it was not run a second time (pause). It may be one of the load-sensitive tests of `autobuild/FINDINGS.md` (print, oauth, inbox) or a real leak: neither is shown. Before S01, with nothing else running: `pnpm test packages/server/test/isolation --reporter=default --reporter=json --outputFile.json=.tmp/tinb4-k1.json`, and name the case. The gates of S01, S04, S07b, S08, S09 and S10 need K1 green.
- **RED on main:** `node tools/checks/report.mjs --extras` exit 1, `no row for suite kpi:ai` (S11 adds the row). `node tools/checks/frozen.mjs --reviewed` exit 1, `docs/DECISIONS.md line 1442` and `line 1649: no merge commit holds …`: this clone is shallow, the known cause; `git fetch --unshallow origin` was not run, so that it repairs this is expected, not shown (S10 does it first).
- **Green on the current tree:** `node tools/verify.mjs --only typecheck` (66 s), `--only lint` (7 s), `--only check` (99 s); the existing test files of the new gates, in groups: S01's list 45 s, `packages/server/test/inbox` 100 s, AI, evaluation, knowledge and scheduling 58 s, S08's list 41 s, binding, schedule binding, `packages/config/test` and seed 30 s, `tools/checks/test` 12 s; `pnpm kpi:ai --gate` 18 s; migrations twice on both targets with `check:migrations`; `client-role` and `rls-catalog`; `check:licences`; `check:no-crm-code`; `findings.mjs --schema`, `--report`, `--closed TINB4S09`; `owner-docs.mjs`; `e2e-gate.mjs --reviewed`.
- **Not run:** `pnpm kpi:k2 --gate` (stopped for the pause), K3 to K7, the full `pnpm verify`, `pnpm test:e2e`, and the tests `server-admin/test/plans/plans.test.ts`, `server/test/jobs/registry.test.ts`, `server/test/workflows/ai-step*.test.ts` of the new lists.
- **New check commands tried:** the own-tests check and the time-budget check on two files of `packages/knowledge` (pass; a wrong file count fails), the report-line check (fails without a report), the detached full-verify command with a stand-in for `pnpm` (exit 0 copies the report, exit 3 does not).
- The KPI commands had written to `docs/KPI_LOG.md` and `autobuild/kpi.json`; both were put back to HEAD.

## Resumed by order 14 of the board (22 December 2026, 20:27 UTC)
- Models follow `autobuild/COORDINATION.md` section 13 (pull request 121): S01 and S02 are built on opus at high, S05 on sonnet at medium, and every step review runs on opus at high. S10 stays on opus at medium (it runs commands and diagnoses a red suite).
- Fable: the reviews of tenant isolation and permissions run on opus at high, with a row in `FABLE_OWED.TINB4.md` for each. No agent of this track runs on fable during the build.
- The red K1 case of 22 December is `config-conversion.test.ts`, over its 5 s limit under load, no leak seen (chain A, pull request 120, FINDINGS). A K1 gate red on that case alone is run again.
- `ab.mjs` counted the start stopped by the weekly limit as attempt 1 of TINB4S01; no work was done in it.
- After the review of TINB4S01 the briefs of S04 and S07a were corrected (between steps, by the orchestrator): an empty `status` is read as `new`; `pending_values` is cleared with `writing_seq`.
- 23 December: TINB2's branch settles what a key typed by a website visitor may do (`lead-scope.ts`, its DECISIONS lines on TINB4). `TINB4-common.md` now holds these rules for S03 to S09, and says what the closing merge has to join. S04 may use migration 3632 for the member's confirmation.
- 23 December: KINB10 labels corrected (TINB4S06): by the source's own lead status, all 32 cases in; the brief had labelled by route, the builder had left seven cases out.
- 23 December: step TINB4S06b added (chain session A passed on two defects TEVL2 found in the merged reply engine): an emergency after office hours is answered, and the safety sentence comes before the AI disclosure. The source has the first exception; TINB3 left it out. Reviewers of S05 to S11 are told at the top of each brief not to open the builder's report first, because the reviewers of S01 and S04 had.
- 23 December: step TINB4S06c added. The review of TINB4S06 measured KINB10 at 94.3 % (33 of 35, by the source's own lead status), an honest miss. The one repair plan of CHAIN.md: port the source's decision-maker rule, off by default. The 95 % check moved from S06 to S06c (and stays in S10); no label, case or bar changed.
- 23 December: step TINB4S06d added on the order of chain session A: a fixed safety notice and a staff notice when the AI cannot answer (finding F-TINB4-S06b-1).
- 23 December: step TINB4S08b added (the cap on staff notices, and a merge confirmation that names its people), taken out of TINB4S09 so that S09 attacks finished code. S09 asks for 13 attack cases.
- Warning of validate, answered: M3 has five steps without an integrate step, because S06b, S06c and S06d were added during the build; each later brief was corrected after every step, and S09 reviews the seams.
- 23 December: step TINB4S08c added (chain session A): an email's sender may be forged, so merges, assessments and notices trust only a proven one. S09 asks for 14 attack cases.
- 24 December 2026, TINB4S08c: the definition of a proven email sender is the one of `claude/bundle-4-a` at 64dcb4102 (`senderProven`, `inbox_messages.sender_proven`, migration 3618), taken file by file and unchanged; no second definition. Microsoft mailboxes prove nobody yet, so only pairs from Google mailboxes merge without a member.
- 24 December 2026: step TINB4S08d added (chain session A): after S08c a contact form's facts left the lead when the visitor answered with a proven email. The plain facts now stay, marked `unconfirmed`; keys, merges, status, score and the not-a-fit mark stay closed to unproven mail. An unproven mail on a lead that is already verified gives nothing, as in S08c. S09 asks for 15 attack cases. Main is merged between S08c's review and S08d.
- 24 December 2026: TINB4S08d also takes `senderProven` into the message answers (board orders 214 and 219, chain session A), instead of a step of its own: both are additive answers about the same thing with the same review question. Order 213: every path in the protect lists of this plan exists (checked with `git ls-files` on 24 December).
