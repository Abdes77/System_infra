# TUP3S08 · Acceptance: documents, readings and the whole runs

## Gate note

This step changes **no product file**: it writes documents and takes readings on the source TUP3S07's review left. Before it starts the orchestrator has pushed that source and opened the track's one draft pull request on it (title "Final build, TUP3: own pages", first line "draft, not for the lane"), so GitHub's run of the same head is under way. You may read that run (`gh api repos/{owner}/{repo}/actions/runs/<id>` and `/jobs`), never push, start or cancel one.

The gate does not run `pnpm verify` or the browser suite (`autobuild/CHAIN_C.md`, difference 8). It takes one of these lines, exactly so:
- `Verify: GitHub run <id>, head <40-character sha>, every job green`: the run named `ci` whose `head_sha` is the pushed head, every job `success` (`migrate` and `deploy` run on `main` only and are `skipped`). The gate also asks that every file changed since that head lies in autobuild/ or docs/ (not docs/contracts), or is a raised `minPassed` in tools/accept/suites.json.
- `Verify: exit 0 in <n> s`: only when GitHub's run cannot be had (cancelled, no run). Then a local one, alone, after everything else: `mkdir -p .tmp; setsid nohup bash -c 'echo $$ > .tmp/TUP3S08-verify.pid; s=$SECONDS; pnpm verify > .tmp/TUP3S08-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S08-verify.log' >/dev/null 2>&1 & sleep 2`

