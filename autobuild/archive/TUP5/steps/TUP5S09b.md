# TUP5S09b · Acceptance, second half: the documents

## Gate note

This step changes documents only, so there is no new full verify: the gate runs `node autobuild/steps/tup5-checks.mjs verified TUP5S09a --docs`, which holds the full run of TUP5S09a to the source as it is, lets nothing but `docs/**/*.md` differ and runs the tests that read documents. Then it runs `node tools/verify.mjs --only check`, `docs`, `numbers`, `surface` and `reviewed TUP5S09b`.
When `.tmp/TUP5S09a-verify.log` is gone (a new machine), run it once more, alone: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S09a >/dev/null 2>&1 &`, and wait for its last line `exit 0 in <n> s, tree <hash>`. Start the local database first: `pg_ctlcluster 16 main start`.
Report labels stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.

## Outcome

The documents say what was built and how the next track adds its part, each number with its date; the chain session has all it needs for the "ready" message.

## Read

- autobuild/SPEC.md: "KPIs of this track", "What changes for people using the app", "Decisions taken by default", "Screens for later"; autobuild/reports/TUP5S09a.md whole; of the other reports only `grep -n "For the chain session:" -A8 autobuild/reports/TUP5S*.md`
- `awk '/^## /{p=/^## Final build, track TUP5/} p' docs/DECISIONS.md` (never the whole file); docs/BUILD_REPORT.md: `## Final build, track T14N` (the form); docs/ARCHITECTURE.md: its last section (the form)
- `grep "| TUP5S09a |" docs/KPI_LOG.md`, the entry `test:e2e` of docs/acceptance/suites.json; the code, for each sentence you write about it

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md: added sections and lines, no line of another track changed (`surface` refuses it); autobuild/reports/TUP5S09b.md

## Do not change

The `protect` list: no code, no test, no tool, no reading. When the code does not do what a document should say, write what the code does and name it under `For the chain session:`. autobuild/UI_DEFERRED.md is not touched: TUP5S10 corrected its row.

## Interfaces

