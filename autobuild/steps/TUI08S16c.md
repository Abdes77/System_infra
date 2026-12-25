# TUI08S16c · Pictures of every screen in its main states

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI08S16b. Not pre-built (spec section 10).
Requirements: QU08.20. The checks of the gate, each under ten minutes: .

## Gate note

The gate does not run `pnpm verify`: this step changes no product code and no test, and TUI08S17 runs it first thing on the finished tree. It runs the checks of the plan and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`
(a few minutes). Report: `autobuild/reports/TUI08S16c.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no other agent, no server left running. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`.

## Outcome

Pictures of the ten screens in their main states, desktop and phone, lie ready for the owner, each with one sentence.

## Read

- autobuild/SPEC.md: sections 3 and 4
- e2e/plan-pages.ts, e2e/admin/plans-billing.spec.ts, e2e/plan-and-settings.spec.ts (how to reach each state); `test:pictures` in package.json when TUI01 brought it
- autobuild/specs/TUI08/facts/design.md, only the sections of the boards named in section 4 of the spec

## Owns

- tools/pictures/tui08.mjs (new; or `e2e/pictures/tui08.shots.ts` when `test:pictures` exists), autobuild/reports/TUI08-screens/*.jpg
- docs/DECISIONS.md: lines `- TUI08S16c: ...` at the end

## Do not change

- Product code, tests, texts. A defect seen in a picture is listed in the report with the step it belongs to, not repaired.
- What the step's `protect` list holds: the frozen contract tests and `docs/contracts`, migrations, `docs/design`, `docs/plan`, the checks and the configurations of the test runners, the shared shell and tokens, `autobuild/` except your report and its pictures.

## How

- `pnpm dev:stack --target e2e`, detached; the script opens each of the ten screens in its main states (data, empty or none, error, read-only or no permission, drawer or confirm step) at 1440 by 900 and 390 by 844, plus each screen once in `ar-XB`; states are made by answering the call in the browser. JPEG, quality 70, names `<nn>-<screen>-<state>-<desktop|phone>.jpg`. Stop the stack.
- Look at each picture, a few at a time, and write its sentence at once.

## Done when

- at least 40 pictures and at most 6 MB, every one of the ten screens at both widths
- the report lists each picture with one sentence, and every difference from its board with the reason
- the stack is stopped; `git status` shows only the script, the pictures and the report

## Out of scope

- Repairs. Measurements (TUI08S17).