A red job is a red step: read its log, name the test and the cause, `STATUS: BLOCKED`. Product code is repaired in a step of its own, never here. A test that stands in autobuild/FINDINGS.md as known to fail by chance and that this track does not touch: name the line; the orchestrator has the job run again, and only a green one counts.
Wait for anything long with one background command (`run_in_background`, `timeout: 7200000`), whose loop ends when the last line is there **or the process is gone**, and says which: `until grep -q '^<LAST>' <log> || ! kill -0 "$(cat <pid>)" 2>/dev/null; do sleep 20; done; grep '^<LAST>' <log> || echo GONE`. Never in the foreground.
Machine: 4 CPUs, 15 GB. No limit is raised, no test or check is loosened. Report (`autobuild/reports/TUP3S08.md`, RULES.md rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`; labels at the start of a line, no bullet, no bold, content on the same line. No private detail, account name or model name in reports or documents. You never commit or push; nothing you started runs when you finish.

**State on 31 December 2026, in place of what the lines above and point 6 of "Order" say about GitHub's run:** the pull request may be opened later than this step begins, because board order 1031 starts no run while the lane waits for a machine. Do not wait for it and do not start a local whole run. Write the whole report with the line `Verify: started, not ended`; where the browser suite was missed on time, leave its GitHub part as `GitHub run <id>, head <sha>, e2e jobs green` for the session that started you. That session reads GitHub's run and writes the results in, or gives the step back when a job is red.
Under `For the chain session:` also: (a) the points of TUP3S07's report and the three findings of its review; (b) TUP1 took the two `change_log` lines of `packages/server-admin/src/lifecycle/export.ts` as they are, so whoever lands second meets a small conflict in one comment there; (c) `isSeen` in `packages/runtime/src/personal/usePersonal.ts` (TUP1) must know own pages once they are drawn in the menu: whoever lands second does it, with a test.

## Outcome

The documents say what is built, every reading of the track is taken on the source that will be merged, and the whole runs are green on it.

## Read

- docs/ARCHITECTURE.md line 553 (the table list), the paragraph "A member's own layer in the export (part 47)", and "## The personal layer (track TUP5; …)"; docs/THREAT_MODEL.md, the rows of part 47 (`grep -n "part 47\|personal" docs/THREAT_MODEL.md`); docs/HOWTO.md, "Add a part of the personal layer"
- docs/BUILD_REPORT.md, "## Final build, track TUP5" (the form); docs/DECISIONS.md, "## Final build, track TUP3"; docs/KPI_LOG.md, `grep -n "TUP5S\|TUP3S" docs/KPI_LOG.md`
- to compare: packages/server/src/personal/pages.ts, packages/api-contract/src/contract/personal/pages.ts, apps/client/src/views/own-page.tsx, packages/runtime/src/personal/pages.ts, packages/db/migrations/tenant/4730_personal_pages.sql

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/THREAT_MODEL.md, docs/DECISIONS.md, docs/BUILD_REPORT.md, docs/KPI_LOG.md, docs/acceptance/suites.json, tools/accept/suites.json (only `minPassed` upwards, by `--floor --raise`), autobuild/kpi.json

## Order

1. **The browser suite whole, once, first**, detached, while GitHub's run goes on: `pnpm accept:run --only test:e2e --strict` (its limit of 2,400 s stays). Beside it only writing (point 2): no measure, no test, no build.
   - Passed: `Browser suite: exit 0`, then `node tools/accept/run.mjs --floor --raise` and `--floor`.
   - Stopped by its limit with nothing failed: it is **not** repeated and never called a pass. docs/acceptance/suites.json then has `timedOut: true` and a `tail` whose last test number tells how many passed; `.tmp/test-results` holds a folder for each failed test, so it must hold none. The line, exactly: `Browser suite: missed on time after 2,400 s, <n> passed, 0 failed; GitHub run <id>, head <sha>, e2e jobs green` (its jobs `browser`, `second-factor` and `e2e`). The entry stays as the run wrote it.
   - A red test: a red step.
2. **Documents**, compared sentence by sentence with the code. ARCHITECTURE: a section `## Own pages (track TUP3; docs/design/part-47.md)` (table, five procedures with refusals, cutting at each opening, menu and address, what a change leaves behind and its one exception, locks, export, deletion and restore), the table's row, both paragraphs about the archive (they name only `personal_users`: they need `personal_pages`, and the rows `personal` of `tenant.change_log` that name a user, which TUP3S02's review left out), and the sentences of TUP5's section that are no longer true. HOWTO: "Add a part of the personal layer" where it changed (the first real part as the example), and `REMOVALS` with an empty detail. THREAT_MODEL: rows for own pages with their tests. BUILD_REPORT: `## Final build, track TUP3`. autobuild/UI_DEFERRED.md is not touched; a false sentence in its row TUP3 is named under `For the chain session:`.
3. **Readings**, one after another, nothing beside them, after the browser suite ended: `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/kpi/personal.mjs --only KUP10 --gate`, `K4_STEP=TUP3S08 pnpm kpi:k4 --gate`, `K6_STEP=TUP3S08 pnpm kpi:k6 --gate`. No command writes the rows of K1 and K2: `| <date> | TUP3S08 | K1 | 0 leaks (<n> cases, …) | target met; pnpm kpi:k1 --gate, <s> s |`. See that the row of KUP10 has the step TUP3S08 too. `K1 seconds: <n> of 240`. `K3, K5, K7:` why the track cannot move them (no list, total, sign-up or job of theirs changed).
4. `node tools/checks/frozen.mjs --reviewed` (needs the whole history: `git rev-parse --is-shallow-repository`) and `node tools/checks/e2e-gate.mjs --reviewed`: `Frozen files:`. The track changes no frozen clause; when a file of `docs/contracts` or `*/test/contract` changed all the same, its record line stands in docs/DECISIONS.md and the review reads it by name.
5. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive' ':!autobuild/specs/TUP3'` prints nothing: `Deleted files: none`.
6. typecheck, lint, check; then GitHub's run, read once it has ended.

`Deploy: migration 4730_personal_pages (additive); no new variable, no start-up check, no job; personal.pages starts off` (with TUP3S07's migrations, if any). `For the chain session:` repeats TUP3S07's lines that still hold.

**Closing condition.** When a review from TUP3S07 on changes a file outside autobuild/ and docs/ after the whole run, the final head needs a green GitHub run of its own (`verify` and `e2e`) before the track is reported "ready". The orchestrator sees to it.

## Done when

- `pnpm verify` and `pnpm test:e2e` are proven by the lines `Verify:` and `Browser suite:` in one of their exact forms
- docs/KPI_LOG.md has a met reading of TUP3S08 for K1, K2, K4, K6 and KUP10
- `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` pass; `node tools/accept/run.mjs --floor` passes, or names nothing but the `test:e2e` missed on time
- the four documents and the lines in DECISIONS are there, and typecheck, then lint, then check pass
- the report has `K1 seconds:`, `K3, K5, K7:`, `Frozen files:`, `Deleted files:`, `Deploy:` and `For the chain session:`

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run and no browser suite.** Compare each new sentence of the documents with the code it speaks of; correct what is wrong. Read GitHub's run yourself (`gh api`): its head, each job, and that `head_sha` is the head the report names. Compare every number in the report with docs/KPI_LOG.md, autobuild/kpi.json and docs/acceptance/suites.json. Run `pnpm test packages/server/test/personal` and `node tools/verify.mjs --only check`. A fault in product code is not repaired here when a step can do it: name it as a must; if you change a file outside autobuild/ and docs/ all the same, name each path on the line `Changed after the run:`, and the closing condition holds.
`autobuild/reports/TUP3S08.review.md` has the lines `Ran:`, `Planted:` (one false number put into a copy of the report: does the gate's check notice?), `Callers:` (the documents that point to the changed sections), `Read:`, `Changed after the run: none` or the paths, then each finding with its severity.

## Out of scope

- Any product file, test or check; new behaviour; `main`'s merge; the pull request (the orchestrator's).
