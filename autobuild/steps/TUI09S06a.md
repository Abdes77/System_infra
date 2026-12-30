# TUI09S06a · History of a record in the browser: useRecordHistory

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: nothing of this track. Steps are built one after the other in one tree (docs/DECISIONS.md, "TUI09 plan").

## Gate note

The gate does not run `pnpm verify` (it takes 1,000 s and more here; `autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node autobuild/steps/tui09-checks.mjs static` (typecheck, lint and check side by side) and `node autobuild/steps/tui09-checks.mjs verified TUI09S06a`. So you run
the full verify once, when work and report are otherwise done (`pg_ctlcluster 16 main start` first):

0. Before EACH full verify (the reviewer's too), with no test, browser run or server of yours running, rebuild the local test database `erp_test`, and only that one; it grows with every run and slows cases into their time limits (`autobuild/FINDINGS.md`, T09F): `su postgres -c 'psql -c "drop database erp_test"' && pnpm db:setup && pnpm db:migrate`. No `with (force)`: a refusal means something still runs; find and end what you started. Nothing else runs beside the verify.
1. `node autobuild/steps/tui09-checks.mjs start TUI09S06a verify` starts it detached; `node autobuild/steps/tui09-checks.mjs wait TUI09S06a verify`, repeated until it prints `exit <code> in <n> s`. The log holds only for the code as it was from start to end: change no product file meanwhile or after.
2. `exit 0`: the report gets the line `Verify: exit 0 in <n> s`.
3. Another code: `node autobuild/steps/tui09-checks.mjs verified TUI09S06a` says whether only known reds failed (by file, title and kind of error, `KNOWN` in the script; an `Errors` line is never one). Only those: run each file alone with `pnpm test <file>`; the report gets `Verify: exit <c> in <n> s, known reds only` and
   `Alone: <file> exit 0` for each; the check runs them alone again itself. Anything else: repair and start again at 1, three full runs at most, then `STATUS: BLOCKED`.

**Reviewer:** if you changed nothing outside `autobuild/` and `docs/`, do not run the full verify; the builder's log still holds. If you changed code, run it once as `node autobuild/steps/tui09-checks.mjs start TUI09S06a review-verify` (`wait` the same) and put the `Verify:` line (and `Alone:` lines) into `TUI09S06a.review.md`. Never touch the builder's log or report.

**Side by side:** `static` and a few test files may run together (4 CPUs). The full verify, a browser run, a seed and a KPI run each alone (they share database, ports and time limits), and never `node tools/verify.mjs --only …` beside a full verify: it empties `.tmp/verify/`, where the full run writes.

**Rules that hold in every step:** every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail; the reviewer runs `git grep -n -E '^\s*fc\.assert\(' -- '*.test.ts' '*.test.tsx'`); every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited, and the reviewer looks for one that is not in every new or changed spec (board order 143); git only to read (`diff`, `show`, `log`, `status`), never `autobuild/ab.mjs`, no `playwright install`, no other agent. No limit raised, nothing skipped, retried or loosened. Report: `autobuild/reports/TUI09S06a.md`, line 1 `STATUS: DONE` or
`STATUS: BLOCKED`. Every default you take: one line for `docs/DECISIONS.md` (3 MB: never open it whole; add your lines under the heading "Final build, track TUI09", found with `grep -n`). A server procedure proven missing: `STATUS: BLOCKED` with the proof, do not build it. Stop every server and process you started.

**Every review runs, it does not only read** (chain session, 24 December 2026): the reviewer runs the step's own tests again whether or not it changed anything, tries to break the step with cases of its own (at least three, beyond the builder's), follows each new or changed function, setting, event and procedure to ALL its callers, and lists what it ran, tried and read in `TUI09S06a.review.md` under `Ran:`, `Tried:` and `Read:`. Only the one full verify is not repeated when no product file changed, because its log is tied to the content of the code.

## What is there already

The hook was built in the first attempt and its own checks passed; the full verify was red for a fault of the merge of main (part 2 below). The work is saved: apply it first with `git apply --index autobuild/failed/TUI09S06.patch` (without the index if git refuses that; leave out the old report), then look through it as if it were yours. The old report is in that patch: read "For the next step".

## Outcome

Blocks can read who changed which field of a record and when, page by page: `useRecordHistory` of
`@erp/blocks` answers from the server's `records.history`. Today only the server procedure exists
(`docs/DECISIONS.md`, line "T07C plan: T03 did not add `useRecordHistory`"). The timeline of the next step
merges it with the comments. Nothing on screen changes yet.

**Part 2, the merge of main.** Main's table `SCREEN_REFS` must name every setting of the blocks the assistant may put on a screen, and this track added three before the merge: `createLabel` of `list` (TUI09S03), `showDelete` of `detail` and `tabs[].feature` of `tabs` (TUI09S04). `packages/server/test/assistant/screens.test.ts` is red until each is classified.

## Read

- packages/server/src/assistant/screen-refs.ts, `checkScreen` in screens.ts, screen-tools.ts around line 89; packages/server/test/assistant/screens.test.ts

