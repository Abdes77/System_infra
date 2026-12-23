# TUI05S07b · Calculated fields on the board

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI05S07.
Can be built beside: TUI05S08, as SPEC section 5 "How a pair is built" says.

## Gate note

The gate runs this step's checks in `autobuild/plan.json`, not the full `pnpm verify` (1,000 s and more here; `autobuild/CHAIN_C.md`, difference 8). You run it once in full, when work and report are otherwise done:

1. `setsid nohup node autobuild/steps/tui05-checks.mjs verify TUI05S07b >/dev/null 2>&1 &`
2. Until it prints `exit <code> in <n> s`: `for k in $(seq 1 17); do tail -n 1 .tmp/TUI05S07b-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI05S07b-verify.log`
3. Exit 0: the report gets `Verify: exit 0 in <n> s`. Exit 1: `node autobuild/steps/tui05-checks.mjs verified TUI05S07b` says whether only known reds failed, and in which files: then the report gets `Verify: exit 1, known reds only: <files>`, and the same command runs them alone. Any other red: mend it, or, when your change cannot reach it, start again at 1; three full runs at most, then `STATUS: BLOCKED` with the files' names.
4. Change nothing under `packages/`, `apps/`, `tools/` or `e2e/` after 1: the gate compares every file with the start of the run.

**Reviewer:** changed no code: run only the step's commands. Changed product code: run the full verify once more, which replaces the log. Its line then goes into `autobuild/reports/TUI05S07b.review.md`.

**Speed:** independent commands side by side in one call; narrow test files while you build, one browser spec at a time; the full run once, at the end, in the background. The narrow commands: `pnpm test packages/blocks/test/computed-board.test.tsx packages/blocks/test/computed-display.test.tsx packages/blocks/test/board` and `pnpm test:e2e e2e/blocks-board.spec.ts`. Browser and KPI runs go through `node autobuild/steps/tui05-checks.mjs heavy <command…>` (at most two heavy runs on
this machine; `heavy --alone` for a KPI or a time you report). In a worktree, everything that starts a database, a server or a browser runs through `bash autobuild/steps/tui05-iso.sh tui05s07b <command…>` (what it writes is thrown away except `.tmp`; it has its own database cluster, so never call `pg_ctlcluster` inside it).

**In every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent. No limit raised, no test skipped, retried or loosened. Report `autobuild/reports/TUI05S07b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`. Every
default you take: one line `- TUI05S07b:` in `docs/DECISIONS.md`. A server procedure proven missing: `STATUS: BLOCKED` with file and line, do not build it. Stop every server and process you started.

## Outcome

Board cards and column sums show calculated values, with their marks, and wait for a field that is still being calculated.

## Read

- autobuild/SPEC.md sections 3 (TUI06), A2 "List, board, detail", A3.2, A5
- packages/blocks/src/blocks/board/{Component.tsx,model.ts}
- packages/blocks/src/blocks/list/Component.tsx (the example), packages/blocks/src/fields/{computed.ts,ComputedValue.tsx}, packages/blocks/test/computed-display.test.tsx

## Owns

- packages/blocks/src/blocks/board/{Component.tsx,model.ts}
- packages/blocks/test/computed-board.test.tsx (new)
- packages/i18n/locales/en.json and the generated ar-XB.json, only when a text is really missing; docs/DECISIONS.md

## Do not change

- What the `protect` list of this step holds, and everything not under "Owns".
- The shell, the navigation, the tokens (TUI01); server code; feature keys, plans, grants, frozen contracts, existing browser specs, except what "Owns" names.
- `blocks/form/Component.tsx` and `blocks/detail/Component.tsx`: TUI09 goes first there, our calls come in S30 (SPEC section 3).
- TUI06 adds `convertMoney` to figure, chart, board and list, and the section `dataSources`, at the same time: do not restructure these files; a total is formatted in ONE function per block (SPEC section 3, "Boundary with TUI06").
- Never by hand: `ar-XB.json` (`pnpm i18n:test-language`) and `block-catalogue.json` (`pnpm ai:catalogue`).

## Interfaces

- The parts of S07 (`useRowComputed`, `ComputedValue`, `ComputedNotes`, `Filling`, `queryable`), nothing copied.
- `formatSum(money, lang)` in `board/model.ts` becomes the one function of the sums, nothing else moves (SPEC section 3, "Boundary with TUI06").

## Done when

- `computed-board.test.tsx` proves QU05.10, .11, .13, .14 and .15 for the board
- "empty" on a card is judged on the shown value
- existing tests of the board and `pnpm test:e2e e2e/blocks-board.spec.ts` pass unchanged
- the step's commands and the full verify of the gate note pass, and their lines stand in the report

The gate looks for the numbers of these requirements in the titles of tests, written `QU05.7` (`QU05.52, .56 and .63` for several): `packages/blocks/test/computed-board.test.tsx`: 10, 11, 13, 14, 15.

## Out of scope

- `viewId` (S12b); settings and definition.
