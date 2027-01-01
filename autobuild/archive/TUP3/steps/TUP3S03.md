# TUP3S03 · Making, changing, removing and listing own pages

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks for the line `Verify:` in the exact form below. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then detached: `mkdir -p .tmp; setsid nohup bash -c 'echo $$ > .tmp/TUP3S03-verify.pid; s=$SECONDS; pnpm verify > .tmp/TUP3S03-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S03-verify.log' >/dev/null 2>&1 & sleep 2`
2. Wait with one background command (`run_in_background`, `timeout: 7200000`), never in the foreground: `until grep -q '^VERIFY-END' .tmp/TUP3S03-verify.log || ! kill -0 "$(cat .tmp/TUP3S03-verify.pid)" 2>/dev/null; do sleep 20; done; grep '^VERIFY-END' .tmp/TUP3S03-verify.log || echo 'VERIFY-GONE'`. Read the log once, when it has ended (40 to 90 minutes). `VERIFY-GONE` is no result: find out why, and run again.
3. `exit 0`: write the line `Verify: exit 0 in <n> s`, exactly so. Else find the failing test, repair the cause and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the verify once more; red again: `STATUS: BLOCKED` with both logs. Never close over a failing test.

Machine: 4 CPUs, 15 GB. Slow commands that do not depend on each other run at the same time, at most two or three: put all named test files with a database into one `pnpm test` call (vitest shares them out safely) and run lint or tests without a database beside it. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S03.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold, the content on the same line. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Where this step stands (31 December 2026): finish it, do not begin again

