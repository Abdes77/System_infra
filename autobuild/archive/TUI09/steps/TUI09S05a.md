# TUI09S05a · Calendar: two faults, a source nobody may read and a phone that scrolls sideways

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI09S05. Steps are built one after the other in one tree (docs/DECISIONS.md, "TUI09 plan").

## Gate note

The gate does not run `pnpm verify` (it takes 1,000 s and more here; `autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node autobuild/steps/tui09-checks.mjs static` (typecheck, lint and check side by side) and `node autobuild/steps/tui09-checks.mjs verified TUI09S05a`. So you run
the full verify once, when work and report are otherwise done (`pg_ctlcluster 16 main start` first):

0. Before EACH full verify (the reviewer's too), with no test, browser run or server of yours running, rebuild the local test database `erp_test`, and only that one; it grows with every run and slows cases into their time limits (`autobuild/FINDINGS.md`, T09F): `su postgres -c 'psql -c "drop database erp_test"' && pnpm db:setup && pnpm db:migrate`. No `with (force)`: a refusal means something still runs; find and end what you started. Nothing else runs beside the verify.
1. `node autobuild/steps/tui09-checks.mjs start TUI09S05a verify` starts it detached; `node autobuild/steps/tui09-checks.mjs wait TUI09S05a verify`, repeated until it prints `exit <code> in <n> s`. The log holds only for the code as it was from start to end: change no product file meanwhile or after.
2. `exit 0`: the report gets the line `Verify: exit 0 in <n> s`.
3. Another code: `node autobuild/steps/tui09-checks.mjs verified TUI09S05a` says whether only known reds failed (by file, title and kind of error, `KNOWN` in the script; an `Errors` line is never one). Only those: run each file alone with `pnpm test <file>`; the report gets `Verify: exit <c> in <n> s, known reds only` and
   `Alone: <file> exit 0` for each; the check runs them alone again itself. Anything else: repair and start again at 1, three full runs at most, then `STATUS: BLOCKED`.

**Reviewer:** if you changed nothing outside `autobuild/` and `docs/`, do not run the full verify; the builder's log still holds. If you changed code, run it once as `node autobuild/steps/tui09-checks.mjs start TUI09S05a review-verify` (`wait` the same) and put the `Verify:` line (and `Alone:` lines) into `TUI09S05a.review.md`. Never touch the builder's log or report.

**Side by side:** `static` and a few test files may run together (4 CPUs). The full verify, a browser run, a seed and a KPI run each alone (they share database, ports and time limits), and never `node tools/verify.mjs --only …` beside a full verify: it empties `.tmp/verify/`, where the full run writes.

**Rules that hold in every step:** every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail; the reviewer runs `git grep -n -E '^\s*fc\.assert\(' -- '*.test.ts' '*.test.tsx'`); every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited, and the reviewer looks for one that is not in every new or changed spec (board order 143); git only to read (`diff`, `show`, `log`, `status`), never `autobuild/ab.mjs`, no `playwright install`, no other agent. No limit raised, nothing skipped, retried or loosened. Report: `autobuild/reports/TUI09S05a.md`, line 1 `STATUS: DONE` or
`STATUS: BLOCKED`. Every default you take: one line for `docs/DECISIONS.md` (3 MB: never open it whole; add your lines under the heading "Final build, track TUI09", found with `grep -n`). A server procedure proven missing: `STATUS: BLOCKED` with the proof, do not build it. Stop every server and process you started.

**Every review runs, it does not only read** (chain session, 24 December 2026): the reviewer runs the step's own tests again whether or not it changed anything, tries to break the step with cases of its own (at least three, beyond the builder's), follows each new or changed function, setting, event and procedure to ALL its callers, and lists what it ran, tried and read in `TUI09S05a.review.md` under `Ran:`, `Tried:` and `Read:`. Only the one full verify is not repeated when no product file changed, because its log is tied to the content of the code.

## Outcome

A person who may not read a calendar's only source sees nothing untrue, and on a phone the page does not scroll sideways and the month still says what stands on a day.

## Read

