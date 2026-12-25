# TUP5S09b · Acceptance, second half: the documents

## Gate note

This step changes documents only, so there is no new full verify: the gate runs `node autobuild/steps/tup5-checks.mjs verified TUP5S09a --docs`, which holds the full run of TUP5S09a to the source as it is, lets nothing but `docs/**/*.md` differ and runs the tests that read documents. Then it runs `node tools/verify.mjs --only check`, `docs`, `numbers`, `surface` and `reviewed TUP5S09b`.
When `.tmp/TUP5S09a-verify.log` is gone (a new machine), run it once more, alone: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S09a >/dev/null 2>&1 &`, and wait for its last line `exit 0 in <n> s, tree <hash>`. Start the local database first: `pg_ctlcluster 16 main start`.
Report labels stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.

## Outcome

The documents say what was built and how the next track adds its part, each number with its date; the chain session has all it needs for the "ready" message.

## Read

- autobuild/SPEC.md: "KPIs of this track", "What changes for people using the app", "Decisions taken by default", "Screens for later"; autobuild/reports/TUP5S09a.md whole; of the other reports only `grep -n "For the chain session:" -A8 autobuild/reports/TUP5S*.md`
- `awk '/^## Final build, track TUP5/{p=1} p' docs/DECISIONS.md` (never the whole file); docs/BUILD_REPORT.md: `## Final build, track T14N` (the form); docs/ARCHITECTURE.md: its last section (the form)
- `grep "| TUP5S09a |" docs/KPI_LOG.md`, the entry `test:e2e` of docs/acceptance/suites.json; the code, for each sentence you write about it

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md: added sections and lines, no line of another track changed (`surface` refuses it); autobuild/reports/TUP5S09b.md

## Do not change

The `protect` list: no code, no test, no tool, no reading. When the code does not do what a document should say, write what the code does and name it under `For the chain session:`. autobuild/UI_DEFERRED.md is not touched: TUP5S10 corrected its row.

## Interfaces

