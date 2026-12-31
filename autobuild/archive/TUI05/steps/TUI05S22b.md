# TUI05S22b · The proposal: its changes and its problems

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Two rules of the board for every step (orders 118 and 143): every `fc.assert(...)` is awaited or returned, and every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited; the reviewer looks for both in each new or changed test. A field type this step does not know by name (main now has `legalEntity`, more will come) must never break a list, a picker, an editor or a view: it falls back to the general case, and where the step lists field types a test proves that once. Orders 159 and 160: nothing else runs beside a full verify (`tui05-checks.mjs verify` takes both heavy places). No procedure is named `bind`, `valueOf`, `toString` or `toJSON`, and `inbox.settings.bind` and `schedule.settings.bind` are not called: the oRPC client sends no request for these names. Where this step shows success after a call to the API, at least one test fakes oRPC's link under the real client, not the whole client, so that a call that sends nothing is seen.

Depends on: TUI05S22.

## Gate note

The gate runs this step's checks in `autobuild/plan.json`, not the full `pnpm verify` (1,000 s and more here; `autobuild/CHAIN_C.md`, difference 8). You run it once in full, when work and report are otherwise done:

1. `setsid nohup node autobuild/steps/tui05-checks.mjs verify TUI05S22b >/dev/null 2>&1 &`
2. Until it prints `exit <code> in <n> s`: `for k in $(seq 1 17); do tail -n 1 .tmp/TUI05S22b-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI05S22b-verify.log`
3. Exit 0: the report gets `Verify: exit 0 in <n> s`. Exit 1: `node autobuild/steps/tui05-checks.mjs verified TUI05S22b` says whether only known reds failed, and in which files: then the report gets `Verify: exit 1, known reds only: <files>`, and the same command runs them alone. Any other red: mend it, or, when your change cannot reach it, start again at 1; three full runs at most, then `STATUS: BLOCKED` with the files' names.
4. Change nothing under `packages/`, `apps/`, `tools/` or `e2e/` after 1: the gate compares every file with the start of the run.

**Reviewer:** changed no code: run only the step's commands. Changed product code: run the full verify once more, which replaces the log. Its line then goes into `autobuild/reports/TUI05S22b.review.md`.

**Speed:** independent commands side by side in one call; narrow test files while you build, one browser spec at a time; the full run once, at the end, in the background. The narrow commands: `pnpm test packages/builder/test/assist packages/builder/test/access packages/builder/test/preview` and `pnpm test:e2e e2e/builder-flow.spec.ts`. Browser and KPI runs go through `node autobuild/steps/tui05-checks.mjs heavy <command…>` (at most two heavy runs on
this machine; `heavy --alone` for a KPI or a time you report). In a worktree, everything that starts a database, a server or a browser runs through `bash autobuild/steps/tui05-iso.sh tui05s22b <command…>` (what it writes is thrown away except `.tmp`; it has its own database cluster, so never call `pg_ctlcluster` inside it).

**In every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent. No limit raised, no test skipped, retried or loosened. Every `fc.assert(…)` is awaited or returned: with fast-check 5 it answers a promise, and without `await` or `return` the test cannot fail. Every gate looks (`tui05-checks.mjs asserts <step>` does it alone); the reviewer also runs `git grep -n -E '^\s*fc\.assert\(' -- '*.test.ts' '*.test.tsx'` and looks at each hit in a file of this step. Report `autobuild/reports/TUI05S22b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`. Every
default you take: one line `- TUI05S22b:` in `docs/DECISIONS.md`. A server procedure proven missing: `STATUS: BLOCKED` with file and line, do not build it. Stop every server and process you started.

## Outcome

A person reads, line by line, what would change and what is wrong with it, before anything has changed.

## Read

- autobuild/SPEC.md sections 2 (item 6), C2 "Reading the proposal" and QU05.89, C3.3, C3.5, C4, C5
- autobuild/designs/vanyre (board 25, the AI card)
- packages/builder/src/Builder.tsx, packages/builder/src/assist/**, packages/builder/test/assist/{panel.test.tsx,logic.test.ts}

## Owns

- packages/builder/src/assist/ProposalView.tsx (new), packages/builder/src/assist/parts.tsx, packages/builder/src/Builder.tsx (the main area while a proposal is open)
- packages/builder/test/assist/proposal.test.tsx (new)
- packages/i18n/locales/en.json and the generated ar-XB.json, only when a text is really missing; docs/DECISIONS.md

## Do not change

- What the `protect` list of this step holds, and everything not under "Owns".
- The shell, the navigation, the tokens (TUI01); server code; feature keys, plans, grants, frozen contracts, existing browser specs, except what "Owns" names.
- Never by hand: `ar-XB.json` (`pnpm i18n:test-language`) and `block-catalogue.json` (`pnpm ai:catalogue`).

## Interfaces

- Layout, states, focus, `data-slot` and texts as in C3.3; under a "Changed" line the parts of `changedParts`; roles removed or widened and a newly stored result stand in the group "Read this before you apply".
- "Apply to the draft", its tick and the page are not there yet: "Discard" and "Change the request" are (S24 adds the rest).

## Done when

- `proposal.test.tsx` proves QU05.77 to QU05.81, each named in a test title
- HTML, Markdown and links in summary, names and messages stay text
- a change the summary hides is in the list; an update names what it adds, changes and removes
- the view loads only when first needed; `pnpm bundle:report` exits 0, numbers in the report
- nothing is sent to the draft in any test of this step
- a case QU05.95: the proposal by keyboard alone, with every control found by `getByRole` and its name, in `en` and in `ar-XB`: the browser suite scans only the states SPEC section 4 names
- the step's commands and the full verify of the gate note pass, and their lines stand in the report

The gate looks for the numbers of these requirements in the titles of tests, written `QU05.7` (`QU05.52, .56 and .63` for several): `packages/builder/test/assist/proposal.test.tsx`: 77-81, 95.

## Notes of the steps before

- S20: an edit typed while an apply is on its way is saved after it with its whole page and would replace the change of the proposal on that page. Only QU05.80 (the sections cannot be used while a proposal is open) prevents this: test it.

## Out of scope

- The proposed page and Apply (S24).
