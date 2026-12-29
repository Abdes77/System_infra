# TUI05S12b · A saved view in board, chart and figure

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Two rules of the board for every step (orders 118 and 143): every `fc.assert(...)` is awaited or returned, and every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited; the reviewer looks for both in each new or changed test. A field type this step does not know by name (main now has `legalEntity`, more will come) must never break a list, a picker, an editor or a view: it falls back to the general case, and where the step lists field types a test proves that once. Orders 159 and 160: nothing else runs beside a full verify (`tui05-checks.mjs verify` takes both heavy places). No procedure is named `bind`, `valueOf`, `toString` or `toJSON`, and `inbox.settings.bind` and `schedule.settings.bind` are not called: the oRPC client sends no request for these names. Where this step shows success after a call to the API, at least one test fakes oRPC's link under the real client, not the whole client, so that a call that sends nothing is seen.

Depends on: TUI05S07b, TUI05S12.
Can be built beside: TUI05S14, as SPEC section 5 "How a pair is built" says.

## Gate note

The gate runs this step's checks in `autobuild/plan.json`, not the full `pnpm verify` (1,000 s and more here; `autobuild/CHAIN_C.md`, difference 8). You run it once in full, when work and report are otherwise done:

1. `setsid nohup node autobuild/steps/tui05-checks.mjs verify TUI05S12b >/dev/null 2>&1 &`
2. Until it prints `exit <code> in <n> s`: `for k in $(seq 1 17); do tail -n 1 .tmp/TUI05S12b-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI05S12b-verify.log`
3. Exit 0: the report gets `Verify: exit 0 in <n> s`. Exit 1: `node autobuild/steps/tui05-checks.mjs verified TUI05S12b` says whether only known reds failed, and in which files: then the report gets `Verify: exit 1, known reds only: <files>`, and the same command runs them alone. Any other red: mend it, or, when your change cannot reach it, start again at 1; three full runs at most, then `STATUS: BLOCKED` with the files' names.
4. Change nothing under `packages/`, `apps/`, `tools/` or `e2e/` after 1: the gate compares every file with the start of the run.

**Reviewer:** changed no code: run only the step's commands. Changed product code: run the full verify once more, which replaces the log. Its line then goes into `autobuild/reports/TUI05S12b.review.md`.

**Speed:** independent commands side by side in one call; narrow test files while you build, one browser spec at a time; the full run once, at the end, in the background. The narrow commands: `pnpm test packages/blocks/test/view packages/blocks/test/board packages/blocks/test/figures packages/blocks/test/contract packages/blocks/test/standard.test.ts packages/runtime/test/nav packages/server/test/ai/builder-help.test.ts` and `pnpm test:e2e e2e/blocks-board.spec.ts e2e/home.spec.ts`. Browser and KPI runs go through `node autobuild/steps/tui05-checks.mjs heavy <command…>` (at most two heavy runs on
this machine; `heavy --alone` for a KPI or a time you report). In a worktree, everything that starts a database, a server or a browser runs through `bash autobuild/steps/tui05-iso.sh tui05s12b <command…>` (what it writes is thrown away except `.tmp`; it has its own database cluster, so never call `pg_ctlcluster` inside it).

**In every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent. No limit raised, no test skipped, retried or loosened. Every `fc.assert(…)` is awaited or returned: with fast-check 5 it answers a promise, and without `await` or `return` the test cannot fail. Every gate looks (`tui05-checks.mjs asserts <step>` does it alone); the reviewer also runs `git grep -n -E '^\s*fc\.assert\(' -- '*.test.ts' '*.test.tsx'` and looks at each hit in a file of this step. Report `autobuild/reports/TUI05S12b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`. Every
default you take: one line `- TUI05S12b:` in `docs/DECISIONS.md`. A server procedure proven missing: `STATUS: BLOCKED` with file and line, do not build it. Stop every server and process you started.

## Outcome

Board, chart and figure can show a saved view, a chart by month or by owner is drawn with names, and a total that is still being calculated says so.

## Read

