# TUP3S03 · Making, changing, removing and listing own pages

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks in your report for a line that begins `Verify: exit 0`. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then detached, in one command: `mkdir -p .tmp && rm -f .tmp/TUP3S03-verify.log && setsid nohup bash -c 's=$SECONDS; pnpm verify > .tmp/TUP3S03-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S03-verify.log' >/dev/null 2>&1 &`
2. Do not wait in the foreground. Start one command in the background that ends when the run does: `until grep -q '^VERIFY-END' .tmp/TUP3S03-verify.log; do sleep 20; done; tail -n 1 .tmp/TUP3S03-verify.log`, and read the log once, when it has ended (40 to 90 minutes).
3. `exit 0`: write the line `Verify: exit 0 in <n> s` with its `<n>`. Else find the failing test, repair what this track caused and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the verify once more; red again: `STATUS: BLOCKED` with both logs. Never close over a failing test.

What may stand in for your run, only when the orchestrator says so: GitHub's run on the track's one draft pull request, every job green on the pushed head (`Verify: exit 0 (GitHub run <id>, head <sha>, every job green)`), or one run shared by steps that change different files, on the commit that holds them all (`Verify: exit 0 (shared run with <step>, commit <sha>, <n> s)`).

Machine: 4 CPUs, 15 GB. Split slow commands that do not depend on each other into two or three parts at once, but never **start** two commands at the same moment that make the databases (`pnpm db:setup`, every `tools/verify.mjs --only ...`, tests with a database, `tools/kpi/*`): both create them and one fails. Run typecheck, then start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. Tests are named by file. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S03.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

A signed-in user makes, renames, reorders, changes, lists and removes their own pages through the API. What is stored was judged with their own rights. A command sent twice makes one page. Track TAS11 calls `create`.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.302, Q47.304; docs/design/part-47.md section 9, rows 1, 2, 13 and 16
- docs/HOWTO.md: "Add a part of the personal layer", "Set `effect` on a new procedure", "Tell the assistant about a new procedure"
- packages/server/src/personal/pages.ts (TUP3S02), makers.ts and caller.ts (order of refusals), batch.ts
- packages/server/src/procedures/screens-shared.ts (`storedScreen`, `typedText`: the model), packages/server/src/share/screen-types.ts (`jsonbHolds`), packages/server/src/share/store.ts lines 170 to 330 (`changeOrAnswer`: a repeat answers without a second audit row), packages/server/src/procedures/records.ts (`mapped`)
- packages/server/src/assistant/screens.ts line 520 on (`checkScreen`), packages/api-contract/src/schemas/screen.ts, packages/api-contract/src/contract/screens.ts, packages/api-contract/src/contract/knowledge.ts line 236 on (`expectedVersion`)
- packages/server/test/personal/matrix.test.ts, rows/types.ts, rows/tup5.ts, support.ts; packages/server/test/isolation-inputs/screens-shared.ts
- packages/server/src/assistant/rules/notifications.ts and screens.ts; tools/checks/assistant-actions.mjs lines 1 to 60

## Owns

- packages/api-contract/src/contract/personal/pages.ts (new) and one line for the group in contract/index.ts; packages/server/src/procedures/personal/pages.ts (new) and one line in procedures/index.ts
- packages/server/src/personal/pages.ts; one place for `typedText` that both callers import (moved out of screens-shared.ts, behaviour unchanged)
- packages/server/src/assistant/rules/personal.ts (new), its import line in rules/index.ts; the titles and card labels in both `en.json` catalogs and `pnpm i18n:test-language`; `WRITE_ROWS` in tools/checks/assistant-actions.mjs and the same list in docs/HOWTO.md
- packages/server/test/personal/pages.test.ts, rows/tup3.ts; packages/server/test/isolation-inputs/personal.ts (new); lists of packages/api-contract/test that name every group; docs/DECISIONS.md (`- TUP3S03:`)

Track TUP1 adds the same group `personal`, `rules/personal.ts` and `isolation-inputs/personal.ts` at the same time: keep every line in a shared file single; whichever lands second joins them.

## Interfaces (final: TAS11, TUP4 and TAS6 rely on them)

Feature `personal.pages` (declared, starts off), scope `tenant`, never `publicApi`:
- `personal.pages.create({ title, root, commandId }) → { pageId }` (`change`)
- `personal.pages.update({ id, title?, root?, position?, expectedVersion }) → { version }` (`change`); at least one of the three
- `personal.pages.remove({ id }) → { ok: true }` (`change`); `personal.pages.list({}) → { pages: { id, title, position, version }[] }` (`read`)