- autobuild/SPEC.md, QU09.1
- packages/blocks/src/hooks.ts: the timeline part (`TimelineState`, `TimelineAccess`, `useTimeline`), `BlockRuntime`, `usePrint`
- packages/runtime/src/data/timeline.ts (first 130 lines: the pattern to copy, type check included), `src/data/keys.ts`
- packages/runtime/src/data/RuntimeDataProvider.tsx lines 105 to 170, 589 to 640, 1020 to 1150
- packages/runtime/src/device/persist.ts lines 55 to 80 (`shapeOf`)
- packages/api-contract/src/schemas/records.ts lines 20 to 75; contract/records.ts, `history`
- packages/runtime/test/timeline.test.tsx (first 200 lines) and test/data/helpers.tsx

## Owns

- packages/blocks/src/hooks.ts, src/index.ts (added exports and one optional member of `BlockRuntime`)
- packages/runtime/src/data/history.ts (new), src/data/keys.ts, src/data/RuntimeDataProvider.tsx, src/data/index.ts if it lists exports
- packages/blocks/test/record-history.test.tsx (new), packages/runtime/test/history.test.tsx (new), test/data/helpers.tsx (added helper only)
- packages/server/src/assistant/screen-refs.ts (three entries, nothing else in packages/server/src); packages/server/test/assistant/{screens.test.ts,fixtures/screens/every-block.json}, packages/runtime/test/render/answer-screen.test.tsx (what follows from the three entries, no more)
- docs/DECISIONS.md: `- TUI09S06a:` lines at its end

## Do not change

- What the `protect` list of this step holds, and everything not under "Owns": the frozen contract tests, `docs/contracts`, `docs/design`, `docs/plan`, `docs/REQUIREMENTS.md`, `tools/checks`, `tools/accept`, the
  configurations of the test runners, existing browser specs, `.claude/`, `autobuild/` except your report.
- `blocks/form/Component.tsx` and `blocks/detail/Component.tsx`, unless "Owns" names them (TUI09S01 to S04 only: TUI05 and TUI06 build on them).
- The shared shell, the navigation and the tokens (`apps/`, `packages/ui`, `packages/runtime/src/nav`, `src/render`): track TUI01 alone changes them.
- No CRM word outside `templates/crm`; no right worked out on the screen; blocks read data only through the hooks of `@erp/blocks`; texts from the catalog; `start`/`end`; colours from tokens.

## Interfaces

- Provides, from `@erp/blocks`: `HistoryEntry` (`{ version, at, action: 'create' | 'update' | 'delete', actor: { userId: string | null, staff,
  system }, changes: Record<fieldId, [old | null, new | null]>, cause? }`), `HistoryState` (`{ entries, isLoading, error: BlockDataError | null,
  hasMore, loadMore(): void, refetch(): void }`), `useRecordHistory(typeId: string, id: string | null): HistoryState | null`. `BlockRuntime` gains the
  optional hook member `useRecordHistory?(typeId, id): HistoryState`. The wrapper is null when the member is absent; the member never
  appears or disappears within one runtime, so the hook order is stable (as `useReports` explains).
- `historyKey(tenantId, typeId, id)` = `[...typeKey(tenantId, typeId), 'history', id, 'pages']`: six members, so it starts with the type's
  prefix (a save, a change feed event or a refetch of the type refreshes it) and `shapeOf` never stores it.
- Runtime: an infinite query of `api.records.history({ typeId, id, limit: 25, cursor? })`; the next page while `nextCursor` is present;
  enabled only with an id; a null id is `{ entries: [], isLoading: false, error: null, hasMore: false }` with calls that do nothing. The member exists when `me.features`
  holds `records.history` and the client has `records.history`. Errors go through `toDataError`.
- A type check like `TIMELINE_ENTRY_MATCHES_CONTRACT` between `HistoryEntry` and the contract's entry.

- Part 2, decided: `createLabel` is `text` (it is free text a person reads, so it is checked like every label). `tabs[].feature` is `refused` (free text by its schema, no use on a made screen). `showDelete` is `refused`, stricter than the first attempt's proposal `plain`: the assistant never proposes a screen that offers to delete a record. A refused setting is not told to the model. No limit, check or existing expectation is loosened: a changed expectation follows from a new entry and is listed in the report under `Expectations changed:` with its reason.

## Done when

- `pnpm test packages/server/test/assistant packages/runtime/test/render/answer-screen.test.tsx packages/blocks/test/screen-settings.test.ts` passes, with a case each: a made screen that sets `showDelete` or a tab's `feature` is refused, and a `createLabel` is treated as free text (a person who may not see what it holds loses it as any label)

- `pnpm test packages/blocks/test/record-history.test.tsx packages/runtime/test/history.test.tsx packages/runtime/test/timeline.test.tsx packages/runtime/test/device packages/blocks/test/contract` passes, with these cases:
  null without the key, null without the procedure, first page, `loadMore`, end of the pages, a refusal as `error` and `refetch` after it, a null id asks nothing, another tenant
  never sees the first one's entries, `updateRecord` of the type refreshes the history, and the device copy holds no history (as timeline.test.tsx proves it for the timeline)
- `packages/blocks/test/contract/hooks.test.tsx` is unchanged and green
- the shell does not grow by more than 1 kB: say in the report under `K6:` what was added to the start bundle and why it is small (no run of `pnpm kpi:k6` needed)
- the gate note's full verify is done and its lines stand in the report

**Reviewer:** part 2 decides what the assistant may write, so review it as a question of permissions (CLAUDE.md): read `checkScreen`, `trimScreen` and the removal of free text for the three settings, plant one fault per entry (each must turn a test red), and undo them; list them under `Planted:`.

## Out of scope

- Any block, any screen, any change of the server procedure (T07C and T03 built it).
