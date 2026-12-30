# TUP3S06 · The whole path in a browser, and KUP10

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks in your report for a line that begins `Verify: exit 0`. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then detached, in one command: `mkdir -p .tmp && rm -f .tmp/TUP3S06-verify.log && setsid nohup bash -c 's=$SECONDS; pnpm verify > .tmp/TUP3S06-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S06-verify.log' >/dev/null 2>&1 &`
2. Do not wait in the foreground. Start one command in the background that ends when the run does: `until grep -q '^VERIFY-END' .tmp/TUP3S06-verify.log; do sleep 20; done; tail -n 1 .tmp/TUP3S06-verify.log`, and read the log once, when it has ended (40 to 90 minutes).
3. `exit 0`: write the line `Verify: exit 0 in <n> s` with its `<n>`. Else find the failing test, repair what this track caused and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the verify once more; red again: `STATUS: BLOCKED` with both logs. Never close over a failing test.

What may stand in for your run, only when the orchestrator says so: GitHub's run on the track's one draft pull request, every job green on the pushed head (`Verify: exit 0 (GitHub run <id>, head <sha>, every job green)`), or one run shared by steps that change different files, on the commit that holds them all (`Verify: exit 0 (shared run with <step>, commit <sha>, <n> s)`).

Machine: 4 CPUs, 15 GB. Split slow commands that do not depend on each other into two or three parts at once, but never **start** two commands at the same moment that make the databases (`pnpm db:setup`, every `tools/verify.mjs --only ...`, tests with a database, `tools/kpi/*`): both create them and one fails. Run typecheck, then start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. Tests are named by file. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S06.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

One browser test walks the whole path as a person does. `KUP10` says in about a minute whether an opened page ever holds more than the user may see now, and how long the server takes.

## Read

- autobuild/SPEC.md: "KPIs of this track", "What changes for people using the app"; docs/design/part-47.md section 12, KUP10
- e2e/README.md, e2e/a11y/shared-screens.spec.ts, e2e/a11y/scan.ts, e2e/helpers.ts; tools/e2e/reset.mjs (`workspaceFeatures`); autobuild/CHAIN.md, "Browser suite at its limit"
- tools/kpi/personal.mjs, tools/kpi/personal/shared.mjs, kup4.mjs, kup7.mjs, api-child.ts, child-io.ts; tools/kpi/test/personal-measures.test.ts
- packages/server/src/personal/pages.ts (`cutOwnPage`); packages/server/test/personal/pages-generated.test.ts; packages/server/test/assistant/screens-gen.ts (`generateScreens`, `judge`)

## Owns

- e2e/a11y/own-page.spec.ts (new); tools/e2e/reset.mjs: `personal.pages` for the workspace `globex`, in the line that is there, and its comment
- tools/kpi/personal/kup10.mjs, tools/kpi/personal/pages-child.ts (new); tools/kpi/personal.mjs: two lines of `SOURCE_FILES` (`packages/server/src/assistant/screens.ts`, `packages/server/src/procedures/personal/pages.ts`); cases in tools/kpi/test/personal-measures.test.ts
- autobuild/kpi.json and docs/KPI_LOG.md, written by the measure; docs/DECISIONS.md (`- TUP3S06:`)

## Interfaces

**The browser test**: exactly **one** test, because the suite is near its limit, which is never raised. As a sales person of globex:
1. through the API (no screen makes a page yet): two pages, the second with a list of companies and a figure over deals; after a reload both stand behind the role's menu in their order;
2. press the second: the address is `/my/<id>`, the document was not loaded again, list and figure show data; `scan` in both directions of writing, then phone width without a page wider than the window;
3. change a title through the API: the menu follows after a reload; an unknown id shows the not-found view;
4. a colleague signs in: neither page in the menu, the address shows the not-found view.
Then it removes its pages. Names through `unique`. No fixed waiting. The report has `Browser time: <s> s`; above 30 s make it shorter.
Taking a right away in the browser is not needed: TUP3S04 proves it through the API.

**KUP10** (`id`, `target`, `measure`, as kup4.mjs):
- target: `right, field or type taken away between saving and opening, 500 generated pages: 0 parts outside present rights; personal.pages.get <= 150 ms at p95`
- `pages-child.ts`, two commands: `cut` runs `judge` over 500 screens of a seed of its own with `cutOwnPage` and answers the counts, by kind of loss too; `open` makes a workspace, stores 30 pages through `personal.pages.create` (one with 12 blocks, one with a record), and calls `personal.pages.get` through the real `createApp` at least 600 times over them, warm, the time from the request to the last byte.
- `kup10Reading(...)` is pure and exported: it throws when too little was looked at (fewer than 500 screens, fewer than 100 with a hidden type, field or record, fewer than 500 calls); `pass` only when leaks, hidden sorts and differences are 0 **and** p95 is within 150 ms. `value` is the p95; `detail` names every number. The time is that of the server alone, on this machine; no limit is moved to get a pass.
- The whole measure, with its database, ends in about a minute; when it takes much longer, say why.

**Red before** (line `Red before:`): run KUP10 with `cutOwnPage` answering the stored screen, and the browser test with the menu line of shell.tsx taken out; both must fail; put the code back (`git diff --stat` of the product's code is empty).

## Done when

- `pnpm test tools/kpi/test/personal.test.ts tools/kpi/test/personal-measures.test.ts` passes, with cases of `kup10Reading` for a pass, each miss and each "too little"
- `node tools/kpi/personal.mjs --only KUP10 --gate` exits 0 and its row stands in docs/KPI_LOG.md
- `pnpm exec playwright test e2e/a11y/own-page.spec.ts e2e/a11y/shared-screens.spec.ts --trace off` passes (never beside another browser suite: they share ports and the database `erp_e2e`)
- typecheck, then lint, then check pass; the report has `Rule 14:`, `Browser time:`, `Red before:` and `Verify:`

## For the reviewer

You did not see the work. A review that ran nothing is done again. (1) Run the commands under "Done when", except the full verify: a reviewer never runs a whole run. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) `autobuild/reports/TUP3S06.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`. (5) Repair what you find when it is small, run the named tests of what you touched, and say so; else first line of the verdict: what must change.
Faults: `cutOwnPage` keeping one hidden column; the judge's leaks left out of `pass`; the p95 over the slowest page dropped; a menu without own pages; the colleague's step without its assertion.

## Out of scope

- Product code (a fault found: `STATUS: BLOCKED` with the case, or name it for TUP3S07 when the step can still close), other KPIs of the part, the limits of the suites.
