# TUP3S05 · The address `/my/<id>` and own pages in the menu

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks in your report for a line that begins `Verify: exit 0`. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then detached, in one command: `mkdir -p .tmp && rm -f .tmp/TUP3S05-verify.log && setsid nohup bash -c 's=$SECONDS; pnpm verify > .tmp/TUP3S05-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S05-verify.log' >/dev/null 2>&1 &`
2. Do not wait in the foreground. Start one command in the background that ends when the run does: `until grep -q '^VERIFY-END' .tmp/TUP3S05-verify.log; do sleep 20; done; tail -n 1 .tmp/TUP3S05-verify.log`, and read the log once, when it has ended (40 to 90 minutes).
3. `exit 0`: write the line `Verify: exit 0 in <n> s` with its `<n>`. Else find the failing test, repair what this track caused and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the verify once more; red again: `STATUS: BLOCKED` with both logs. Never close over a failing test.

What may stand in for your run, only when the orchestrator says so: GitHub's run on the track's one draft pull request, every job green on the pushed head (`Verify: exit 0 (GitHub run <id>, head <sha>, every job green)`), or one run shared by steps that change different files, on the commit that holds them all (`Verify: exit 0 (shared run with <step>, commit <sha>, <n> s)`).

Machine: 4 CPUs, 15 GB. Split slow commands that do not depend on each other into two or three parts at once, but never **start** two commands at the same moment that make the databases (`pnpm db:setup`, every `tools/verify.mjs --only ...`, tests with a database, `tools/kpi/*`): both create them and one fails. Run typecheck, then start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. Tests are named by file. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S05.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

A user's own pages stand in their menu behind the role's entries and open inside the app at `/my/<id>`, showing only. With the feature off nothing of it is there. Nobody else sees them.

## Read

- autobuild/SPEC.md: Q47.306, Q47.307, "Out of scope", "Decisions taken by default"
- apps/client/src/screens/shared.$shareId.tsx, apps/client/src/views/shared-screen.tsx (the page to follow), apps/client/src/views/not-found.tsx, apps/client/src/own-api.ts, apps/client/src/api.ts (`personal-refused`)
- apps/client/src/views/shell.tsx lines 190 to 365; packages/runtime/src/nav/RuntimeShell.tsx; packages/runtime/src/personal/pages.ts (TUP3S01)
- packages/runtime/src/render/AnswerScreen.tsx (its `<h1>` and what it leaves out); apps/client/src/router.tsx lines 1 to 10
- apps/client/test/shared-screen.test.tsx (the stand-in API and the real router), apps/client/test/shell-personal.test.tsx, packages/runtime/test/nav/shell.test.tsx
- docs/HOWTO.md: "Add a part of the personal layer", "A screen"

## Owns

- apps/client/src/screens/my.$pageId.tsx, apps/client/src/views/own-page.tsx, apps/client/test/own-page.test.tsx (new). Pages of `screens/` are found by their file name: router.tsx changes only in its header comment (`/my/<id>` in the list), page-data.ts not at all
- packages/runtime/src/nav/RuntimeShell.tsx: the prop `ownPages?: readonly OwnPageEntry[]`, `withOwnPages` round the menu, own addresses in `openInApp`; apps/client/src/views/shell.tsx: the one line that passes it. Single lines: other tracks change these files too (`TUP1` at the same time). No variable is named `personalPages`: the check `personal-tables` takes it for the table
- cases in packages/runtime/test/nav/shell.test.tsx and apps/client/test/shell-personal.test.tsx

## Interfaces

**What the screen is made of.** The existing `AnswerScreen` over the eight blocks that only show; `NotFound`, `Alert`, `Button`, `Skeleton` that are there. The report has the line `NOT FROM BLOCKS: /my/<id>: the page is one user's stored screen, cut by the server at each opening, so it is no page of the configuration; what stands in it is blocks, and only the frame (waiting, not loaded, not found) is code, as at /shared/<id>` and the line `Made of:`. No new block, no editor, no button that changes something, no new text in a catalog when these serve: `common:loading`, `common:loadFailed`, `common:tryAgain`, `sharing:page.removed`.

