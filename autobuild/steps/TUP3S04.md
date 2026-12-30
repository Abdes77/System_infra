# TUP3S04 · Opening an own page: cut to the rights of the moment

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks in your report for a line that begins `Verify: exit 0`. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then detached, in one command: `mkdir -p .tmp && rm -f .tmp/TUP3S04-verify.log && setsid nohup bash -c 's=$SECONDS; pnpm verify > .tmp/TUP3S04-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S04-verify.log' >/dev/null 2>&1 &`
2. Do not wait in the foreground. Start one command in the background that ends when the run does: `until grep -q '^VERIFY-END' .tmp/TUP3S04-verify.log; do sleep 20; done; tail -n 1 .tmp/TUP3S04-verify.log`, and read the log once, when it has ended (40 to 90 minutes).
3. `exit 0`: write the line `Verify: exit 0 in <n> s` with its `<n>`. Else find the failing test, repair what this track caused and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the verify once more; red again: `STATUS: BLOCKED` with both logs. Never close over a failing test.

What may stand in for your run, only when the orchestrator says so: GitHub's run on the track's one draft pull request, every job green on the pushed head (`Verify: exit 0 (GitHub run <id>, head <sha>, every job green)`), or one run shared by steps that change different files, on the commit that holds them all (`Verify: exit 0 (shared run with <step>, commit <sha>, <n> s)`).

Machine: 4 CPUs, 15 GB. Split slow commands that do not depend on each other into two or three parts at once, but never **start** two commands at the same moment that make the databases (`pnpm db:setup`, every `tools/verify.mjs --only ...`, tests with a database, `tools/kpi/*`): both create them and one fails. Run typecheck, then start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. Tests are named by file. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S04.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

`personal.pages.get` answers the owner's page as it may be seen now: a part whose right, field, type or record went away since it was saved is gone, and comes back with the right. No stored screen leaves the server another way.

## Read

- autobuild/SPEC.md: Q47.303, Q47.304, "Independent review"; docs/design/part-47.md section 9, rows 1, 2 and 16
- packages/server/src/personal/pages.ts, packages/server/src/procedures/personal/pages.ts, packages/api-contract/src/contract/personal/pages.ts (TUP3S02, TUP3S03)
- packages/server/src/assistant/screens.ts line 800 on (`trimScreen`), packages/server/src/procedures/screens.ts, packages/server/src/share/open.ts (how a stored screen is opened), packages/api-contract/src/contract/screens.ts
- packages/server/test/assistant/screens-gen.ts (`generateScreens`, `judge`), packages/server/test/assistant/screens.test.ts line 1990 on (`generated screens`, `the judge notices`), packages/server/test/assistant/screens-support.ts (`contextOf`)
- packages/server/test/assistant/screens-procedure.test.ts line 240 on (a role changed between two calls)
- packages/server/test/personal/matrix.test.ts (`matrix support session: reads what the member reads`), rows/tup3.ts

## Owns

- packages/server/src/personal/pages.ts (`openOwnPage`, `cutOwnPage`), the procedure `get` in the two files `personal/pages.ts`, its row in packages/server/src/assistant/rules/personal.ts with its title in both `en.json` catalogs and `pnpm i18n:test-language`
- packages/server/test/personal/pages-open.test.ts, pages-generated.test.ts (new); rows in rows/tup3.ts and packages/server/test/isolation-inputs/personal.ts; docs/DECISIONS.md (`- TUP3S04:`)

## Interfaces (final: TUP3S05, TUP3S06 and TUP4 rely on them)

