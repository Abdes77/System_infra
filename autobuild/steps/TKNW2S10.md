# TKNW2S10 · Documents: knowledge in AI answers, playbooks, screens for later, port record

## Outcome

The documents describe what TKNW2 built, as added sections and lines only (what other tracks wrote
is not rewritten; `autobuild/CHAIN.md` rule 4, "Shared documents"):

- `docs/ARCHITECTURE.md`: a section "## Knowledge in AI answers and industry playbooks (track
  TKNW2)" after "## Knowledge base (track TKNW)": the facts in the reply prompt (`coreFacts` in the
  business block when `knowledge.core` is on, the read-only tool `look_up_facts` on
  `retrieveKnowledge` with the job's tenant, the guard's added amounts, render version 3); the
  package `@erp/knowledge/playbooks` and its exports (schema moved from TINB3, rules,
  completeness, diff, search ledger, starter, overrides); the tables (tenant `3710`, platform
  `3711`) and `platform_api.knowledge_playbook_published`; the adapter's task
  `knowledge.playbook` (web search through `@ai-sdk/anthropic`, `prepareStep`, `done`; no T13C);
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
  (`usePriceNorms`).
- `docs/BUILD_REPORT.md`: "## Final build, track TKNW2": what was built, the readings of TKNW2S09
  (`autobuild/reports/TKNW2S09.md`), what is not verified (no live model call or live search: the
  `docs/HUMAN_TODO.md` item of TKNW2S05b), the reviews done on Opus with Fable owed, the deviations
  (no T13C; the generation in the staff worker's runner instead of a staff job; the segment from
  `playbook.trade` instead of an override row).
- `autobuild/UI_DEFERRED.md`: a part "### Track TKNW2 (knowledge in AI answers, playbooks), added
  by TKNW2S10" in the shape of TKNW's, with the two rows of the spec's "Screens for later" (staff:
  playbooks by segment, generate, compare versions, edit, publish, `staff.playbooks.*`; tenant:
  the playbook of its segment by section, replace or reset a section, the segment chosen through
  the AI settings' trade, `knowledge.playbook.*`, `inbox.ai.settings.*`) and any further line a step report of the track wrote.
- `THIRD_PARTY.md`: complete; one row per ported file of the track (compare with the files whose
  header or report says "ported" or "port"), no empty cell.
- `docs/DECISIONS.md`: check that the reuse lines of TKNW2S01, S03, S05a, S05, S05b, S06 and S07 exist;
  add a line only for a reuse or port choice a step report names that has none.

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

- `pnpm verify` exits 0
- `grep -q '^## Publish a playbook' docs/HOWTO.md && grep -q '^## Final build, track TKNW2' docs/BUILD_REPORT.md && grep -q '^## Knowledge in AI answers and industry playbooks (track TKNW2)' docs/ARCHITECTURE.md` succeeds
- `test $(grep -c '| TKNW2 | TKNW2S10 |' autobuild/UI_DEFERRED.md) -ge 2` and both `staff.playbooks` and `knowledge.playbook.` appear in `autobuild/UI_DEFERRED.md`
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` exit 0
- `test $(grep -c 'Abdes77/customer-support.*packages/knowledge/src/playbooks' THIRD_PARTY.md) -ge 5` succeeds
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/BUILD_REPORT.md docs/DECISIONS.md` shows 0 deleted lines

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a
minor note is one row in `autobuild/FINDINGS.md` and a line in your report, then go on. A gate
failure whose only cause is `pnpm verify` or `pnpm test:e2e` timing out is a timing near a limit:
one FINDINGS row, the gate is run again, nothing is raised or repaired.

## Out of scope

- Any code; the track's pull request (the closing of the track session).
