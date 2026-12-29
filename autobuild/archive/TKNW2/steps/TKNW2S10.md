# TKNW2S10 · Documents: knowledge in AI answers, playbooks, screens for later, port record

## Gate note

The gate does not run `pnpm verify`. It runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
check`, this step's own checks, and looks for `Verify: exit 0 in <n> s` in your report: run one full `pnpm
verify` to its end when everything else is done, by `autobuild/steps/tknw2-gate.md`. A reviewer who changes code
runs the step's tests and the three `--only` commands again. No limit raised, no test loosened or skipped.

## Outcome

The documents describe what TKNW2 built, as added sections and lines only (what other tracks wrote
is not rewritten; `autobuild/CHAIN.md` rule 4, "Shared documents"):

- `docs/ARCHITECTURE.md`: a section "## Knowledge in AI answers and industry playbooks (track
  TKNW2)" after "## Knowledge base (track TKNW)": the facts in the reply prompt (`coreFacts` in the
  business block when `knowledge.core` is on, the guard's added amounts, render version 3); the fact look-up
  of every automation (`packages/server/src/knowledge/look-up.ts`: `lookUpFactsTool` on `retrieveKnowledge`
  with the run's tenant, its options and limits, `factsBlock`; the inbox is its first caller); the
  package `@erp/knowledge/playbooks` and its exports (schema moved from TINB3, rules,
  completeness, diff, search ledger, starter, overrides); the tables (tenant `3710`, platform
  `3711`) and `platform_api.knowledge_playbook_published`; T13C's task
  table with the row `knowledge.playbook` and the provider's web search tool (`adapters/web-search.ts`);
  one generation as one `runModelSteps` call, run by the staff worker's own runner loop
  (`startPlaybookRunner`: claim with a lease longer than the call timeout, a lost lease starts
  again), and why it is neither a staff job nor a part of the fleet tick or the cron route; the
  four staff procedures and three tenant procedures in one table (feature or staff permission,
  grant, input → output); the segment as `tradeSegment` of the inbox setting `playbook.trade`;
  `playbookFor(tenantId, segment)` and how the reply engine uses it.
- `docs/HOWTO.md`: "## Publish a playbook" (spec): grant nothing for staff beyond
  `templates.write`; `staff.playbooks.generate` (needs `ANTHROPIC_API_KEY` and `AI_MODEL` on the
  admin project, else `playbook_search_unavailable`, and the staff worker `pnpm worker:staff`
  running: the cron route does not generate), watch `staff.playbooks.list` until `draft`
  or `failed` with its code, compare with the published version (`diff`), correct with
  `staff.playbooks.edit`, then `staff.playbooks.publish`; what a tenant then does: the feature
  `knowledge.playbooks`, the trade in the AI settings (`playbook.trade`, which names the segment),
  replacing or resetting sections with `knowledge.playbook.override` and `.reset`; what the inbox shows the model and when price norms reach a customer
  (`usePriceNorms`); how it is switched off without a deployment (one tenant `overrides.setFeature`, all
  `plans.setFeature`; the research runner `FLEET_TICKS=off`). In "Use the knowledge base from a module": check the item
  of TKNW2S01 on `lookUpFactsTool` against the code, and add one line on `playbookFor(tenantId, segment)` for any
  automation (the segment is `tradeSegment` of the trade, today the inbox setting `playbook.trade`).
- `docs/BUILD_REPORT.md`: "## Final build, track TKNW2": what was built, the readings of TKNW2S09
  (`autobuild/reports/TKNW2S09.md`), what is not verified (no live model call or live search: the
  `docs/HUMAN_TODO.md` item of TKNW2S05b), the reviews (every step on Opus at high; the whole track on Fable at high, or its row in
  `autobuild/FABLE_OWED.md`), the deviations
  (the generation in the staff worker's runner instead of a staff job; the segment from
  `playbook.trade` instead of an override row).
- `autobuild/UI_DEFERRED.md`: a part "### Track TKNW2 (knowledge in AI answers, playbooks), added
  by TKNW2S10" in the shape of TKNW's, with the two rows of the spec's "Screens for later" (staff:
  playbooks by segment, generate, compare versions, edit, publish, `staff.playbooks.*`; tenant:
  the playbook of its segment by section, replace or reset a section, the segment chosen through
  the AI settings' trade, `knowledge.playbook.*`, `inbox.ai.settings.*`) and any further line a step report of the track wrote.
- `THIRD_PARTY.md`: complete; one row per ported file of the track (compare with the files whose
  header or report says "ported" or "port"), no empty cell.
- `docs/DECISIONS.md`: check that the order-14 line of TKNW2S01 and the reuse lines of TKNW2S01, S03, S05, S05b, S06 and S07 exist;
  add a line only for a reuse or port choice a step report names that has none.

- The step report `autobuild/reports/TKNW2S10.md` holds one line `Deploy:` for the closing message: what a merge does
  to the hosted app, read from `git diff origin/main...HEAD`: every new variable, start-up check and migration.
  Expected: migrations tenant `3710` and platform `3711`; no new variable and no start-up check; the staff worker
  gains a loop that stays off and says so without `ANTHROPIC_API_KEY` and `AI_MODEL`; every new key starts off.

## Carried over from TKNW2S05 (its review)

- The `autobuild/UI_DEFERRED.md` row of the staff screen says that source titles come from web pages and are shown as
  plain text.
- The `THIRD_PARTY.md` row of `packages/knowledge/src/playbooks/document.ts` (the checks) still describes the rules as of
  TKNW2S03: add what the repairs F-3710, F-3711 and F-3712 changed.

## Carried over from TKNW2S09 (its gates and its review)

`docs/BUILD_REPORT.md` takes the readings from `docs/KPI_LOG.md` (rows of TKNW2S09), `autobuild/kpi.json` and
`autobuild/reports/TKNW2S09.review.md`, not from the step's report, which was written before its gates ran. It says plainly:

- **K3**: four readings of the grouped total, 829.7, 819, 1,033.9 and 781.2 ms (target 1,000 ms). The third, in the build gate,
  **missed the target**; the last, in the review gate, met it. List p95 at most 70.1 ms (target 300 ms). Compared with the merge
  base `6befe96f`: medians 855.7 and 821.4 ms, ratio 1.042 (limit 1.05), not worse than `main`. The cause of the one miss was
  not found (TKNW2-09-3). Never only "met".
- **K4**: the last run lost 0 of 5,113 requests. One request was lost in one run of the gates of TKNW2S02 (of 5,109) and one in a
  run of TKNW2S09 (of 5,115); the run after each lost none. The cause is not established (TKNW2-02-1, TKNW2-09-5).
- **K1**: 0 leaks of 2,548 cases, run directly. Under the accept runner the suite was once ended by its 240 s limit before it
  printed a reading; the limit was not raised (TKNW2-09-5).
- **Browser suite**: 190 passed, no new browser test; 2,103.6 s in the last run, over the 2,100 s planning cap of
  `autobuild/CHAIN.md` and under the runner's 2,400 s (TKNW2-09-4).
- The rest from the last readings: K2, K5, K6, K7, KK4, KK5.
- The open notes TKNW2-06-1, TKNW2-07-1 and TKNW2-08-1 to TKNW2-08-4, one line each.

## Read

- `autobuild/SPEC.md`; `autobuild/reports/TKNW2S*.md` (their `Deviations:` and `Skipped:`), `autobuild/reports/TKNW2S09.md` (readings)
- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`: their headings (`grep -n '^## '`) and TKNW's sections as the model (`## Knowledge base (track TKNW)`, `## Use the knowledge base from a module`, `## Final build, track TKNW`)
- `autobuild/UI_DEFERRED.md` lines 295–310 (TKNW's part)
- `packages/knowledge/src/playbooks/index.ts`, `packages/server/src/knowledge/index.ts`, `packages/server-admin/src/playbooks/*.ts` (exports only)

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (end), `THIRD_PARTY.md`, `autobuild/UI_DEFERRED.md`

## Do not change

- Code, tests, tools (`packages/**`, `apps/**`, `tools/**`, `templates/**`, `e2e/**`); every frozen file.

## Done when

- one full `pnpm verify` run exits 0 and the report has its `Verify: exit 0 in <n> s` line (gate note)
- `grep -q '^## Publish a playbook' docs/HOWTO.md && grep -q '^## Final build, track TKNW2' docs/BUILD_REPORT.md && grep -q '^## Knowledge in AI answers and industry playbooks (track TKNW2)' docs/ARCHITECTURE.md` succeeds
- `test $(grep -c '| TKNW2 | TKNW2S10 |' autobuild/UI_DEFERRED.md) -ge 2` and both `staff.playbooks` and `knowledge.playbook.` appear in `autobuild/UI_DEFERRED.md`
- the report has the line `Deploy: …`
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` exit 0
- `test $(grep -c 'Abdes77/customer-support.*packages/knowledge/src/playbooks' THIRD_PARTY.md) -ge 5` succeeds
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/BUILD_REPORT.md docs/DECISIONS.md` shows 0 deleted lines

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a minor
note is one row in `autobuild/FINDINGS.md` (its id carries the track: `TKNW2-<step>-<n>`) and a line in
your report, then go on; nothing is raised or repaired for it.

## Out of scope

- Any code; the track's pull request (the closing of the track session).