The code and tests of this step are already in the working tree, unfinished, uncommitted, written by an earlier builder on an older `main`; `main` ac70546eec is merged since. Read first `autobuild/handoff/TUP3/S03-report-draft.md` (that builder's own account: deviations, planted faults, "Still to do") and `autobuild/handoff/TUP3/HANDOVER.md`, "Step S03: what is known to be red". Then:

1. Run `pnpm test packages/server/test/api-keys/access.test.ts` alone and read the difference. If an API key is **answered** by one of the four procedures, that is a hole: repair the handler, never the test. If all four refuse with another message, name exactly these four with their exact refusal and the reason, as `changes.since` is named, nothing broader. This file belongs to "Owns" now; say it under `Deviations:`.
2. `git diff` against `HEAD`: check that the merge of `main` broke nothing of the step, then run every item of "Done when" but the whole run again.
3. **In place of points 2 and 3 of the gate note** (board order 1007): write the whole report first, with the line `Verify: started, not ended`, then start the whole run detached (point 1 of the gate note) as your very last action, and end. Do not wait for it. The session that started you waits, and writes the result into that line; if the run is red, a builder gets it back.

## Outcome

A signed-in user makes, renames, reorders, changes, lists and removes their own pages through the API. What is stored was judged with their own rights. A command sent twice makes one page. Track TAS11 calls `create`.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.302, Q47.304; docs/design/part-47.md section 9, rows 1, 2, 13 and 16
- docs/HOWTO.md: "Add a part of the personal layer", "Set `effect` on a new procedure", "Tell the assistant about a new procedure"
- packages/server/src/personal/pages.ts (TUP3S02), makers.ts and caller.ts (order of refusals), batch.ts
- packages/server/src/procedures/screens-shared.ts (`storedScreen`, `typedText`), packages/server/src/share/screen-types.ts (`jsonbHolds`), packages/server/src/share/store.ts lines 170 to 330 (`changeOrAnswer`, `insertShare`), packages/server/src/procedures/records.ts (`mapped`)
- packages/server/src/assistant/screens.ts line 465 on (`checkScreen`), packages/api-contract/src/contract/screens.ts, packages/api-contract/src/contract/knowledge.ts line 236 on (`expectedVersion`)
- the card: packages/server/src/assistant/rules/types.ts (`IdKind`), rules/screens.ts, names.ts line 465 (`share`), card.ts lines 34 to 50 (`IDS_SHOWN`), packages/server/test/assistant/card.test.ts lines 395 to 640
- packages/server/test/personal/matrix.test.ts, rows/types.ts, rows/tup5.ts, support.ts; packages/server/test/isolation-inputs/screens-shared.ts

## Owns

- packages/api-contract/src/contract/personal/pages.ts (new) and one line in contract/index.ts; packages/server/src/procedures/personal/pages.ts (new) and one line in procedures/index.ts
- packages/server/src/personal/pages.ts; one place for `typedText` that both callers import (moved out of screens-shared.ts, behaviour unchanged)
- packages/server/src/assistant/rules/personal.ts (new) with its line in rules/index.ts; single lines in rules/types.ts, names.ts and card.ts; the texts in packages/server/src/assistant/locales/en.json and packages/i18n/locales/en.json, then `pnpm i18n:test-language`; the inputs of packages/server/test/assistant/card.test.ts
- packages/server/test/personal/pages.test.ts, rows/tup3.ts; packages/server/test/isolation-inputs/personal.ts (new); lists of packages/api-contract/test that name every group; docs/DECISIONS.md (`- TUP3S03:`)

Track TUP1 adds the group `personal`, `rules/personal.ts` and `isolation-inputs/personal.ts` at the same time: every line in a shared file is single; whichever lands second joins them.

## Interfaces (final: TAS11, TUP4 and TAS6 rely on them)

Feature `personal.pages` (declared, starts off), scope `tenant`, never `publicApi`:
- `personal.pages.create({ title, root, commandId }) → { pageId }` (`change`)
- `personal.pages.update({ id, title?, root?, position?, expectedVersion }) → { version }` (`change`); at least one of the three
- `personal.pages.remove({ id }) → { ok: true }` (`change`); `personal.pages.list({}) → { pages: { id, title, position, version }[] }` (`read`)

Rules:
- First line of each handler: `const who = await personalCaller(context, 'read' | 'change', 'pages')`. The user is only ever the one `personalCaller` answers; no input names a user. Every statement on the table stands in `packages/server/src/personal/` and takes `ownRows(table, who)` or `ownColumns(table, who)` of `@erp/db` in a hole (their parameters are `$1`, `$2`); the check `personal-tables` refuses anything else (a variable named `personalPages` counts as the table too), and any mention of the table outside that folder, the lists of `packages/db`, the migration and `tools/kpi/personal/`. The procedure file never names it.
- **`markPersonal(tx, who, 'pages', on)` is the FIRST write of every change of this part**, also when the mark stands already (board orders 339, 539 and 970; `packages/db/src/personal.ts`): it takes the lock of the user's row. Later than another write it deadlocks with forgetting; left out, an erasure can miss rows. Behind it the user's changes run one after another, so the count and the search for `commandId` are safe. **One order of locks:** whoever changes or deletes more than one of a user's page rows first reads them `order by id for update`. The batches of forgetting hold no lock of the user's row, so without one order they and a renumbering wait on each other. So `update` with `position` locks all the user's pages first, in that order.
- **`create`, in this order inside one change:** mark; search by `commandId` (found: that id is answered, nothing written, no second audit row, whatever the content says and whatever the caller may see now); the issues of the screen and title; the count; the insert. `checkScreen` reads nothing from the database, so it may run before the transaction, but its issues are reported only behind the search. Do **not** use `claimCommand`: its log is in the company's archive with user and action, and would tell of a colleague's page. A page removed since is made anew (one DECISIONS line).
- **`update`, in this order:** mark; the row (or all rows); unknown, a colleague's, another tenant's or removed id → plain `NOT_FOUND`; a stale `expectedVersion` → `CONFLICT` without content; then the issues.
- `root` goes as `{ format: 1, title: '', root }` through `checkScreen(ctx, …)`; its result is stored, never the input. Issues → `VALIDATION` with paths below `root` and the codes as `screens.share` gives them; a hidden id and one that never existed read the same. Then `jsonbHolds` (`shape`) and `PERSONAL_LIMITS.pageBytes` on the JSON (`too_large`).
- `checkScreen` judges blocks, settings and ids, **not what a text says**. Prove that a block outside the eight, an action, an event and a button are refused, and that a Markdown link in a text block is stored as that text and nothing else (that no screen makes a link of it is TUP3S05's proof).
- A refusal by PostgreSQL (SQLSTATE class 22 or 23) at insert **and** update is handled as `insertShare` does: the size constraint → `VALIDATION` `{ path: 'root', code: 'too_large' }`, anything else an error with the code and the constraint's name only, never the row. `1e+300` is 6 bytes in JSON and 301 in `jsonb`: a page of such numbers under 32,768 bytes meets the constraint; test it at both.
- `title`: `typedText`, 1 to 120 characters, plain text; nothing left to see: `VALIDATION` `{ path: 'title', code: 'required' }`.
- The 31st page: `VALIDATION` `{ path: 'pages', code: 'too_many' }`. **A final code: TAS11 shows its text by it.**
- A new page stands last. `position` in `update` is the place (0 first; past the end: last); the user's pages are numbered again from 0 in the same change; only the named page's `version` rises.
- What a change leaves behind (design D11): audit action `personal.changed`, object `{ kind: 'personal', id: <user id> }`, detail `{}`; one event of topic `personal.changed`, payload `{ userId }`, `feed: { subject: 'personal', userId }`. No record, type, field, page id, label, title or value in the audit row, the event, a log line or an error. (A removal's entry has `version`, TUP3S02.)

**Assistant.** `create`, `update` and `remove` are all `always` (asked every time); `list` is `read` with grounds `overflow` (a title is the user's words). `WRITE_ROWS` in tools/checks/assistant-actions.mjs and the list in HOWTO stay untouched. `repeat`: `command`, `once`, `safe`.
- A new `IdKind` `ownPage`, named in names.ts as `share` is: through `call('personal.pages.list', {})`, so with the caller's own rights and behind the gate. No file of `assistant/` imports personal code (the check `personal-tables`, point 5; `rules/personal.ts` alone is exempt, and it needs none).
- The card shows the title, the place and every setting through `tools.screen({ format: 1, title: '', root })`; `personal.pages.create.root.id` and `.update.root.id` get entries in `IDS_SHOWN`; ids `{ id: 'ownPage', 'root.**': 'block' }`. A colleague's page id hides the card.

Tests. pages.test.ts through the API (titles start `own page`): each rule above; two `create` at the same moment, one whose answer is lost after the commit, one that dies before it (all repeated: 1 page, the KPI "Kept twice, killed"); a repeat after a right the page needs went away → the first id; a repeat of the 30th page → its id, a new command then `too_many`; two different creates at 29 pages → one page; a colleague's same `commandId` makes their own page; `update({ position })` against `forgetPersonal`, 20 rounds, no deadlock and no row left; no title, id or type in any audit row, event, log line or error (search all written rows for the sentinel); `config.resolved` names the page at the next call and `config`, `version`, `permissionsVersion` stay.
Matrix rows: `create` legitimately serves the colleague and the stranger a page of their own: use `differs` with its reason and `holds` (200, another id, nothing of the owner's), and a `wrongId` with a record type nobody has. `seed` runs before each case and starts from no pages. `list`: the input itself. matrix.test.ts and rows/types.ts are not edited.

## Done when

- `pnpm test packages/server/test/personal/pages.test.ts packages/server/test/personal/pages-part.test.ts packages/server/test/personal/matrix.test.ts packages/server/test/personal/forget.test.ts packages/api-contract/test packages/server/test/share` passes
- `pnpm test packages/server/test/assistant packages/server/test/billing-stage packages/i18n/test/i18n.test.ts tools/checks/test` passes
- `pnpm test:contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts` passes
- `node tools/checks/assistant-actions.mjs --only-groups=personal` and `node tools/checks/personal-tables.mjs` pass, both unchanged
- typecheck, then lint, then check pass; the report has `Rule 14:` and `Refusals:` (each code, when it comes and that it tells nothing)
- the whole run gave `Verify: exit 0 in <n> s`

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests, together where the gate note allows it. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what you find when it is small, with a test; run typecheck, lint, check, K1 or K2 only when you changed a file they cover (the gate runs them all after you anyway). (5) `autobuild/reports/TUP3S03.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: the input stored instead of the checked screen; the search for `commandId` without the user; the issues reported before the search; the count before `markPersonal`; the renumbering without `order by id for update`; PostgreSQL's own error passed on; the title in the event.
Read the three rows of the assistant: does anything let it keep, change or remove a page unasked?

## Out of scope

- `personal.pages.get` (TUP3S04), any screen, sharing (TUP4), own fields on pages, an editor.