- `personal.pages.get({ id }) → { title, screen, removed, version }`, feature `personal.pages`, effect `read`; `screen` is `screenSchema.nullable()`, `removed` a whole number from 0.
- First line `personalCaller(context, 'read', 'pages')`. The user is only ever the one `personalCaller` answers; no input names a user. Every statement on the table stands in `packages/server/src/personal/` and takes `ownRows(table, who)` or `ownColumns(table, who)` of `@erp/db` in a hole (their parameters are `$1`, `$2`); the check `personal-tables` refuses anything else (a variable named `personalPages` counts as the table too), and any mention of the table outside that folder, the lists of `packages/db`, the migration and `tools/kpi/personal/`.
- `cutOwnPage(ctx: ScreenContext, screen: unknown): Promise<{ screen: ScreenDoc | null; removed: number }>`: `trimScreen` without `dropText` (the texts are the user's own) on the caller's own context, at **each** call: nothing of an answer is kept between two requests. It is exported because the generated test and the KPI judge exactly this function; `get` uses it and nothing else.
- A stored value that is no screen any more (damaged, an older form): `screen: null`, `removed: 1`, no error text, one log line that names the tenant and the error's name only.
- The stored row is not changed by a reading (`updated_at`, `version`, `screen` compared before and after). `title` always comes, also with `screen: null`. The answer never says what was cut.
- Unknown, removed, a colleague's and another tenant's id: the same plain `NOT_FOUND`. In a support session the member's page is answered; under a preview `FORBIDDEN` (`personalCaller` does both).
- `trimScreen` makes new block ids at every call. The matrix compares two answers of `get` byte for byte, so the row's `seed` stores a page of which the owner may see nothing now (written through the store function with a record type that does not exist): both answers are `screen: null` and equal, `control` goes by title and `removed`. A whole page in a support session gets its own case in pages-open.test.ts, compared without ids (`withoutMade`). matrix.test.ts is not edited.
- **No wider (Q47.304):** a role's page cannot link to an own page. Prove it, do not build it: a page id of `personal_pages` in an action, a navigation item or the home page of the configuration is refused at publishing or opens nothing, as any unknown page; `records` or rendered values appear in no answer of `personal.pages.*`; the blocks get their data through the ordinary procedures with the user's own rights.
- The assistant's row: `read`, grounds `overflow` (a filter can hold the id of a record, as in `screens.check`).

Tests. pages-open.test.ts (titles start `open`), through the API with real roles: a type, a field, a filter's field, a record taken away between saving and opening, each alone, and given back; a role changed; a type unpublished; everything gone → `null` with the title; damaged JSON; stored row untouched; colleague, stranger, removed; the feature, the setting and the stop off, and on again with the page still there; statements of one `get` counted (`packages/server/test/support/statements.ts`), the number written down, the same for 1 and for 12 blocks but for the store's own reading of records.
pages-generated.test.ts (titles start `generated own pages`): `judge` over at least 500 screens of a seed nobody uses yet, with `cutOwnPage` in the place of `trimScreen`: leaks, differences, hidden sorts and missing parts 0, six roles, at least 100 screens each with a hidden type, field and record; two planted faults (a hidden column kept; `cutOwnPage` answering the stored screen) that the judge counts. It prints one line of numbers.

## Done when

- `pnpm test packages/server/test/personal/pages-open.test.ts packages/server/test/personal/pages-generated.test.ts packages/server/test/personal/pages.test.ts packages/server/test/personal/matrix.test.ts` passes
- `pnpm test packages/api-contract/test packages/server/test/assistant/rules.test.ts packages/server/test/assistant/card.test.ts packages/server/test/billing-stage packages/i18n/test/i18n.test.ts` passes
- `pnpm test:contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts` and `node tools/checks/assistant-actions.mjs --only-groups=personal` pass
- `grep -rn "screen" packages/server/src/personal/pages.ts packages/server/src/procedures/personal/pages.ts` is in the report with one word for each place that reads the column: only `openOwnPage` answers it, through `cutOwnPage`
- typecheck, then lint, then check pass; the report has `Rule 14:`, `Generated:` (the printed numbers) and `Verify:`

## For the reviewer

You did not see the work. A review that ran nothing is done again. (1) Run the commands under "Done when", except the full verify: a reviewer never runs a whole run. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) `autobuild/reports/TUP3S04.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`. (5) Repair what you find when it is small, run the named tests of what you touched, and say so; else first line of the verdict: what must change.
Faults: `get` answering the stored screen; `cutOwnPage` with the context of a system policy; an answer kept in memory for the next call; `trimScreen`'s `removed` dropped; the cut screen written back; the not-found of a colleague's id with a log line of its own.

## Out of scope

- A change of `trimScreen` or `checkScreen` (a fault found there: `STATUS: BLOCKED` with the case), `dropText` and other readers (TUP4), the address (TUP3S05).
