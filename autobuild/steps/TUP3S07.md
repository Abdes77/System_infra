# TUP3S07 · Hardening, acceptance and documents; the independent review of the whole track

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks in your report for a line that begins `Verify: exit 0`. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then detached, in one command: `mkdir -p .tmp && rm -f .tmp/TUP3S07-verify.log && setsid nohup bash -c 's=$SECONDS; pnpm verify > .tmp/TUP3S07-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S07-verify.log' >/dev/null 2>&1 &`
2. Do not wait in the foreground. Start one command in the background that ends when the run does: `until grep -q '^VERIFY-END' .tmp/TUP3S07-verify.log; do sleep 20; done; tail -n 1 .tmp/TUP3S07-verify.log`, and read the log once, when it has ended (40 to 90 minutes).
3. `exit 0`: write the line `Verify: exit 0 in <n> s` with its `<n>`. Else find the failing test, repair what this track caused and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the verify once more; red again: `STATUS: BLOCKED` with both logs. Never close over a failing test.

What may stand in for your run, only when the orchestrator says so: GitHub's run on the track's one draft pull request, every job green on the pushed head (`Verify: exit 0 (GitHub run <id>, head <sha>, every job green)`), or one run shared by steps that change different files, on the commit that holds them all (`Verify: exit 0 (shared run with <step>, commit <sha>, <n> s)`).

Machine: 4 CPUs, 15 GB. Split slow commands that do not depend on each other into two or three parts at once, but never **start** two commands at the same moment that make the databases (`pnpm db:setup`, every `tools/verify.mjs --only ...`, tests with a database, `tools/kpi/*`): both create them and one fails. Run typecheck, then start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. Tests are named by file. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S07.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

The track is attacked once more as a whole, every reading is taken on the source as it will be merged, and the documents say what is built. Then an agent that saw nothing of it reviews the whole range: own pages change who may see what.

The orchestrator merged `origin/main` into the branch before this step (`git merge-base --is-ancestor origin/main HEAD`; if not, say so under `For the chain session:` and go on; do not merge yourself).

## Read

- autobuild/SPEC.md whole; docs/design/part-47.md sections 9 and 12; autobuild/CHAIN.md, "A track is finished when"
- the range of the track: `git log --oneline --first-parent origin/main..HEAD`, `git diff origin/main...HEAD --stat`; the reports and reviews TUP3S01 to TUP3S06, their `Deviations:` and open points
- docs/ARCHITECTURE.md line 553 (the table list), 4245 (the export), 16432 on ("The personal layer (track TUP5…)"); docs/THREAT_MODEL.md, the rows of part 47 (`grep -n "part 47\|personal" docs/THREAT_MODEL.md`)
- docs/BUILD_REPORT.md, "## Final build, track TUP5" (the form); autobuild/FABLE_OWED.md lines 1 to 20; docs/KPI_LOG.md, the last five rows
- packages/server/test/personal/attacks.test.ts

## Owns

- repairs in the files the track made, each with a case that was red before; packages/server/test/personal/pages-attacks.test.ts (new)
- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/THREAT_MODEL.md, docs/DECISIONS.md, docs/BUILD_REPORT.md, docs/KPI_LOG.md, docs/acceptance/suites.json, tools/accept/suites.json (only `minPassed` upwards, by `--floor --raise`), autobuild/kpi.json, autobuild/FABLE_OWED.md (one row)

## Order