- **docs/ARCHITECTURE.md**, new last section `## The personal layer (track TUP5; docs/design/part-47.md)`: whose rows (`PersonalUser`, `ownRows`, `ownColumns`, makers.ts with each maker and its reason, the statements that do not go by one user); `tenant.personal_users` and `markPersonal`; `personalCaller`, `personalReader`, the codes in a table; the answer (`loadPersonal`,
  `loadOwn`, `PERSONAL_PARTS`, when `personal` is absent, statements); the switches (settings, `offFor`, `keepVisible`, `platform.personal_switch`, times); how an open browser follows; `hiddenFromTenant` and the two readers; `personal.sweep` (started by its schedule only) with `forgetPersonal` and `forgetPersonalIn`; the check `personal-tables` and what it cannot see. It names the two screens of TUP5S10 (`/settings/personal`, the staff's `/personal-switch`) and says that people using the app see nothing yet.
- **docs/HOWTO.md**, new section `## Add a part of the personal layer`, for TUP1 to TUP4: the table with its owner column and lists (and `MOVE_POLICIES` once TS6D is in `main`), the part's file under packages/server/src/personal/parts/, `personalCaller` as the first line of a handler, what a change leaves behind (`personal.changed`), rows in
  `packages/server/test/personal/rows/<track id>.ts`, `markPersonal` as the first write of every change that writes a row, the one line of the check's map for a new maker, no webhook topic `personal.*`, `afterEach(() => usePersonalSwitch(null))` in tests, `forget` with its two counts, `sweep` with `commit`, `until` and `{ again: true }`, a measure in tools/kpi/personal/, and that `personal.sweep` is never started by `enqueueJob` where a kill or a repeat is tested.
- **docs/BUILD_REPORT.md**, last section `## Final build, track TUP5`: what the track adds and that nothing changes for people; a table of the steps; a table `| KPI | Target | Reading | Date |` with a row each for KUP3, KUP4, KUP7, KUP8, KUP13, QUIET, K1, K2: the reading and the date are those of the KPI's last row in docs/KPI_LOG.md, copied word for word (`numbers` compares them), and a row
  for the browser suite from docs/acceptance/suites.json (passed, seconds, date). Then the two frozen clauses with their review; the review done on Opus in place of Fable (`autobuild/FABLE_OWED.md`); the two screens (TUP5S10) and what stays deferred (autobuild/UI_DEFERRED.md, row TUP5); the `Deploy:` line of your report, word for word, on a line of its own; `Not verified:` with what no test here can show.
- **docs/DECISIONS.md**: a `- TUP5S09b:` line for each settled detail that no line holds yet; among them the defaults of the spec ("One policy by tenant and the wall by user in code", "30 days before anything lost is deleted", "An admin never sees whether a colleague has a personal layer"), and the corrections of the spec: 400 ids in `offFor` (Q47.7), 12 s a run (Q47.9), no entry in `MOVE_POLICIES`, the stored keys `keep_visible` and `off_for`.
- docs/HUMAN_TODO.md and docs/OPEN_QUESTIONS.md get nothing; C47-6 stands there already (check it, and say so).

The report holds, each at the start of a line: `Deploy:` (the migrations 4700 tenant and 4701 platform, additive; no variable; no online step; the job `personal.sweep` starts by itself and finds nothing), `Settled details:` and `For the chain session:` with at least: the names other tracks build on; the two screens of TUP5S10 with its sentence for TUI19, word for word (`grep -n "when TUI19 is in main" autobuild/reports/TUP5S10.md`); the look on Fable that is
owed; `personal.*` keys are in no plan and staff switch them on per tenant once TUP1 is in; C47-6; every number above its limit that TUP5S09a names.

## Done when

- `node autobuild/steps/tup5-checks.mjs docs` passes
- `node autobuild/steps/tup5-checks.mjs numbers KUP3 KUP4 KUP7 KUP8 KUP13 QUIET K1 K2` passes
- `node autobuild/steps/tup5-checks.mjs verified TUP5S09a --docs` and `node tools/verify.mjs --only check` pass
- `node autobuild/steps/tup5-checks.mjs reviewed --control TUP5S09` passes; when it does not, the independent review of the track is missing: `STATUS: BLOCKED`
- `node autobuild/steps/tup5-checks.mjs lines TUP5S09b 'Deploy:' 'Settled details:' 'For the chain session:'` and `... surface` pass

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. Compare each sentence of the four documents with the code (open the function it speaks of) and each number with docs/KPI_LOG.md, autobuild/kpi.json and docs/acceptance/suites.json; correct what is wrong. Follow the HOWTO section as TUP1 would: does every name, path and signature in it exist?
Run every command under "Done when" after your last change. Your report has, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (a wrong number in the table of docs/BUILD_REPORT.md and a missing name in the ARCHITECTURE section, and that `numbers` and `docs` went red; restored), `Callers:` (each export the documents name, with
the file that has it), `Read:` (the files read whole) and `Numbers:` (each number with its source).

## Out of scope

- Repairs, new readings, the merge of `main`, the pull request, the archive: the track session and the chain session.

## After the second merge of main (25 December 2026, commit cb441ab8a; this wins over the text above)

docs/HOWTO.md and docs/ARCHITECTURE.md grew by the merge: read their last sections again for the form. C47-6 is still open in docs/OPEN_QUESTIONS.md.

## After the third merge of main (25 December 2026, commit 117915a5c; this wins over the text above)

docs/HOWTO.md has a new rule for restored tables: a whole-number column `version` outside the key is taken as a save counter and renumbered by a restore; such a table goes into `VERSIONED` (packages/server-admin/test/restore/swap-support.ts), and into `REMOVALS` (packages/server-admin/src/restore/versions.ts) when its rows are deleted for good. "Add a part of the personal layer" says so for TUP1 to TUP4, and that no other column may be called `version`. `EMPTY_FORMS` and `HARMLESS_KEYS` in the same file are for tables with a fixed key and a version. For the form read the last sections: HOWTO "Add a kind of document", ARCHITECTURE "Inbox, conversation and meetings screens (track TUI17)", BUILD_REPORT "Final build, track TUI17". The findings TUP5-F1 and TUP5-F2 stand in autobuild/FINDINGS.md: name them, do not repeat them.
