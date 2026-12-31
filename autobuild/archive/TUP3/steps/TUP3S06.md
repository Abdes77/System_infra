# TUP3S06 · The whole path in a browser, and KUP10 as a measure

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks for the line `Verify:` in the exact form below. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then detached: `mkdir -p .tmp; setsid nohup bash -c 'echo $$ > .tmp/TUP3S06-verify.pid; s=$SECONDS; pnpm verify > .tmp/TUP3S06-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S06-verify.log' >/dev/null 2>&1 & sleep 2`
2. Wait with one background command (`run_in_background`, `timeout: 7200000`), never in the foreground: `until grep -q '^VERIFY-END' .tmp/TUP3S06-verify.log || ! kill -0 "$(cat .tmp/TUP3S06-verify.pid)" 2>/dev/null; do sleep 20; done; grep '^VERIFY-END' .tmp/TUP3S06-verify.log || echo 'VERIFY-GONE'`. Read the log once, when it has ended (40 to 90 minutes). `VERIFY-GONE` is no result: find out why, and run again.
3. `exit 0`: write the line `Verify: exit 0 in <n> s, covers TUP3S04, TUP3S05 and TUP3S06`, exactly so. Else find the failing test, repair the cause and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the verify once more; red again: `STATUS: BLOCKED` with both logs. Never close over a failing test.
This run is also the whole run of TUP3S04 and TUP3S05, whose reports say it has not run yet. When it is red because of one of them: the smallest repair of the cause, in that step's own files, with a test that was red before; name it in your report on a line `Repaired from <step>:` (file, cause, test). The reviewer reads each such line. A cause that needs more than that: `STATUS: BLOCKED`.

Machine: 4 CPUs, 15 GB. Slow commands that do not depend on each other run at the same time, at most two or three: put all named test files with a database into one `pnpm test` call (vitest shares them out safely) and run lint or tests without a database beside it. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S06.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold, the content on the same line. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

**In place of points 2 and 3 above** (board order 1007): write the whole report first, with the line `Verify: started, not ended`, then start the whole run detached (point 1) as your very last action, and end. Do not wait for it. The session that started you waits, and writes the result into that line; if the run is red, a builder gets it back.

## Outcome

One browser test walks the whole path as a person does. `KUP10` says in about a minute whether an opened page ever holds more than the user may see now, and how long the server takes. The generator and the judge exist (TUP3S04); this step wraps them.

## Read

- autobuild/SPEC.md: "KPIs of this track", "What changes for people using the app"; docs/design/part-47.md section 12, KUP10
- e2e/README.md, e2e/a11y/shared-screens.spec.ts, e2e/a11y/scan.ts, e2e/helpers.ts; tools/e2e/reset.mjs (`workspaceFeatures`); autobuild/CHAIN.md, "Browser suite at its limit"
- packages/server/test/personal/pages-gen.ts and pages-generated.test.ts
- tools/kpi/personal.mjs, tools/kpi/personal/shared.mjs, kup7.mjs, api-child.ts lines 1 to 110, child-io.ts; tools/kpi/test/personal-measures.test.ts

## Owns

- e2e/a11y/own-page.spec.ts (new); tools/e2e/reset.mjs: `personal.pages` for the workspace `globex`, in the line that is there, and its comment
- tools/kpi/personal/kup10.mjs, tools/kpi/personal/pages-child.ts (new); tools/kpi/personal.mjs: two lines of `SOURCE_FILES` (`packages/server/src/assistant/screens.ts`, `packages/server/src/procedures/personal/pages.ts`); cases in tools/kpi/test/personal-measures.test.ts
- autobuild/kpi.json and docs/KPI_LOG.md, written by the measure; docs/DECISIONS.md (`- TUP3S06:`)
- to repair only (gate note): the files of TUP3S04 and TUP3S05

## Interfaces

**The browser test**: exactly **one** test, because the suite is near its limit, which is never raised. As a sales person of globex:
1. through the API (no screen makes a page yet): two pages, the second with a list of companies, a figure over deals and a text with a Markdown link; after a reload both stand behind the role's menu in their order;
2. press the second: the address is `/my/<id>`, the document was not loaded again, list and figure show data, the text has no link; `scan` in both directions of writing, then phone width without a page wider than the window;
3. change a title through the API: the menu follows after a reload; an unknown id shows the not-found view;
4. a colleague signs in: neither page in the menu, the address shows the not-found view.
Then it removes its pages. Names through `unique`. No fixed waiting. The report has `Browser time: <s> s`; above 30 s make it shorter. Taking a right away in the browser is not needed: TUP3S04 proves it.

**KUP10** (`id`, `target`, `measure`, as kup7.mjs):
- target: `right, field or type taken away between saving and opening, 500 generated pages: 0 parts outside present rights; personal.pages.get <= 150 ms at p95`
- `pages-child.ts` calls `rightsWorld({ pages: 500, seed })` with a seed of its own and a timed reader: 500 pages saved through `personal.pages.create` (batches of at most four calls at once, the cap of a tenant), about 70 a round, each read once through `personal.pages.get` after the right went away, and judged by `judgeOpened`.
- **600 timed calls**, one after another, warm, from the request to the last byte: those 500, and 100 of one page with 12 blocks and a record. Two p95: of the 500 and of the 100 (its nearest rank is the 95th value); the greater one counts, so that the many small pages do not hide the full one.
- `kup10Reading(...)` is pure and exported: it throws when too little was looked at (fewer than 500 answers judged, fewer than 300 with something hidden, one of the rounds without any, fewer than 600 timed calls); `pass` only when leaks, hidden sorts, missing and `failures` are 0 **and** the p95 is within 150 ms. `value` is the p95; `detail` names every number. No limit is moved to get a pass.
- The whole measure ends in about a minute. The line `KUP10 seconds: <n>`; far above, find out what costs the time first, then say why.

**Red before** (line `Red before:`): run KUP10 with `cutOwnPage` answering the stored screen, and the browser test with the menu line of shell.tsx taken out; both must fail; put the code back.

## Done when

- `pnpm test tools/kpi/test/personal.test.ts tools/kpi/test/personal-measures.test.ts packages/server/test/personal/pages-generated.test.ts` passes, with cases of `kup10Reading` for a pass, each miss and each "too little"
- `node tools/kpi/personal.mjs --only KUP10 --gate` exits 0 and its row stands in docs/KPI_LOG.md
- `pnpm exec playwright test e2e/a11y/own-page.spec.ts e2e/a11y/shared-screens.spec.ts --trace off` passes (never beside another browser suite: they share ports and the database `erp_e2e`)
- typecheck, then lint, then check pass; the report has `Rule 14:`, `Browser time:`, `KUP10 seconds:` and `Red before:`
- the whole run gave `Verify: exit 0 in <n> s, covers TUP3S04, TUP3S05 and TUP3S06`

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests, together where the gate note allows it. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what you find when it is small, with a test; run typecheck, lint, check, K1 or K2 only when you changed a file they cover (the gate runs them all after you anyway). (5) `autobuild/reports/TUP3S06.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: `cutOwnPage` keeping one hidden column; the judge's leaks left out of `pass`; only the p95 of the small pages; a menu without own pages; the colleague's step without its assertion.
Read each `Repaired from <step>:` line with its test: is it the cause, and the smallest repair?

## Out of scope

- Other product code than such a repair (a fault found: `STATUS: BLOCKED` with the case, or name it for TUP3S07 when the step can still close), other KPIs of the part, the limits of the suites, a second generator or judge.