- autobuild/SPEC.md sections 2 (item 3), 3 (TUI06), B2 "A view in a block", B3.1, B5, B7
- packages/blocks/src/blocks/view.ts, packages/blocks/src/blocks/list/{Component.tsx,definition.ts,settings.ts} (the example), packages/blocks/test/view/list.test.tsx
- packages/blocks/src/blocks/{board,chart,figure}/**, packages/blocks/src/blocks/list/query.ts (`fieldOf`), packages/blocks/src/fields/{FieldValue.tsx,ComputedValue.tsx} (names of people, records and units; `Filling`)
- docs/HOWTO.md "After adding or changing a block type"

## Owns

- packages/blocks/src/blocks/{board,chart,figure}/**
- packages/server/src/ai/block-catalogue.json (by `pnpm ai:catalogue`), docs/BLOCKS.md (what `pnpm check` asks for)
- the test files of B5 marked S12b
- packages/i18n/locales/en.json and the generated ar-XB.json, only when a text is really missing; docs/DECISIONS.md

## Do not change

- What the `protect` list of this step holds, and everything not under "Owns".
- The shell, the navigation, the tokens (TUI01); server code; feature keys, plans, grants, frozen contracts, existing browser specs, except what "Owns" names.
- `blocks/form/Component.tsx` and `blocks/detail/Component.tsx`: TUI09 goes first there, our calls come in S30 (SPEC section 3).
- TUI06 adds `convertMoney` to figure, chart, board and list, and the section `dataSources`, at the same time: do not restructure these files; a total is formatted in ONE function per block (SPEC section 3, "Boundary with TUI06").
- Never by hand: `ar-XB.json` (`pnpm i18n:test-language`) and `block-catalogue.json` (`pnpm ai:catalogue`).

## Interfaces

- Same rules as the list: `viewId` last in the settings, version 1 to 2, `migrate` unchanged, nothing asked without the view, needs for prefetching through the same helper.
- Chart: `groupField` from `fieldOf`, labels from `list.system.*`, ids shown as names through the hooks (B3.1).
- Chart and figure with `field_not_ready`: `<Filling>` with `TotalsState.refetch`.
- Totals: `fmt` stays the one function of the chart, `figureText(totals, settings, lang)` becomes the one of the figure (SPEC section 3, "Boundary with TUI06"). The `modes` arguments of S07b stay.

## Done when

- tests prove QU05.40 to QU05.46 for the three blocks, each named in a test title
- without the view: the text, and no recorded `records.list` or `records.totals` call, in each block and in prefetching
- a chart by `createdAt` per month and one by `ownerId` show their groups with names, no bare id
- chart and figure wait for a field being calculated and follow (fake timers)
- `pnpm ai:catalogue` run again changes nothing; frozen contract tests pass untouched
- the browser specs pass unchanged
- the step's commands and the full verify of the gate note pass, and their lines stand in the report

The gate looks for the numbers of these requirements in the titles of tests, written `QU05.7` (`QU05.52, .56 and .63` for several): `packages/blocks/test/view/blocks.test.tsx`: 40, 41, 42, 44; `packages/blocks/test/figures/groups.test.tsx`: 15, 41.

## Review

The review tries to get any `records.totals` or `records.list` call for a view the reader is not given, in each of the three blocks and in prefetching, and looks for an id printed as it is.

## Notes of the steps before

- S12: raising the version of `board`, `chart` or `kpi`/figure needs, for screens of the assistant, one entry each in `packages/server/src/assistant/screen-versions.ts` and one line `viewId: { is: 'refused' }` each in `SCREEN_REFS` (`screen-refs.ts`), with the tests of S12 extended to them; nothing else in packages/server/src/assistant (chain A's files: small, additive, no existing refusal changed). Two version tests in `packages/server/test/assistant/screens.test.ts` use the figure as a block of version 1 and need another one.
- Review of S07: the shell stood at 322.85 kB after S07, +1.58 kB over the baseline of 321.27 kB, of the 4 kB the whole track may add. Measure it (`pnpm bundle:report`) and give both numbers in the report.

## Out of scope

- The builder (S14, S15).