- **docs/ARCHITECTURE.md**, new last section `## The personal layer (track TUP5; docs/design/part-47.md)`: whose rows (`PersonalUser`, `ownRows`, `ownColumns`, makers.ts with each maker and its reason, the statements that do not go by one user); `tenant.personal_users` and `markPersonal`; `personalCaller`, `personalReader`, the codes in a table; the answer (`loadPersonal`,
  `loadOwn`, `PERSONAL_PARTS`, when `personal` is absent, statements); the switches (settings, `offFor`, `keepVisible`, `platform.personal_switch`, times); how an open browser follows; `hiddenFromTenant` and the two readers; `personal.sweep` (started by its schedule only) with `forgetPersonal` and `forgetPersonalIn`; the check `personal-tables` and what it cannot see. It names the two screens of TUP5S10 (`/settings/personal`, the staff's `/personal-switch`) and says that people using the app see nothing yet.
- **docs/HOWTO.md**, new section `## Add a part of the personal layer`, for TUP1 to TUP4: the table with its owner column and lists (and `MOVE_POLICIES` once TS6D is in `main`), the part's file under packages/server/src/personal/parts/, `personalCaller` as the first line of a handler, what a change leaves behind (the audit action `personal.changed`; the batches of the sweep and of an erasure send the event `personal.swept`, packages/server/src/personal/batch.ts), rows in
  `packages/server/test/personal/rows/<track id>.ts`, `markPersonal` as the first write of every change that writes a row, the one line of the check's map for a new maker, no webhook topic `personal.*`, `afterEach(() => usePersonalSwitch(null))` in tests, `forget` with its two counts, `sweep` with `commit`, `until` and `{ again: true }`, a measure in tools/kpi/personal/, and that `personal.sweep` is never started by `enqueueJob` where a kill or a repeat is tested.
- **docs/BUILD_REPORT.md**, last section `## Final build, track TUP5`: what the track adds and that nothing changes for people; a table of the steps; a table `| KPI | Target | Reading | Date |` with a row each for KUP3, KUP4, KUP7, KUP8, KUP13, QUIET, K1, K2: the reading and the date are those of the KPI's last row in docs/KPI_LOG.md, copied word for word (`numbers` compares them), and a row
  for the browser suite from docs/acceptance/suites.json (passed, seconds, date). Then the two frozen clauses with their review; the independent review, done on Fable at high in TUP5S09, with the sentence "nothing is owed: `autobuild/FABLE_OWED.md` has no row of this track" (`docs` looks for the name of that file); the two screens (TUP5S10) and what stays deferred (autobuild/UI_DEFERRED.md, row TUP5); the `Deploy:` line of your report, word for word, on a line of its own; `Not verified:` with what no test here can show.
- **docs/DECISIONS.md**: a `- TUP5S09b:` line for each settled detail that no line holds yet; among them the defaults of the spec ("One policy by tenant and the wall by user in code", "30 days before anything lost is deleted", "An admin never sees whether a colleague has a personal layer"). The corrections of the spec have their lines and are not written again: 400 ids in `offFor` and no entry in `MOVE_POLICIES` (TUP5S02), the stored keys `keep_visible` and `off_for` (TUP5S03), 12 s a run (TUP5S07).
- docs/HUMAN_TODO.md and docs/OPEN_QUESTIONS.md get nothing; C47-6 stands in docs/OPEN_QUESTIONS.md already, and only there (check it, and say so).

The report holds, each at the start of a line: `Deploy:` (the migrations 4700 tenant and 4701 platform, additive; no variable; no online step; the job `personal.sweep` starts by itself and finds nothing), `Settled details:` and `For the chain session:` with at least: the names other tracks build on; the two screens of TUP5S10 with its sentence for TUI19, word for word (`grep -n "when TUI19 is in main" autobuild/reports/TUP5S10.md`);
`personal.*` keys are in no plan and staff switch them on per tenant once TUP1 is in; C47-6; every number above its limit that TUP5S09a names.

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

docs/HOWTO.md has a new rule for restored tables: a whole-number column `version` outside the key is taken as a save counter and renumbered by a restore; such a table goes into `VERSIONED` (packages/server-admin/test/restore/swap-support.ts), and into `REMOVALS` (packages/server-admin/src/restore/versions.ts) when its rows are deleted for good. "Add a part of the personal layer" says so for TUP1 to TUP4, and that no other column may be called `version`. `EMPTY_FORMS` and `HARMLESS_KEYS` in the same file are for tables with a fixed key and a version. For the form read the last sections (named below). The findings TUP5-F1 and TUP5-F2 stand in autobuild/FINDINGS.md: name them, do not repeat them.

## After the fourth merge of main (25 December 2026, commit 2b04f9a59, `main` 1d977f9e2b; this wins over the text above)

The last sections, for the form: HOWTO "Add a settings page with a form drawer (track TUI06)", ARCHITECTURE "Setting up the company and bringing data in (track TUI06)", BUILD_REPORT "Final build, track TUI06". The table of the steps names the review of this merge too (`autobuild/reports/TUP5M4.review.md`). The frozen clauses are docs/contracts/configuration.md §5.14 and docs/contracts/permissions.md §5.8.

## After the fifth merge of main (wins over the text above)

`main` d6a2ca746 was merged as 44252030f before TUP5S10a. For the form, `grep -n "^## " <file> | tail -n 2` names the last sections of docs/ARCHITECTURE.md, docs/HOWTO.md and docs/BUILD_REPORT.md; this track's sections go to the end.

- **ARCHITECTURE**: where it speaks of the switches and of how an open browser follows, it says that `me.get` tells the features without what staff stopped, that the entries of the shell are judged by the same told list (`shellOf`), so a stopped part leaves no entry, and that the locks go on reading the context. The company's page is a file of apps/client/src/screens/ with an entry in procedures/settings.ts; the shell itself is described in "The shell (track TUI01)": point there, do not repeat it. `personal_users` goes back with a restore.
- **HOWTO, "Add a part of the personal layer"**: a part with a screen registers its entry with its own `personal.*` key, and `needs` for a second feature it cannot do without (part 1 of "Add a screen to the shell"); a test shows that the stop leaves no trace of it. A screen takes `ownWork()` once, as it opens, and sends and keeps everything through it, and why (docs/DECISIONS.md, K10R1).
- **BUILD_REPORT**: the table of the steps has TUP5S10a, and names the review of the fifth merge (autobuild/reports/TUP5S10a.review.md) beside that of the fourth. K1's row says 138 tables. Of the frozen clauses: configuration.md has a record line `merge of:` after this merge, because `main` and the track both changed it; the clause of the track is the same.
- **`For the chain session:`** also names the limit TUP5S10a wrote down (a click before this tab has read `me` again goes out with the next person's session, on every page of `main`), and, when it was changed, the number KUP4 compares with.

## After the sixth merge of main (wins over the text above)

`main` 44bf6a0d12 was merged as 51eb6b3d66 after TUP5S10a (dca920f55). For the form, `grep -n "^## " <file> | tail -n 2` names the last sections; this track's go to the end.

- **ARCHITECTURE**: the sweep goes on for an account that does not pay (`account: 'records'`). The section on the export has a paragraph of the merge, "A member's own layer in the export (part 47)": point there, and correct it when TUP5S09 decided more (its report, `Findings:`). The tenant's row of an undone restore leaves out `outbox.reopened`, beside the counts of the `personal_*` tables.
- **HOWTO, "Add a part of the personal layer"**, for TUP1 to TUP4: a job names its `account`; a new table `personal_*` is decided for the export: in `UNEXPORTED_PERSONAL_TABLES` (packages/db/src/tenant-tables.ts), or named column by column in `TENANT_COLUMNS` (then the check `personal-tables` needs export-columns.ts among its `NAMING_FILES`). A member's own fields are in the full export by default (docs/REQUIREMENTS.md section 21, C47-4), and the screen that makes one says so.
- **BUILD_REPORT**: K1's row says 141 tables. The review of this merge is TUP5S09's (`Merge read:` in autobuild/reports/TUP5S09.review.md). The independent review was done **on Opus at high**, not on Fable: instead of "nothing is owed" write that a second look on Fable is owed, with the row of autobuild/FABLE_OWED.md.
- **`For the chain session:`** also names that `main`'s own measures which sign members in without `NODE_ENV=test` (tools/kpi/limits-child.ts, feed-run.ts, billing-worker.ts) may meet the 429 TUP5S10a met (its report; not checked), what the export still holds of a member's own changes and what TUP2 has to decide, both as TUP5S09 left them, and the row in autobuild/FABLE_OWED.md.

## After the merges of 29 and 30 December 2026 (wins over the text above)

`main` was merged five times more: 5067f0a71 (ea1307453f, report TUP5M5.md), 6e466b920 (bc32cd4bb5, TUP5M6.md), 29de9b5ee (a1f0b6325f, TUP5M7.md), 13d894911 (f227c0281a) and 79c123d8e2 (032170712a), the last two settled by the track session (records and lists of feature keys).

- **The independent review of the track ran on Fable at high** (TUP5S09, "Builder and reviewer: Fable" in its report); its repairs were reviewed on Opus. Nothing is owed: the sentence of the first text stands ("nothing is owed: `autobuild/FABLE_OWED.md` has no row of this track"), and what the section of the sixth merge says of Opus and of a row does not hold.
- **BUILD_REPORT**: the table of the steps has TUP5S09c (the restore rehearsal). K1's row says 158 tables, as docs/KPI_LOG.md has it. The review of the merge ea1307453f is in autobuild/reports/TUP5S09.review.md; that of the later ones is this step's review (below).
- **The clause of the personal layer in docs/contracts/permissions.md is 5.9 now** (it was 5.8; `main` took that number). Name 5.9 everywhere.
- **ARCHITECTURE and `For the chain session:`**: a screen shared by link (`assistant.share`, `main`) reads the published configuration only, never the personal layer; when a personal page can be shared (TUP3, TUP4), the two together must be attacked. Findings TUP5-F7 to TUP5-F10 stand in autobuild/FINDINGS.md: name what is open. K1 and K2 over their time limits as TUP5S09a names them.
- `numbers`, `docs` and `surface` hold as before; for the form read the last sections again.

**For the reviewer, besides the documents:** no agent that did not see the work has read the merges after ea1307453f. Read them: `git show --remerge-diff bc32cd4bb5 -- packages apps tools docs/contracts`, the same for a1f0b6325f, f227c0281a and 032170712a, with the uncertain places at the end of TUP5M6.md and TUP5M7.md: is a line of the track's wall or of `main` lost, does the clause 5.9 say word for word what 5.8 said, are the record lines in docs/DECISIONS.md true? Then look once, by trying and not only by reading, whether a screen shared by link shows anything of the sharer's personal layer. Your report has a line `Merge read:` with the commits and the verdict. Do not run a full verify.
