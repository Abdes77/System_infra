# TUP3S04 · Opening an own page: cut to the rights of the moment, and the judge of it

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks for the line `Verify:` in the exact form below. **You run no whole run.** TUP3S06 runs `pnpm verify` for this step too. Your report has the line `Verify: shared run of TUP3S06, not run yet`, exactly so: never write that it passed.

Machine: 4 CPUs, 15 GB. Slow commands that do not depend on each other run at the same time, at most two or three: put all named test files with a database into one `pnpm test` call (vitest shares them out safely) and run lint or tests without a database beside it. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S04.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold, the content on the same line. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

`personal.pages.get` answers the owner's page as it may be seen now: a part whose right, field, type or record went away since it was saved is gone, and comes back with the right. No stored screen leaves the server another way. A helper saves generated pages under a wide role, takes rights away, reads them back through the real procedure and judges the answers; the test here and the KPI (TUP3S06) both use it.

## Read

- autobuild/SPEC.md: Q47.303, Q47.304, "Independent review"; docs/design/part-47.md section 9, rows 1, 2 and 16, and section 12, KUP10
- packages/server/src/personal/pages.ts, packages/server/src/procedures/personal/pages.ts, packages/api-contract/src/contract/personal/pages.ts
- packages/server/src/assistant/screens.ts line 800 on (`trimScreen`), packages/server/src/share/open.ts (how a stored screen is opened), packages/api-contract/src/contract/screens.ts
- packages/server/test/assistant/screens-gen.ts (`generateScreens` line 659, `signature`, `withoutMade`, `judge`), screens-support.ts (`TYPE`, `JOB`, `SEEN`, `READABLE`, `RECORD`, `WORLD`, `contextOf`, `memberContext`), screens-procedure.test.ts line 240 on (a role changed between two calls)
- packages/server/test/print/support.ts line 190 (`republish`), packages/server/test/share/send-support.ts (`holdRoles`), packages/server/test/procedures/support.ts line 100 on
- packages/server/test/personal/matrix.test.ts (`matrix support session: reads what the member reads`), rows/tup3.ts

## Owns

- packages/server/src/personal/pages.ts (`openOwnPage`, `cutOwnPage`), the procedure `get` in the two files `personal/pages.ts`, its row in packages/server/src/assistant/rules/personal.ts with its title in packages/server/src/assistant/locales/en.json and packages/i18n/locales/en.json, then `pnpm i18n:test-language`
- packages/server/test/personal/pages-gen.ts (the helper; it imports no `vitest`, so a measure can load it), pages-open.test.ts, pages-generated.test.ts (new); in screens-gen.ts and screens-support.ts only the word `export` before what the helper needs; rows in rows/tup3.ts and packages/server/test/isolation-inputs/personal.ts; docs/DECISIONS.md (`- TUP3S04:`)

## Interfaces (final: TUP3S05, TUP3S06 and TUP4 rely on them)

