# TUI02S13d · The first part: acceptance run and documents, and what is not in it

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S13d.md`, with the line `Verify: GitHub` (section 8, "The full verify runs on GitHub").

**The first part of the track lands alone** (order 1264): TUI02S01 to S10 and S13a, without the page "Check access" (`/settings/access-explain`), the list "Who can see this?" and its button on a record, which TUI02S11a and S12c build for a second pull request. The server's two procedures behind them (`access.explain`, `access.viewers`) are in the first part, behind the key `access.explain`, which is off unless granted.

## Outcome

Every promise of the spec that the first part keeps has a reading of the finished code, the documents say what was built, and both say plainly what is not in it. No code is changed: what fails is reported as it is.

## Read

- autobuild/SPEC.md (requirements, KPIs, "Room for the browser tests"); autobuild/steps/TUI02-DESIGN.md (sections 7, 8)
- the reports of TUI02S01 to S10 and S13a to S13c (`Deviations:`, `Left open:`, `Not in this part:`), autobuild/steps/TUI02-CONDITION.md
- docs/ARCHITECTURE.md: "The shell (track TUI01)", the subsections of tracks T12C, T12D, T12F, T12G, and the sentences that call this track's screens not built (`grep -n "not built\|UI_DEFERRED" docs/ARCHITECTURE.md`); docs/HOWTO.md ("Add a role variable", "Add a named action", "Add a feature key"); docs/BUILD_REPORT.md, its last sections; the items of docs/HUMAN_TODO.md that name `org.units`, `access.rules`, `access.explain`, `signin.network` or `audit.log`
- autobuild/CHAIN.md, "A track is finished when"; the header of tools/accept/run.mjs; `grep -hE "^(- )?(Browser seconds|Acts|Viewers page|Left open|Repaired|Join of the merge|First load|NOT FROM BLOCKS):" -A6 autobuild/reports/TUI02S*.md`

## Owns

- docs/KPI_LOG.md (rows), docs/acceptance/suites.json and autobuild/kpi.json (written by the commands), `minPassed` in tools/accept/suites.json only through `--floor --raise`
- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/RUNBOOK.md, docs/HUMAN_TODO.md, docs/BUILD_REPORT.md, docs/THREAT_MODEL.md, docs/BLOCKS.md (each only as below), docs/DECISIONS.md lines of this step

## What to run, one after another, nothing beside them

Items 2 and 3 take longer than a call may: run each detached and wait for it, exactly as section 8 of the design file says ("A command over ten minutes"). The gate runs 2 and 3 again itself and trusts no older entry; your run is for the readings, the tables and the KPI log.

1. The full verify runs on GitHub, on the commit of this step's build; do not start one. Write `Verify: GitHub` and `Verify seconds: GitHub`, each on a line; the session adds the run's id and seconds to the second. A time over the suite's 1,000 s limit with every test green is written as it is; no limit changes.
2. `pnpm accept:run --only test:e2e,test:a11y --strict`, `node tools/accept/run.mjs --floor --raise`, `node tools/accept/run.mjs --floor`
3. `pnpm kpi:k1 --gate` (0 leaks; a time over 240 s alone does not hold the track up: report the full reading), `pnpm kpi:k2 --gate`, `K6_STEP=TUI02S13d pnpm kpi:k6 --gate`, `KPI_STEP=TUI02S13d pnpm exec tsx --tsconfig tsconfig.base.json tools/perf/access-viewers.ts`; put back rows and readings of KPIs this track did not measure (`git diff autobuild/kpi.json`)
   The most the first part may have is main's reading (`MEASURED` in `autobuild/steps/tui02-checks.mjs`, else its `kpi.json`) plus 3 kB, as `tui02-checks.mjs shell 3` works it out; the limit of K6 is 350 kB. Report the reading beside main's own. A first load over 350 kB is `Not met: K6` with both numbers, also when a newer main brought it: no limit and no allowance changes.
4. `pnpm test:pwa`, `node tools/checks/frozen.mjs --reviewed` (in a container with a cut-short history first `git fetch --unshallow origin main`), `node tools/checks/e2e-gate.mjs --reviewed`
5. One row `| <date> | TUI02S13d | <id> | … | … |` in docs/KPI_LOG.md for K1, K2, K6, KU2a, KU2b, KU2c, KU2d, KU2e, KU2f, KU2g: KU2a and KU2b from counting the cases of their test files, KU2d from the budget line of TUI02S13b's gate or a run of your own, KU2c with the words "the pages of the first part", KU2g by its script. Each row says "target met" or "target missed"
6. The documents, last, from the readings above.

## What to write in the documents

Added lines and sections only (`autobuild/CHAIN.md`, rule 4 of "Rules that keep parallel tracks from colliding"); a sentence the first part made false is corrected where it stands. Sentences in the language of the documents: short, no promise that has no test, and no sentence that says a customer can open "Check access" or "Who can see this?".

- ARCHITECTURE: "### Who may see and do what, on screen (track TUI02)": the condition editor and its safety rule, reaches, the unit lookup, the key `access.tags`, the pages with address, key and grant, and which handler file registers the entry of each (`network` in `procedures/signin.ts`, `audit-log` in `procedures/audit.ts`); `access.viewers` and `access.explain` as procedures that no screen calls yet. Correct every sentence that says one of the screens of the first part is not built; one about "Check access" stays true and stays.
- HOWTO: "## Use the condition editor" (props, variables, lookups, the currency of an amount, which only the caller can give, in the money field's `options`, what `incomplete` means, for TUI04; the filter of a saved view, `views-editor/ViewFilter.tsx` of TUI05, is the example that stands); in "Add a role variable" and "Add a named action" what the screens need (a label, `fits`, a catalog name).
- RUNBOOK, under "Network allow-lists (track T12F)": how staff help a company that locked itself out by its network list, now with the page: the two sentences "There is no screen yet" of that section are false then, and a support session removes the list on the page with a reason.
- HUMAN_TODO: 11.T12D-1 and its neighbours now name the keys a plan needs before customers see these screens, and that `access.explain` opens no screen yet; nothing is asked of the owner that he has given.
- THREAT_MODEL: one paragraph per new way to ask (`access.viewers`, the two pages), with the test that proves it.
- BUILD_REPORT: "## Final build, track TUI02, first part" as the last section: what people get, KPIs with target and reading, what is not met, the pictures' folder, which screens are code and why (the `NOT FROM BLOCKS` lines), and a line that begins `Not in this part: ` and names the page "Check access", the list "Who can see this?" and its button on a record, which come with the second pull request.

## Done when

- the commands above ran on the same code, and each result stands in the report with its last lines
- under a line `Requirements:` a table with one row for each of QU02.1 to QU02.12: the id, the test file in backticks that proves it, the result. QU02.7 and QU02.8 say "not in this part" (of QU02.8 the server's half is there); QU02.11 and QU02.12 say for which screens they hold
- under a line `Pictures:` a table lists the files of the first part in autobuild/reports/TUI02-screens/ with one sentence each for the owner's page
- the lines `Room:` (seconds of test:e2e and test:a11y against their limits), `Not met:` ("nothing", or each KPI id, requirement and open finding of the first part that is not met), `Not in it:` (the words of the build report's line), `Checked:` (how each name, path, address and key in the new text was looked up), `Deploy:` (every variable, start-up check and migration; expected: nothing) and `For the chain session:` (the requests of the spec that are still open, and every `NOT FROM BLOCKS` line of the first part with its address, for part 60's list `blocks-first-allow.json`, which is not in main yet) are there
- `node autobuild/steps/tui02-checks.mjs fable TUI02S13c` exits 0: that step was reviewed on fable, or autobuild/FABLE_OWED.md has its line (the track session writes it; say so under `For the chain session:` when it is missing); `node autobuild/steps/tui02-checks.mjs absent` passes
- `test "$(grep '^## ' docs/BUILD_REPORT.md | tail -n 1)" = '## Final build, track TUI02, first part'` and `grep -q '^Not in this part: ' docs/BUILD_REPORT.md`
- `grep -q '^### Who may see and do what, on screen (track TUI02)$' docs/ARCHITECTURE.md && grep -q '^## Use the condition editor$' docs/HOWTO.md`
- `node tools/checks/findings.mjs --report` and `node tools/verify.mjs --only check` exit 0

## Out of scope

- Repairs. A red is written under `Not met:` with the log's lines and its likely cause; the gate judges it, and a repair step follows from its result.
- docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, docs/plan, docs/design, autobuild/UI_DEFERRED.md (the chain session closes its rows); any code; the pull request (the track session, `plan.json`, note "LANDING").

## Working

**When a permission check refuses a command, stop and report it. Do not make the same change by another tool** (order 1256; builder and reviewer).
Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. The shell's registry is in main: how a page gets its address and its entry stands in section 3 of the design file, and no route is written.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").
