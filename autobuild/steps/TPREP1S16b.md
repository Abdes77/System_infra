# TPREP1S16b · Acceptance run

## Outcome

The finished track is measured once, on the code as it is committed, with every suite the rules name. You run the whole gate of `pnpm verify` once, in its parts; the gate of the step runs the rest; you repair nothing.

## Read

- `autobuild/steps/TPREP1-common.md`, "Proof, before you write the report"; `autobuild/reports/TPREP1S16.md`

## Owns

- in `docs/BUILD_REPORT.md`, this track's section, every place marked `reading: TPREP1S16b` (none is left): the seconds of the full run; for what the gate measures after you, the words `see docs/KPI_LOG.md, step TPREP1S16b`, for `test:a11y` and K6 `see docs/acceptance/suites.json`, for the browser suite `ran in three parts in the gate of TPREP1S16b (tools/e2e/shard.mjs); its one run is stopped at 2,400 s on this machine`. Never write a number nobody measured
- what the gate's commands write: `docs/KPI_LOG.md`, `autobuild/kpi.json`, `docs/acceptance/suites.json`, `minPassed` of `test:a11y` in `tools/accept/suites.json` (raised, never lowered; that of `test:e2e` stays)

## Do not change

- Everything else. A red command ends the step: `STATUS: BLOCKED`, the command, the end of its output, and whether the same test is red on `origin/main` by what the reports say.

## Interfaces

1. No server of an earlier run lives (ports 3000, 3001). The report has `Main: <what C base prints>`. If `main` was merged after TPREP1S17, say what of this track it touched (`git diff --name-only` of the merge).
2. One full verify, all eleven parts, with `C verify TPREP1S16b` and then `C wait TPREP1S16b` again and again while it exits 3, as point 4 of "Proof" says; you need no `C both`. The gate reads its logs and its reports: green, whole, on the committed code, the test files of this track in it. That it takes longer than 1,000 s is said, never called met.
3. A test of another package red: alone once, then `C verify TPREP1S16b` once more (it runs the red part again), both reported with the log's `Red run: …` lines.
4. **Run no other suite yourself.** The gate prunes and runs each once: K1, K2 beside typecheck, lint and check, then alone, one after another, K4, KPREP1, KPREP11, `test:a11y`, K6, and the browser suite in three parts with the check that adds them up (every listed test passed, none failed, flaky, skipped or left out, at least 217 and this track's own): about two hours.

## Done when

- `node autobuild/steps/tprep1-checks.mjs verified` exits 0
- the report has, each at the start of a line: `Main:`, `Verify: exit 0 in <seconds> s`, `Test tenants: before <n>, after <m>`, `Deploy:`, `Finding for the keeper:` (or `none`), `For the chain session:` (what TPREP2, TPREP4, TPREP6, TWRK1, TRNT3 and T12I must know: the names of the seams, the class `always`, `answer_version`, `small_file_id`, `.reportFile`, the empty `WAITING_JOBS`, `checklist_reports`, the right `export` on a report, the order of locks, the version of an answer), and `test:e2e: not run whole locally, three parts in the gate`
- the reviews owed on Fable stand in `autobuild/FABLE_OWED.md` (`node autobuild/steps/tprep1-checks.mjs fable`); S16 has put them right, so this only confirms it
- no server, browser or background process of yours is left

## Out of scope

- Repairs, merging, the pull request, the board, the closing run of the session after the last merge of main.

## Corrections after the second merge of main (76bcacd23a)

Read in the code on 31 December 2026. Where a line here differs from what stands above, this section wins.

- Old: "at least 217 and this track's own". New: at least 269 (`minPassed` in `tools/accept/suites.json`), and every listed test; `e2e-sum` already takes the larger number.
- `test:a11y`: limit 566 s, main's last run 477.5 s with 69 tests, `minPassed` 67. Over 566 s it is `missed` and the gate is red; the limit cannot be raised (the caps are used up).
- `floor` also judges `test:portal`: main's entry (61 passed) stands in `docs/acceptance/suites.json` and is enough. Do not remove it.
- `For the chain session:` add: after **every** later merge of main, once it is committed, run `node tools/checks/blocks-first.mjs` and set the ceilings to the numbers it names, also when nothing conflicted (HOWTO, "Hand-coded screens: the list and its check"). TBLK12 has to convert the block `checklist_list`, its five panels and `client /settings/checklists`.
