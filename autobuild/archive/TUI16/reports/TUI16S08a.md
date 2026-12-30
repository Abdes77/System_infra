STATUS: DONE

Every "Done when" item holds.

Verify: exit 0 in 6061 s

**Changed after that run:** one test file, `packages/blocks/test/money/chart-units.test.tsx` (the titles "two decimals",
"no decimals" and "three decimals" are written out instead of `it.each` with `%s`; same cases, same assertions), plus one line in
`docs/DECISIONS.md` and this report. No product file differs from what the run covered. Per order 995 the full verify was not run
again. Run on the changed test since: the file alone (5 passed), the three block test folders (249 passed), `typecheck`, `lint`,
`check` (each `rc=0`) and the step's `titles` and `shell` checks.

The 6061 s run (29 December, 12:42 to 14:23 UTC, the first full run of this work after the second merge of main):
`Test Files 3188 passed | 39 skipped (3227)`, `Tests 142663 passed | 86 skipped (142749)`. No red test. The two tests of
`builder-portal-roles.test.ts` that the brief names passed (15 tests in that file), and so did `blocks-side-effects.test.ts`.

## Done when

1. `pnpm verify` exits 0: YES, the line above (`verify: ok in 6059.8 s`).

2. `chart-units.test.tsx` holds "two decimals", "no decimals", "three decimals", "a converted total", "a count stays as it is":
   `node autobuild/steps/tui16-checks.mjs titles packages/blocks/test/money/chart-units.test.tsx 'two decimals' 'no decimals'
   'three decimals' 'a converted total' 'a count stays as it is'` : `tui16-checks titles: 5 titles`.
   Red before the repair, shown again with the new titles (the drawing was given `rows={rows}` for one run, then the file was put
   back): `Tests 3 failed | 2 passed (5)`
   - "two decimals": `expected 16000 to be less than 301` (axis in minor units against a table of 150.5)
   - "three decimals": `expected 160000 to be less than 301`
   - "a converted total": `expected 140000 to be less than 2469`
   - "no decimals" and "a count stays as it is" passed, as expected.
   The red run stops at the axis. With the repair the axis and the shown tooltip both match the table (bar, line and pie for the
   three currencies; bar for the converted total and the count). The tooltip does show in the test's DOM: the test turns off
   `ResizeObserver`, gives the Recharts wrapper a size and hovers it.

3. `pnpm test packages/blocks/test/chat packages/blocks/test/figures packages/blocks/test/money` : `Test Files 10 passed (10)`,
   `Tests 249 passed (249)`. `figures.test.tsx` and `converted.test.tsx` are unchanged.

4. "nothing of the chat is left for the next person": YES, in two files
   (`pnpm test packages/runtime/test/data/chat-owner.test.tsx apps/client/test/chat.test.tsx` : `Tests 8 passed (8)`).
   - `packages/runtime/test/data/chat-owner.test.tsx`: the real `RuntimeDataProvider` and the chat block. It covers question,
     answer, conversation title, list entry, a half-typed question, a late answer of the first, and that the list is read once
     more for the second. It was green at once. To show it can fail, the first attempt set `key={tenure}` of `MeGate` in
     `RuntimeDataProvider.tsx` to `key="same"` locally: the test failed at `not.toContain('of the first')`. The file was put back.
   - `apps/client/test/chat.test.tsx`: the panel of "Ask" with the real shell and router. It first asserts that the five texts of
     the first person are in the page, then that none is after the switch and after the late answer. **It has not been seen red.**
     I removed locally, together, the per-user key of `AppRuntime`, the shell's `waiting` state, `key={tenure}` and the client's
     reset of the active queries: it still passed, so the app has at least one more path that draws the panel anew. All files
     were put back (`git status` shows nothing in `apps/client/src` or `packages/runtime/src`). The brief asks for that proof
     only of the provider test above.

5. `node autobuild/steps/tui16-checks.mjs shell 346 chat-block conversation-list answer-chart` : `first load 345.13 kB of 346,
   nothing of the chat in it; found in chunks: chat-block, conversation-list, answer-chart`.

## What the step changes

- `packages/blocks/src/blocks/chart/query.ts`: exported pure `drawnRows` (moved from `chat/parts/chart-figures.ts`, no second copy).
- `packages/blocks/src/blocks/chart/Component.tsx`: only the drawing gets `drawnRows(...)`; table, notes and left-over amounts
  keep the minor units.
- `packages/blocks/src/blocks/chat/parts/chart-figures.ts`: uses the shared helper.
- `packages/blocks/src/blocks/chat/AnswerParts.tsx`: the lazy chart component is made with the first chart, not at import.
- The new tests named above; lines in `docs/DECISIONS.md`.
- `autobuild/handoff/TUI16/TUI16S08a.patch` is deleted, as the brief says.

Existing code (rules 14 and 15): platform code, so no package search; the helper and the `Boundary.tsx` pattern of a cached lazy
component were reused.

## Earlier runs, for the record

The first build of this step (in the patch, before the second merge of main) ended BLOCKED: two full runs, 3868 s and 3922 s,
each with `Tests 2 failed | 115808 passed`, both "TUI02-F1" tests of `builder-portal-roles.test.ts` (the first ran over 5000 ms
under load, 5219 and 5146 ms; alone the file passed, 13 of 13). A run before them was stopped by the tool's limit at 3599.6 s and
had shown `tools/bundle/test/blocks-side-effects.test.ts` red on `AnswerParts.tsx` (main's guard against S07's code), which the
`AnswerParts.tsx` change above repairs. All of these are green in the 6061 s run.

Deviations:
- `AnswerParts.tsx` changed, which the brief did not foresee (main's guard against a call at import).
- The full verify takes about 101 minutes on this machine, well over the 20 to 35 minutes and the 3600000 ms the brief gives.

Skipped: none (no live check in this step). No server of this step is left running.
