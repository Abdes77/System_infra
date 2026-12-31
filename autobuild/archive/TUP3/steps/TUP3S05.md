# TUP3S05 · The address `/my/<id>`, and the menu gets its own pages

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks for the line `Verify:` in the exact form below. **You run no whole run.** TUP3S06 runs `pnpm verify` for this step too. Your report has the line `Verify: shared run of TUP3S06, not run yet`, exactly so: never write that it passed.

Machine: 4 CPUs, 15 GB. Slow commands that do not depend on each other run at the same time, at most two or three: put all named test files with a database into one `pnpm test` call (vitest shares them out safely) and run lint or tests without a database beside it. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S05.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold, the content on the same line. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

A user's own pages stand in their menu behind the role's entries and open inside the app at `/my/<id>`, showing only. With the feature off nothing of it is there. Nobody else sees them. This step changes apps/client only.

## Read

- autobuild/SPEC.md: Q47.306, Q47.307, "Out of scope", "Decisions taken by default"
- apps/client/src/screens/shared.$shareId.tsx, apps/client/src/views/shared-screen.tsx (the page to follow), apps/client/src/views/not-found.tsx, apps/client/src/own-api.ts, apps/client/src/api.ts (`personal-refused`)
- apps/client/src/views/shell.tsx lines 190 to 365; packages/runtime/src/personal/pages.ts and the prop `ownPages` of packages/runtime/src/nav/RuntimeShell.tsx (TUP3S01)
- packages/runtime/src/render/AnswerScreen.tsx (its `<h1>` and what it leaves out), packages/blocks/src/show-only.ts; apps/client/src/router.tsx lines 1 to 10
- apps/client/test/shared-screen.test.tsx (the stand-in API and the real router), apps/client/test/shell-personal.test.tsx

## Owns

- apps/client/src/screens/my.$pageId.tsx, apps/client/src/views/own-page.tsx, apps/client/test/own-page.test.tsx (new). Pages of `screens/` are found by their file name: router.tsx changes only in its header comment (`/my/<id>` in the list), page-data.ts not at all
- apps/client/src/views/shell.tsx: the one line that passes `ownPages` (TUP1 changes the file at the same time; no variable is named `personalPages`: the check `personal-tables` takes it for the table)
- cases in apps/client/test/shell-personal.test.tsx

## Interfaces

**What the screen is made of.** The existing `AnswerScreen` over the eight blocks that only show; `NotFound`, `Alert`, `Button`, `Skeleton` that are there. The report has the line `NOT FROM BLOCKS: /my/<id>: the page is one user's stored screen, cut by the server at each opening, so it is no page of the configuration; what stands in it is blocks, and only the frame (waiting, not loaded, not found) is code, as at /shared/<id>` and the line `Made of:`. No new block, no editor, no button that changes something, no new text in a catalog when these serve: `common:loading`, `common:loadFailed`, `common:tryAgain`, `sharing:page.removed`.

**The page.**
- `access = 'member'`; the file is loaded when it is opened (no import from the shell's first load). `ownWork()` once, as it opens; every call through it: it may still wait when somebody else signs in, and then sends nothing in their name.
- Without `personal.pages` in `me.features`, or when the id is no id: `NotFound`, no call. Else `personal.pages.get` once at each visit: `staleTime` 0, `gcTime` 0, no retry, no reading again by focus or connection, `networkMode: 'always'` (each answer has new block ids; another reading would throw away open tabs and the focus).
- States: waiting (`role="status"`), failed with "Try again" that keeps the focus, `NOT_FOUND` or `screen: null` → `NotFound`, the page: its title as the one `h1` (`dir="auto"`, plain text), the line `sharing:page.removed` when `removed > 0`, then `AnswerScreen` in `Suspense`. The stored screen's own title is empty, so `AnswerScreen` draws no second heading: a case.
- Another id in the address is another page: `key` by id. When the feed says `personal` changed, the menu follows by itself (`config` is read again); the open page is not read again.
- **It saves nothing, acts on nothing and leads nowhere.** The server does not judge what a text says, so a text block may hold a Markdown link: `AnswerScreen` draws its plain words. Cases: such a link, a bare address, an `autolink` and a `javascript:` one in the text, a heading and a list → no `a[href]` inside the page; an action, an event and a button-like setting planted into the answer → nothing can be pressed.
- Width as at `/shared/<id>`: a wide block scrolls in its own box; phone width; both directions of writing.

**State of `main` (31 December 2026):** TUP1 is not in it, so this step passes the pages itself. `withOwnPages` does not drop doubles (TUP3S01's review): each own page is handed over once; a case with an answer that names one page twice shows one entry.

**The menu.** shell.tsx passes `config.data.personal?.pages` only when `me.data.features` holds `personal.pages`; order, place and opening are TUP3S01's. `openablePages`, the landing page, the builder and printing do not know own pages: assert it.
The orchestrator looks at `main` before this step and corrects this brief when TUP1's `applyPersonalNav` has landed. Not there: pass the pages and write under `For the chain session:` that whichever track lands second joins them: `withOwnPages` is then not called for a menu `applyPersonalNav` draws, own entries take `ownPageHref`, and a page the user hid stays hidden, with a case for both.

Tests, own-page.test.tsx (titles start `own page view`): each state; the calls counted (one a visit); focus after "Try again"; feature off, not an id; another user signing in while it waits; the title that looks like markup; the links and actions above; one `h1` and a named region. shell-personal.test.tsx (titles start `own pages menu`): order, active entry, opens in the app, feature off with pages still in the answer → none, an older answer without `personal`.

## Done when

- `pnpm test apps/client/test/own-page.test.tsx apps/client/test/shell-personal.test.tsx apps/client/test/shell-entries.test.tsx apps/client/test/shell-other-user.test.tsx apps/client/test/shared-screen.test.tsx apps/client/test/navigation.test.tsx` passes
- `pnpm bundle:report` after a build of the client: the shell's size before and after in the report (limit 350 kB gzip, not raised), and the page is in a chunk of its own
- typecheck, then lint, then check pass
- the report has `Rule 14:`, `Made of:`, `NOT FROM BLOCKS: /my/<id>:` and `Verify: shared run of TUP3S06, not run yet`

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests, together where the gate note allows it. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what you find when it is small, with a test; run typecheck, lint, check, K1 or K2 only when you changed a file they cover (the gate runs them all after you anyway). (5) `autobuild/reports/TUP3S05.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: the call without `ownWork`; `retry` or reading again on focus; the feature check left out of shell.tsx; `screen: null` drawn as an empty page; the blocks drawn outside `AnswerScreen`'s show-only surface; the answered title as HTML.
Look at the page yourself at desktop and phone width when a browser is at hand (`docs/HOWTO.md`; never `playwright install`), and stop what you start.

## Out of scope

- packages/runtime (a fault there: name it under `Deviations:`, or `STATUS: BLOCKED`); renaming, ordering, removing or building pages on the screen (`autobuild/UI_DEFERRED.md`, row TUP3), "Keep as page" (TAS11), arranging (TUP1), a landing page of one's own, a browser test (TUP3S06).