1. **Hardening** (titles start `own pages attack`): cases 1, 2, 13 and 16 of design section 9 against all five procedures, and what the parts cannot see alone: ids in capitals; a page id of A in B's `config.resolved`; a tree with `__proto__`, 10,000 nodes, a depth of 1,500; a title of control and direction characters; 40 `create` at once with 40 commands (30 pages); `update` against `remove`, and `create` against `forgetPersonal` (no page without its mark, no deadlock); feature, setting and stop off between saving and opening; a left member who comes back; nothing of a page in any log line, audit row, event or error; the open points of the six reviews. Line `Attacks:`.
2. **Documents**, compared sentence by sentence with the code: ARCHITECTURE a section `## Own pages (track TUP3; docs/design/part-47.md)` (table, five procedures with refusals, cutting at each opening, menu and address, what a change leaves behind and the one exception, export and restore), the table's row, and the sentences of TUP5's section that are no longer true ("the four parts are empty", "none yet"); HOWTO: "Add a part of the personal layer" where it changed (the first real part as the example), and `REMOVALS` with an empty detail; THREAT_MODEL: rows for own pages with their tests; BUILD_REPORT `## Final build, track TUP3`, with `Deploy: migration 4730_personal_pages (additive); no new variable, no start-up check, no job; personal.pages starts off`. autobuild/UI_DEFERRED.md row `TUP3` stays: editor, rename, order and remove on the screen are still to come; correct it only when it says something false.
3. **The row in autobuild/FABLE_OWED.md**: `| TUP3 | TUP3S07 | independent review (section 12, permissions) of the whole track: nothing answered without trimScreen, a page that saves, acts and opens nothing, attack cases 1, 2, 13 and 16; done on Opus at high effort | <the commits of the track, first and last> |`.
4. **Readings**, one after another, detached when long, nothing beside them: `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/kpi/personal.mjs --only KUP10 --gate`, `K4_STEP=TUP3S07 pnpm kpi:k4 --gate` (the track adds a migration), `pnpm kpi:k6 --gate` (the shell has new lines). No command writes the rows of K1 and K2: `| <date> | TUP3S07 | K1 | 0 leaks (<n> cases, …) | target met; pnpm kpi:k1 --gate, <s> s |`. `K1 seconds: <n> of 240` (its suite has a limit of 240 s that `main` itself passes at times: write the number, never raise it). `K3, K5, K7:` why the track cannot move them (no list, total, record path or job of theirs changed); else measure.
5. **The browser suite whole**, once: `pnpm accept:run --only test:e2e --strict`, then `node tools/accept/run.mjs --floor --raise` and `--floor`. Line `Browser suite: exit 0 (<n> passed, <s> s)`.
6. `node tools/checks/frozen.mjs --reviewed` (needs the whole history: `git rev-parse --is-shallow-repository`) and `node tools/checks/e2e-gate.mjs --reviewed`: `Frozen files:`. The track changes no frozen clause; when a file of `docs/contracts` or `*/test/contract` changed all the same, its record line stands in docs/DECISIONS.md ("How to change a frozen contract") and the review below reads it by name.
7. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive' ':!autobuild/specs/TUP3'` prints nothing: `Deleted files:`.
8. The full `pnpm verify` of the gate note, last.

Finding `TUP5-F6` (autobuild/FINDINGS.md: `markPersonal` never clears `gone_since`; low) belongs to TUP1, whose repair would change `packages/db/src/personal.ts`. Do not repair it here; the case of a left member who comes back shows whether own pages are touched by it, and what it shows goes under `For the chain session:`.
`For the chain session:` holds what others must know: whether TUP1 or TUP2 is in `main` and what the second to land joins (the menu, the group `personal` in contract, procedures, rules and isolation inputs), for TAS11 and TUP4 the final names, the export decision, or `none`.
When something is red: read its log, run that one test alone once. Green alone: write both runs down and go on. Red again: repair it when it is this track's; else `STATUS: BLOCKED`, or, for a test that stands in autobuild/FINDINGS.md as known to fail by chance and that this track does not touch, name the line and go on.

## Done when

- `pnpm verify` ran to exit 0 on the finished source, and `pnpm test:e2e` through `accept:run` (points 5 and 8)
- docs/KPI_LOG.md has a met reading of TUP3S07 for K1, K2, K4, K6 and KUP10
- `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` and `node tools/accept/run.mjs --floor` pass
- `pnpm test packages/server/test/personal packages/runtime/test/personal apps/client/test/own-page.test.tsx` passes, `own pages attack` with at least 12 cases
- the four documents, the DECISIONS lines and the row in autobuild/FABLE_OWED.md are there
- typecheck, then lint, then check pass
- the report has `Attacks:`, `Browser suite:`, `K1 seconds:`, `K3, K5, K7:`, `Frozen files:`, `Deleted files:`, `Deploy:`, `For the chain session:` and `Verify:`

## For the reviewer: the independent review (docs/REQUIREMENTS.md section 12)

You have not seen this track. Read the **whole range**, `git diff origin/main...HEAD`, every product file whole, not this step alone; form your own list of attacks before you read the reports. The merge waits for your verdict.
- Nothing of a stored page is answered without `trimScreen` on the caller's own context, by any procedure, the start of the app, an export, a restore, a log, an error or the assistant. Every statement goes by the session's user. `markPersonal` is the first write of every change.
- A page cannot save, act or open what the user may not; the browser's part cannot be talked into it by a planted answer.
- Attack cases 1, 2, 13 and 16 with inputs of your own. What does a colleague, an admin with every grant, a support session, a preview, an API key learn? Not even a count.
- Two lines the track decided: `WRITE_ROWS` (may the assistant save a page unasked?) and the version in a removal's audit entry. Give an explicit verdict on each; on the export too.
- Plant at least four faults (`cutOwnPage` bypassed; `ownRows` by tenant alone; the mark set last; the feature check of the menu gone) and one of your own; each must turn a named test red. Put the code back.
- Run the named tests, K1 and K2; never a whole run. Repair small findings with a case each and run typecheck, lint and check after it; a larger one goes back with its case.
`autobuild/reports/TUP3S07.review.md` has the lines `Ran:`, `Planted:`, `Callers:`, `Read:` (each with its content on the line), then every finding with its severity, then `Verdict: approve` or what must change first.

## Out of scope

- New behaviour, an editor, sharing, `main`'s merge, the pull request (the orchestrator's: one draft, title "Final build, TUP3: own pages", first line "draft, not for the lane").
