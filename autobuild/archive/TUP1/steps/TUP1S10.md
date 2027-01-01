# TUP1S10 · Acceptance and the documents

## Outcome

The documents say what the track built, as the code has it. The whole run and the measures have run once on the merged head and are green. The track can be merged.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once more on the commit of TUP1S10, and the last gate of TUP1S10 asks for it. The measures too are run by the track session, after the review (`measured` reads what they said). **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S10: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md whole; `grep -h '^Interfaces kept:\|^Also changed:\|^Attack rows:' autobuild/reports/TUP1S0?.md autobuild/reports/TUP1S06a.md`; the lines `- TUP1S` of docs/DECISIONS.md
- docs/ARCHITECTURE.md: "The personal layer (track TUP5)" (tone and length) and the paragraph "A member's own layer in the export"; docs/HOWTO.md, "Add a part of the personal layer"
- autobuild/UI_DEFERRED.md, "### Part 47"; docs/HUMAN_TODO.md (its head)
- the code itself for every sentence you write: packages/config/src/personal/, packages/server/src/personal/, packages/server/src/procedures/personal/, packages/runtime/src/personal/

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/HUMAN_TODO.md, autobuild/UI_DEFERRED.md (the two rows of TUP1), autobuild/FINDINGS.md (lines added), docs/DECISIONS.md (`- TUP1S10:` lines)
- docs/KPI_LOG.md, autobuild/kpi.json and docs/acceptance/ (written by the measures)

## Do not change

The `protect` list: you write no product code and no test. What you find wrong there goes on a line `Wrong in the code: <path>: <what>` of your report, and **the reviewer of this step repairs it** with a case, a reason and an `Also changed:` line; so does the reviewer with what the whole run or a measure shows to be the track's fault (the next review try gets the text of the failed check). Nothing here ends as blocked for want of somebody who may repair it. Text of other tracks in shared documents stays as it is; another track writes into the same files: add sections and lines, move nothing.

## Interfaces

1. **docs/ARCHITECTURE.md**, a new section `## Order and hiding over the role (track TUP1)` right after the personal layer's, at most about 80 lines, in simple words: the containers and the three rules; `PERSONAL_LISTS`; `applyPersonalNav`, `applyPersonalPage`, `applyPersonalOps` with its four issues, `reconcileLayout`, `mustStay` and `keepVisible`; `tenant.personal_layouts`, its limits, the lock by `markPersonal`, which takes `gone_since` off; `personal.layout.change`, `personal.layout.undo`, `personal.layout.reset`, `personal.admin.reset`, what each leaves behind; `personalRoot` and who does **not** get the layer (`openablePages`, print, reports, export, actions); what the archive and a restore do with the rows; what is not built (own pages in the menu before TUP3, entries of modules, the editor). Sentences elsewhere that this track made untrue are corrected: "holds nothing yet" of the part `layout`, "nobody yet, TUP1" of `resetUser`, that `gone_since` is taken off by the sweep alone. `grep -n "TUP1\|gone_since\|resetUser" docs/ARCHITECTURE.md docs/HOWTO.md` finds them.
2. **docs/HOWTO.md**: "Let users order one more list of a block" (the line in `PERSONAL_LISTS`, the numbers, the two tests), at most 15 lines.
3. **autobuild/UI_DEFERRED.md**: the two rows `| TUP1 |` **exist**; they are brought up to date, not doubled. "Arrange": hide, move among neighbours, show what is hidden, undo, back to the company's, what must stay shown as fixed, keyboard moves (`@dnd-kit/sortable`, MIT); ready are `personal.layout.change`, `.undo`, `.reset`, `withPersonalLayout` and the reading; missing is that entries of modules in the menu can be arranged. The admin's button: ready is `personal.admin.reset`. No row is added: the first one also says what is owed for the **own home page** (docs/REQUIREMENTS.md section 23 makes it a setting of the user, QU01.3 of the TUI01 spec leaves it to this track, this track's spec puts it out of scope).
4. **docs/HUMAN_TODO.md** only when something needs the owner; else the report says "none". The feature `personal.layout` stays off; switching it on is the chain's plan.
5. `Documents:` lists each file and section; `Requirements:` goes through Q47.101 to Q47.111 with the test that proves each; `Not from the spec:` lists where the code differs from the spec, from the DECISIONS lines. **`Screens owed:`** names the three: "Arrange", the admin's button, the own home page; the chain session places them.
6. **docs/DECISIONS.md**, a `- TUP1S10:` line on the gates: each step has its whole run on GitHub, on the track's draft pull request (board order 1031), read once in the last gate of the next step while that one is built; neighbours that change different files share one (TUP1S04 with TUP1S05, TUP1S09 with TUP1S10; board order 159), and TUP1S06 to TUP1S08, which stand on each other, share the one on TUP1S08's closing commit (board order 1214). Name order 1186 only if a local browser suite was stopped by its time and GitHub's browser jobs stood in. Look the orders up (`node autobuild/coord.mjs orders --chain owner`) before you write their numbers.

Rule 14: link to the section of TUP5 in place of telling it again.

## Done when

- `node autobuild/steps/tup1-checks.mjs docs` and `node autobuild/steps/tup1-checks.mjs owed` pass
- `node autobuild/steps/tup1-checks.mjs surface TUP1S10` and `node autobuild/steps/tup1-checks.mjs surface track` pass; so does `node autobuild/steps/tup1-checks.mjs reviewed --control` with the ids TUP1S01 to TUP1S09, TUP1S06a among them
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` pass
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other); so does `pnpm test packages/api-contract/test/contract.test.ts packages/server/test/assistant/rules.test.ts`, which read docs/ARCHITECTURE.md and docs/HOWTO.md
- The report has `Rule 14:`, `Documents:`, `Requirements:`, `Not from the spec:` and `Screens owed:`
- After the review, from what the track session ran: `node autobuild/steps/tup1-checks.mjs whole TUP1S10 TUP1S10`, `node autobuild/steps/tup1-checks.mjs measured`, and `node autobuild/steps/tup1-checks.mjs readings` with TUP1S10, K1, K2, K3, K5, K6, KUP1, KUP3, KUP4, KUP5 and KUP9

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S10` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: the work is text, so plant false statements in place of faults: change a limit, a name and an issue in the new section and see whether you find each by reading the code; take one word out that `docs` asks for and see the check fail.

Ask: is every sentence true in the code now (open the file for each)? Does the section say who does not get the layer? Does each requirement have a test that exists under that name? Is there a sentence in the documents that the track made untrue and nobody corrected? Correct the text yourself.

## Out of scope

- The merge into `main`, the release, switching the feature on (the chain session). New tests, new measures.
