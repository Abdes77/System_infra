# TUP1S10 · Acceptance and the documents

## Outcome

The documents say what the track built, as the code has it. The full set of tests and measures has run once on the final tree and is green. The track can be merged.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json: report lines, `surface`, typecheck, lint, check, and the tests under "Done when". **You do not start `pnpm verify` and wait for none**: after your reviewer has finished, the track session starts the full set once, detached (`tup1-checks.mjs verify TUP1S10`: `pnpm verify`, the browser suite, K1, K2, KUP4, KUP5, K3, K5, K6, the bundle and the rehearsal of a restore; it writes autobuild/reports/TUP1S10.verify.md, and started again on the same tree it repeats only what is missing); the gate reads that file. Then nothing may change in the tree until it is over.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Run tests by naming their files, never a whole package. Start independent slow commands side by side in one call (test files of different packages; typecheck beside a test), at most two heavy ones at once. Never two at the same moment that create databases: `pnpm db:setup` and every `node tools/verify.mjs --only ..` do.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S10: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

**For the track session**: merge the current `main` into the branch **before** this step starts, so that the full set judges what is merged; when `main` holds track TUP3, own pages and this track's menu are joined first, in a step of its own. A failure that is not the track's (a test that failed only because the machine was busy) is run alone once, written into the verify file's neighbour, the step's report, and the set is started again; no step is closed over a failing test.

## Read

- autobuild/SPEC.md whole; autobuild/reports/TUP1S*.md (the labels, `Interfaces kept:` above all); the lines `- TUP1S` of docs/DECISIONS.md
- docs/ARCHITECTURE.md: "The personal layer (track TUP5)" (tone and length) and the paragraph "A member's own layer in the export"; docs/HOWTO.md, "Add a part of the personal layer"
- autobuild/UI_DEFERRED.md, "### Part 47"; docs/HUMAN_TODO.md (its head)
- the code itself for every sentence you write: packages/config/src/personal/, packages/server/src/personal/, packages/server/src/procedures/personal/, packages/runtime/src/personal/

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/HUMAN_TODO.md, autobuild/UI_DEFERRED.md (the two rows of TUP1), autobuild/FINDINGS.md (lines added), docs/DECISIONS.md (`- TUP1S10:` lines)
- docs/KPI_LOG.md, autobuild/kpi.json and docs/acceptance/ (written by the measures)

## Do not change

The `protect` list: no product code, no test. What is wrong there is `STATUS: BLOCKED` with the finding. Text of other tracks in shared documents stays as it is; another track writes into the same files: add sections and lines, move nothing.

## Interfaces

1. **docs/ARCHITECTURE.md**, a new section `## Order and hiding over the role (track TUP1)` right after the personal layer's, at most about 80 lines, in simple words: the containers and the three rules; `PERSONAL_LISTS`; `applyPersonalNav`, `applyPersonalPage`, `applyPersonalOps` with its four issues, `reconcileLayout`, `mustStay` and `keepVisible`; `tenant.personal_layouts`, its limits, the lock by `markPersonal`, which takes `gone_since` off; `personal.layout.change`, `personal.layout.undo`, `personal.layout.reset`, `personal.admin.reset`, what each leaves behind; `personalRoot` and who does **not** get the layer (`openablePages`, print, reports, export, actions); what the archive and a restore do with the rows; what is not built (own pages in the menu before TUP3, entries of modules, the editor). Sentences elsewhere that this track made untrue are corrected: "holds nothing yet" of the part `layout`, "nobody yet, TUP1" of `resetUser`, that `gone_since` is taken off by the sweep alone. `grep -n "TUP1\|gone_since\|resetUser" docs/ARCHITECTURE.md docs/HOWTO.md` finds them.
2. **docs/HOWTO.md**: "Let users order one more list of a block" (the line in `PERSONAL_LISTS`, the numbers, the two tests), at most 15 lines.
3. **autobuild/UI_DEFERRED.md**: the two rows `| TUP1 |` **exist**; they are brought up to date, not doubled. "Arrange": hide, move among neighbours, show what is hidden, undo, back to the company's, what must stay shown as fixed, keyboard moves (`@dnd-kit/sortable`, MIT); ready are `personal.layout.change`, `.undo`, `.reset`, `withPersonalLayout` and the reading; missing is that entries of modules in the menu can be arranged. The admin's button: ready is `personal.admin.reset`. (The table's own rule is that a row is added only by an owner's order; the two rows are that order.)
4. **docs/HUMAN_TODO.md** only when something needs the owner; else the report says "none". The feature `personal.layout` stays off; switching it on is the chain's plan.
5. `Documents:` lists each file and section; `Requirements:` goes through Q47.101 to Q47.111 with the test that proves each; `Not from the spec:` lists where the code differs from the spec, from the DECISIONS lines.

Rule 14: link to the section of TUP5 in place of telling it again.

## Done when

- `node autobuild/steps/tup1-checks.mjs docs` and `node autobuild/steps/tup1-checks.mjs owed` pass
- `node autobuild/steps/tup1-checks.mjs surface TUP1S10` and `node autobuild/steps/tup1-checks.mjs surface track` pass; so does `node autobuild/steps/tup1-checks.mjs reviewed --control` with the ids TUP1S01 to TUP1S09
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` pass
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `pnpm test packages/config/test/personal-never-widens.test.ts packages/config/test/personal-follows.test.ts` passes (KUP1, KUP9 on the final tree)
- The report has `Rule 14:`, `Documents:`, `Requirements:` and `Not from the spec:`
- After the review, by the track session: `node autobuild/steps/tup1-checks.mjs whole TUP1S10` and `node autobuild/steps/tup1-checks.mjs readings TUP1S10 K1 K2 K3 K5 K6 KUP4 KUP5` pass

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S10` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: the work is text, so plant false statements in place of faults: change a limit, a name and an issue in the new section and see whether you find each by reading the code; take one word out that `docs` asks for and see the check fail.

Ask: is every sentence true in the code now (open the file for each)? Does the section say who does not get the layer? Does each requirement have a test that exists under that name? Is there a sentence in the documents that the track made untrue and nobody corrected? Correct the text yourself.

## Out of scope

- The merge into `main`, the release, switching the feature on (the chain session). New tests, new measures.
