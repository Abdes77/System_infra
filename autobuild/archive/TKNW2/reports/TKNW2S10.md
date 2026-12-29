STATUS: DONE

# TKNW2S10 · Documents: architecture, how-to "Publish a playbook", build report, screens for later, port record

Verify: exit 0 in 1724 s

Deploy: a merge runs two additive migrations (tenant `3710_knowledge_playbook_overrides.sql`, platform `3711_knowledge_playbooks.sql`); no new variable and no start-up check (`.env.example` changes comments only); the new feature key `knowledge.playbooks` starts off; the staff procedures `staff.playbooks.*` appear (held by the existing `templates.read` and `templates.write`); the staff worker gains the playbook runner loop, which says it is off without `ANTHROPIC_API_KEY` and `AI_MODEL` (generation also needs both on the admin project); the reply prompt's render version is 3, and a workspace that already has `knowledge.core` now gets its facts in AI replies.

## What was written

- `docs/ARCHITECTURE.md`: "## Knowledge in AI answers and industry playbooks (track TKNW2)", after the TKNW section, with the table of seven procedures.
- `docs/HOWTO.md`: "## Publish a playbook"; item 6 (`playbookFor`) in "Use the knowledge base from a module". Item 5 (`lookUpFactsTool`) was checked against `look-up.ts` and stands.
- `docs/BUILD_REPORT.md`: "## Final build, track TKNW2"; two added rows in "## Suites" (see Deviations).
- `autobuild/UI_DEFERRED.md`: the track's part, two rows.
- `THIRD_PARTY.md`: the row of `playbooks/document.ts` (the checks) now says what F-3710, F-3711 and F-3712 changed. Every ported file of the track has a row (the three ported playbook tests `document`, `diff` and `starter` share one, as before).
- `docs/DECISIONS.md`: unchanged. The order-14 line of TKNW2S01 and the reuse lines of TKNW2S01, S03, S05, S05b, S06 and S07 exist; no step report names a choice without one.

## Done when

1. One full `pnpm verify` (detached, by `tknw2-gate.md`): the line above; `Test Files 1513 passed | 27 skipped (1540)`, `Tests 57813 passed | 49 skipped (57862)`, `verify: ok in 1723.5 s`. It ran on the final content. A first run, started before the two Suites rows, was stopped by me (its own process group) and not counted. No verify or vitest process still runs.
2. The three `grep -q` headings: `headings-ok`.
3. `grep -c '| TKNW2 | TKNW2S10 |' autobuild/UI_DEFERRED.md`: 2; `staff.playbooks` and `knowledge.playbook.` both appear.
4. The `Deploy:` line is above.
5. `node tools/checks/report.mjs --extras` (`report: ok`), `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report`, `pnpm check:licences` (`licences ok: 809 packages`): each exit 0. `node tools/verify.mjs --only check`: exit 0.
6. `grep -c 'Abdes77/customer-support.*packages/knowledge/src/playbooks' THIRD_PARTY.md`: 10.
7. `git diff --numstat HEAD` of the four documents: 30/0, 38/0, 21/0, `DECISIONS.md` unchanged.

## Deviations

- `report.mjs --extras` failed at first: `suite kpi:k1 result should be "fail" as in suites.json` (the reading TKNW2S09's review gate left, a run ended by the time limit) and `no row for suite kpi:ai` (also fails on `origin/main`). I added one row for each above the older `kpi:k1` row of "## Suites", as the three `verify` rows there stand newest first. No row and no reading was changed.
- The browser-suite time "2,103.6 s in the last run" is from `docs/acceptance/suites.json`; `docs/KPI_LOG.md` has no row with it.

## For the closing of the track

- `docs/acceptance/suites.json` still records `kpi:k1` as `fail` (`timedOut`) and `verify` as `fail` (already so on `main`), as TKNW2S09's review noted; an `accept:run --check` would stop on them. A new `kpi:k1` reading would also need its Suites row changed.

Skipped: none. UI deferred: written to `autobuild/UI_DEFERRED.md` by this step.