- `personal.pages.get({ id }) → { title, screen, removed, version }`, feature `personal.pages`, effect `read`; `screen` is `screenSchema.nullable()`, `removed` a whole number from 0.
- First line `personalCaller(context, 'read', 'pages')`. The user is only ever the one `personalCaller` answers; no input names a user. Every statement on the table stands in `packages/server/src/personal/` and takes `ownRows(table, who)` or `ownColumns(table, who)` of `@erp/db` in a hole (their parameters are `$1`, `$2`); the check `personal-tables` refuses anything else (a variable named `personalPages` counts as the table too), and any mention of the table outside that folder, the lists of `packages/db`, the migration and `tools/kpi/personal/`.
- `cutOwnPage(ctx: ScreenContext, screen: unknown): Promise<{ screen: ScreenDoc | null; removed: number }>`: `trimScreen` without `dropText` (the texts are the user's own) on the caller's own context, at **each** call: nothing of an answer is kept between two requests. `get` uses it and nothing else.
- The reading of the row takes `who` alone and stands apart from the cut, so that the staff export of one person (TUP2) can use it later. Build nothing for that.
- A stored value that is no screen any more (damaged, an older form): `screen: null`, `removed: 1`, no error text, one log line that names the tenant and the error's name only.
- The stored row is not changed by a reading. `title` always comes, also with `screen: null`. The answer never says what was cut.
- Unknown, removed, a colleague's and another tenant's id: the same plain `NOT_FOUND`. In a support session the member's page is answered; under a preview `FORBIDDEN` (`personalCaller` does both).
- `trimScreen` makes new block ids at every call, and the matrix compares two answers of `get` byte for byte. So the row's `seed` stores a page of which the owner may see nothing now (through the store function, with a record type that does not exist): both answers are `screen: null` and equal, `control` goes by title and `removed`. A whole page in a support session gets its own case in pages-open.test.ts, compared by `withoutMade`. matrix.test.ts is not edited.
- **No wider (Q47.304):** a role's page cannot link to an own page. Prove it, do not build it: a page id of `personal_pages` in an action, a navigation item or the home page of the configuration is refused at publishing or opens nothing, as any unknown page; no answer of `personal.pages.*` holds a record's value; the blocks get their data through the ordinary procedures with the user's own rights.
- The assistant's row: `read`, grounds `overflow`.

**The helper `pages-gen.ts`.** The bicycle world of screens-support.ts is no database; the helper makes it one:
- `rightsWorld({ pages, seed })`: a workspace with the objects of `WORLD` published as its own (ids kept; keys as publishing asks), rows for `RECORD`, the features of the world and `personal.pages`, limits wide enough, and as many members of the role `full` as the pages need (30 each at most).
- Pages: the first `pages` of `generateScreens(seed, …)` made for the role `full` with nothing planted that `checkScreen` refuses. Each is saved through `personal.pages.create`, over the real app.
- Then in rounds, several pages each: the member's role becomes `hidden`, `noRider`, `createOnly`, `conditional`, `none`; the field and the record type are taken out of the configuration (publish without them, `effort` goes with `hours`). In each round every page is read through `personal.pages.get`, and **that answer** is judged; at the end the right is given back and the page is whole again.
- `conditional` reads only its own jobs: `RECORD.jobOwn` belongs to one member of that round, and for the others it counts as out of reach.
- `judgeOpened(...)` counts, from the hand-written tables `SEEN` and `READABLE` and never from the code: `leaks` (an id of a type, field or record out of reach anywhere in the JSON, or an answer `checkScreen` refuses for that role), `hiddenSorts`, `missing` (a block that names nothing hidden and is gone, by `signature`; a page with nothing to cut that is not whole; `removed` 0 or not against what was cut), `failures` with seed and number, and how many pages had something hidden, by kind.
- It takes the reader and a clock as arguments: TUP3S06 passes a timed one, a test a wrong one.

**Tests.** pages-open.test.ts (titles start `open`), through the API with real roles: a type, a field, a filter's field, a record taken away between saving and opening, each alone, and given back; a type unpublished; everything gone → `null` with the title; damaged JSON; stored row untouched (`updated_at`, `version`, `screen`); colleague, stranger, removed; the feature, the setting and the stop off, and on again with the page still there; statements of one `get` counted (packages/server/test/support/statements.ts), the same for 1 and for 12 blocks but for the store's own reading of records.
pages-generated.test.ts (titles start `generated own pages`): `rightsWorld` with 70 pages, ten a round, all counts 0 and at least 40 pages with something hidden; the same judge with a reader that answers the stored screen, and with one that keeps a hidden column, must count leaks. As an extra the raw `judge` of screens-gen.ts over 500 screens of a seed nobody uses, with the wrapper `trim: (ctx, screen, o) => (o?.dropText ? trimScreen(ctx, screen, o) : cutOwnPage(ctx, screen))`: `failures` is empty. It prints one line of numbers.

## Done when

- `pnpm test packages/server/test/personal/pages-open.test.ts packages/server/test/personal/pages-generated.test.ts packages/server/test/personal/pages.test.ts packages/server/test/personal/matrix.test.ts packages/server/test/assistant/screens.test.ts` passes
- `pnpm test packages/api-contract/test packages/server/test/assistant/rules.test.ts packages/server/test/assistant/card.test.ts packages/server/test/billing-stage packages/i18n/test/i18n.test.ts` passes
- `pnpm test:contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts` and `node tools/checks/assistant-actions.mjs --only-groups=personal` pass
- every place that reads the column `screen` in the two server files is in the report with one word: only `openOwnPage` answers it, through `cutOwnPage`
- typecheck, then lint, then check pass; the report has `Rule 14:`, `Generated:` (the printed numbers and the seconds of `rightsWorld`) and `Verify: shared run of TUP3S06, not run yet`

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests, together where the gate note allows it. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what you find when it is small, with a test; run typecheck, lint, check, K1 or K2 only when you changed a file they cover (the gate runs them all after you anyway). (5) `autobuild/reports/TUP3S04.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: `get` answering the stored screen; `cutOwnPage` with the context of a system policy; an answer kept in memory for the next call; `trimScreen`'s `removed` dropped; the cut screen written back; one entry of `SEEN` ignored by `judgeOpened`.
Judge the judge: is there a leak it could not count?

## Out of scope

- A change of `trimScreen` or `checkScreen` (a fault found there: `STATUS: BLOCKED` with the case), `dropText` and other readers (TUP4), the address (TUP3S05), the measure under tools/kpi (TUP3S06).