**The page.**
- `access = 'member'`; the file is loaded when it is opened (no import from the shell's first load). `ownWork()` once, as it opens; every call through it: it may still wait when somebody else signs in, and then sends nothing in their name.
- Without `personal.pages` in `me.features`, or when the id is no id: `NotFound`, no call. Else `personal.pages.get` once at each visit: `staleTime` 0, `gcTime` 0, no retry, no reading again by focus or connection, `networkMode: 'always'` (each answer has new block ids; another reading would throw away open tabs and the focus).
- States: waiting (`role="status"`), failed with "Try again" that keeps the focus, `NOT_FOUND` or `screen: null` → `NotFound`, the page: its title as the one `h1` (`dir="auto"`, plain text), the line `sharing:page.removed` when `removed > 0`, then `AnswerScreen` in `Suspense`. The stored screen's own title is empty, so `AnswerScreen` draws no second heading: a case.
- Another id in the address is another page: `key` by id. When the feed says `personal` changed, the menu follows by itself (`config` is read again); the open page is not read again.
- The page saves nothing, acts on nothing and opens nothing the user may not: `AnswerScreen` drops actions. A case with an action, a button-like setting and a link planted into the answered screen: nothing of it can be pressed or followed.
- Width as at `/shared/<id>`: a wide block scrolls in its own box; phone width; both directions of writing.

**The menu.** shell.tsx passes `config.data.personal?.pages` only when `me.data.features` holds `personal.pages`. Order and place are TUP3S01's. A press on an entry opens it in the app (no loading of the document again); a middle press and a new tab stay the browser's. `openablePages`, the landing page, the builder and printing do not know own pages: assert it.
When TUP1 is in `main` by now (`applyPersonalNav`): it draws placed and hidden own pages from `own.pages`; then `withOwnPages` gets only what it did not place, and a case shows no page twice. Not there: nothing to do, whichever track lands second joins them (write it under `For the chain session:`).

Tests, own-page.test.tsx (titles start `own page view`): each state; the calls counted (one a visit); focus after "Try again"; feature off, not an id; another user signing in while it waits; the title that looks like markup; the planted action; axe-free structure (one `h1`, named region). shell cases (titles start `own pages menu`): order, active entry, opens in the app, feature off with pages still in the answer → none, an older answer without `personal`.

## Done when

- `pnpm test apps/client/test/own-page.test.tsx apps/client/test/shell-personal.test.tsx apps/client/test/shell-entries.test.tsx apps/client/test/shell-other-user.test.tsx apps/client/test/shared-screen.test.tsx apps/client/test/navigation.test.tsx` passes
- `pnpm test packages/runtime/test/personal packages/runtime/test/nav packages/runtime/test/render` passes
- `pnpm bundle:report` after a build of the client: the shell's size before and after in the report (limit 350 kB gzip, not raised), and the page is in a chunk of its own
- typecheck, then lint, then check pass; the report has `Rule 14:`, `Made of:`, `NOT FROM BLOCKS: /my/<id>:` and `Verify:`

## For the reviewer

You did not see the work. A review that ran nothing is done again. (1) Run the commands under "Done when", except the full verify: a reviewer never runs a whole run. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) `autobuild/reports/TUP3S05.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`. (5) Repair what you find when it is small, run the named tests of what you touched, and say so; else first line of the verdict: what must change.
Faults: the call without `ownWork`; `retry` or reading again on focus; the feature check left out of shell.tsx; `screen: null` drawn as an empty page; `window.location.assign` for an own address; the answered title as HTML.
Look at the page yourself at desktop and phone width when a browser is at hand (`docs/HOWTO.md`; never `playwright install`), and stop what you start.
## Out of scope

- Renaming, ordering, removing or building pages on the screen (`autobuild/UI_DEFERRED.md`, row TUP3), "Keep as page" (TAS11), arranging (TUP1), a landing page of one's own, a browser test (TUP3S06).