- autobuild/SPEC.md, QU09.20, QU09.25
- packages/blocks/src/blocks/calendar/{settings.ts,definition.ts,Component.tsx}; packages/blocks/test/calendar/{component,look}.test.tsx, helpers
- packages/config/src/resolve.ts from "What `prune` gives" to the end of the walk over blocks, packages/config/src/solo-settings.ts and the tests that hold them (`grep -rln "prune\|solo-settings" packages/*/test`)
- where a block's settings are parsed and the text `errors.blockMigrate` is shown (`grep -rn blockMigrate packages apps --include=*.ts*`)
- e2e/blocks-calendar.spec.ts and the gallery's calendar page in templates/ (how the page is reached)

## Owns

- packages/blocks/src/blocks/calendar/**; packages/blocks/test/calendar/{hidden-source,phone}.test.tsx (new)
- e2e/calendar-phone.spec.ts (new, at most 5 s of wall time); packages/i18n/locales/en.json, ar-XB.json generated, only if no fitting text exists; docs/BLOCKS.md; docs/DECISIONS.md: `- TUI09S05a:` lines

## Do not change

- What the `protect` list of this step holds, and everything not under "Owns": the frozen contract tests, `docs/contracts`, `docs/design`, `docs/plan`, `docs/REQUIREMENTS.md`, `tools/checks`, `tools/accept`, the
  configurations of the test runners, existing browser specs, `.claude/`, `autobuild/` except your report.
- `blocks/form/Component.tsx` and `blocks/detail/Component.tsx`, unless "Owns" names them (TUI09S01 to S04 only: TUI05 and TUI06 build on them).
- The shared shell, the navigation and the tokens (`apps/`, `packages/ui`, `packages/runtime/src/nav`, `src/render`): track TUI01 alone changes them.
- No CRM word outside `templates/crm`; no right worked out on the screen; blocks read data only through the hooks of `@erp/blocks`; texts from the catalog; `start`/`end`; colours from tokens.

## Interfaces

- **Fault 1, reported by a reviewer of TUI17 and NOT reproduced:** a member who may not read the only source's type, or from whom its start, end or status field is hidden, gets "This block cannot be shown: its settings could not be upgraded." Cause by that report: `packages/config/src/resolve.ts` takes the source out for the hidden field and the block refuses an empty list. Reproduce it first through the real path (the resolver over a page with one source, then the block), for each of: type not readable, start hidden, end hidden, a when-field hidden, one of two sources hidden. Write under `Reproduced:` what really happens in each.
- Right is: with one readable source left, the calendar shows that one; with none, nothing is shown, or the catalog's own sentence for a missing right. Never a sentence about settings.
- `packages/config/src/resolve.ts` is shared and decides what hidden data reaches the browser: do NOT change it here. When the repair can stand in the calendar block without letting the builder save a calendar with no source, make it there, red test first. When it belongs in `resolve.ts`, change nothing for fault 1 and write under `Resolve:` the smallest change you propose, every caller, and which other blocks with a required list have the same fault; the track session agrees it with the chain session. That is not a reason for `STATUS: BLOCKED`.
- **Fault 2, measured in Chromium in main's code:** the block makes the page scroll sideways by 2 px at 390 and 12 px at 320 wide, and the month shows no titles on a phone. TUI09S05 may have changed the figures: measure `document.documentElement.scrollWidth - clientWidth` at both widths first, in month, week and agenda view, in English and in the right-to-left test language, and write them under `Before:` and `After:`.
- Repair: no sideways scroll of the page at 390 and at 320 px; the card scrolls inside itself. The month on a phone shows the titles, or a short form that is stated in docs/BLOCKS.md and tested (for example a dot and the number, each day still named for the screen reader, and the day's titles one press away).
- The settings, events, data attributes, keys and roles of the calendar stay; existing tests stay unchanged; the look at desktop width stays as TUI09S05 left it.

## Done when

- `pnpm test packages/blocks/test/calendar packages/blocks/test/standard.test.ts` passes, no existing test changed; each new case was red before its repair (say how you saw it)
- `pnpm test:e2e e2e/calendar-phone.spec.ts e2e/blocks-calendar.spec.ts e2e/a11y/calendar.spec.ts` passes, the last two unchanged; the new spec asks at 390 and 320 px for no sideways scroll and for the titles or the short form
- the report has `Reproduced:`, `Before:`, `After:`, `Resolve:` ("nothing" when the repair stands in the block) and `Browser seconds: <n>` of the new spec
- the gate note's full verify is done and its lines stand in the report

## Out of scope

- `packages/config`, TUI17's Meetings page, a new view or setting.