Rules:
- First line of each handler: `const who = await personalCaller(context, 'read' | 'change', 'pages')`. The user is only ever the one `personalCaller` answers; no input names a user. Every statement on the table stands in `packages/server/src/personal/` and takes `ownRows(table, who)` or `ownColumns(table, who)` of `@erp/db` in a hole (their parameters are `$1`, `$2`); the check `personal-tables` refuses anything else (a variable named `personalPages` counts as the table too), and any mention of the table outside that folder, the lists of `packages/db`, the migration and `tools/kpi/personal/`. The procedure file never names it.
- `root` goes as `{ format: 1, title: '', root }` through `checkScreen(ctx, …)`; its result is stored, never the input; `title` inside the stored screen is empty (the page's title is the column). Issues → `VALIDATION` with paths below `root` and the codes as `screens.share` gives them; a hidden id and one that never existed read the same. Then `jsonbHolds` (`shape`) and `PERSONAL_LIMITS.pageBytes` on the JSON (`too_large`). A block outside the eight, an action, a button, a link of any kind is refused by `checkScreen`: prove it.
- `title`: `typedText`, 1 to 120 characters, plain text; nothing left to see: `VALIDATION` `{ path: 'title', code: 'required' }`.
- **`markPersonal(tx, who, 'pages', on)` is the FIRST write of every change of this part**, also when the mark stands already (board orders 339, 539 and 970; `packages/db/src/personal.ts`): it takes the lock of the user's row. Later than another write it deadlocks with forgetting; left out, an erasure can miss rows. Behind it the user's changes run one after another, so the count and the search for `commandId` are safe.
- Repeat of a `commandId`: the first page's id, nothing written, no second audit row, whatever the content says. Do **not** use `claimCommand`: its log is in the company's archive with user and action, and would tell of a colleague's page. A page removed since is made anew (one DECISIONS line). Never pass on PostgreSQL's text of a refusal.
- The 31st page: `VALIDATION` `{ path: 'root', code: 'too_many' }`, message data without a number of anybody else.
- A new page stands last. `position` in `update` is the place (0 first; past the end: last); the user's pages are numbered again from 0 in the same change; only the named page's `version` rises.
- A stale `expectedVersion` → `CONFLICT` without content; unknown, a colleague's, another tenant's or a removed id → plain `NOT_FOUND`.
- What a change leaves behind (design D11): audit action `personal.changed`, object `{ kind: 'personal', id: <user id> }`, detail `{}`; one event of topic `personal.changed`, payload `{ userId }`, `feed: { subject: 'personal', userId }`. No record, type, field, page id, label, title or value in the audit row, the event, a log line or an error. (A removal's entry has `version`, TUP3S02.)
- Assistant: `list` `read` with grounds `overflow` (a title is the user's words); `create`, `update` `write` (design part 46: the user's own, seen and changed back; `repeat` `command` and `once`; the card through `tools.screen`), added to `WRITE_ROWS` and the list in HOWTO; `remove` `always`. A row of class `write` could be saved unasked: say in the report why that is right here. TAS1 may not be in `main`; the rows are wanted all the same.

Tests: pages.test.ts through the API (titles start `own page`): each rule above; two `create` at the same moment, one whose answer is lost after the commit, one that dies before it (all repeated: 1 page, the KPI "Kept twice, killed"); a colleague's same `commandId` makes their own page; no title, id or type in any audit row, event, log line or error (search all written rows for the sentinel); `config.resolved` names the page at the next call and `config`, `version`, `permissionsVersion` stay.
Matrix rows: `create` legitimately serves the colleague and the stranger a page of their own: use `differs` with its reason and `holds` (200, another id, nothing of the owner's), and a `wrongId` with a record type nobody has. `seed` runs before each case and starts from no pages. `list`: the input itself. matrix.test.ts and rows/types.ts are not edited.

## Done when

- `pnpm test packages/server/test/personal/pages.test.ts packages/server/test/personal/matrix.test.ts packages/api-contract/test packages/server/test/share` passes
- `pnpm test packages/server/test/assistant packages/server/test/billing-stage packages/i18n/test/i18n.test.ts tools/checks/test` passes
- `pnpm test:contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts` passes
- `node tools/checks/assistant-actions.mjs --only-groups=personal` and `node tools/checks/personal-tables.mjs` pass
- typecheck, then lint, then check pass; the report has `Rule 14:`, `Refusals:` (each code, when it comes and that it tells nothing) and `Verify:`

## For the reviewer

You did not see the work. A review that ran nothing is done again. (1) Run the commands under "Done when", except the full verify: a reviewer never runs a whole run. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) `autobuild/reports/TUP3S03.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`. (5) Repair what you find when it is small, run the named tests of what you touched, and say so; else first line of the verdict: what must change.
Faults: the input stored instead of the checked screen; the search for `commandId` without the user; the count before `markPersonal`; `NOT_FOUND` for a colleague's page with another body; the title in the event; the 31st page let through under two calls at once.
The new lines of `WRITE_ROWS` need your explicit verdict: may the assistant save these two unasked?
## Out of scope

- `personal.pages.get` (TUP3S04), any screen, sharing (TUP4), own fields on pages, an editor.
