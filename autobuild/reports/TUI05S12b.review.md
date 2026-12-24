# TUI05S12b review: a saved view in board, chart and figure

Verdict: ships. No way found to see, order, filter, group or total by something hidden. Three small faults in the names of a chart's groups repaired, and holes in the tests closed.

Verify: the shared full verify named in the step's report ran after this review, on the reviewed files.

## What I changed

1. **Low, repaired: blank group names.** `records.labels` answers `''` for a record whose label field is hidden from the reader (`packages/records/src/store/labels.ts`). The chart then drew groups without any name, not to be told apart, against the step's own decision line. They are "Unnamed (n)" now (`chart/names.ts`). Test: `groups.test.tsx`, "records whose label is hidden from the reader are told apart, not blank".
2. **Low, repaired: an id of a field type the code does not know was printed as it is.** A later type of ids (as `legalEntity` was) would have shown bare ids in a chart. A key that is an id is "Unnamed (n)" there; the value of a text field stays. Test: "a field type this code does not know shows its values, and is no measure".
3. **Low, repaired: the month or year of a period in a language with another calendar.** The server cuts periods by the Gregorian calendar; `fa` would have shown 2030 as 1408. No such language ships today. One word in `periodName`; test in "created per month".
4. **Tests missing, added** (the product code was right; each fault below was green before and is red now):
   - A view changed, made of another type, or taken away while only the configuration is new and the block's node is the same object. With `view` left out of the `useMemo` in `ViewGate.tsx` the block went on asking with the old view, and all 145 tests stayed green.
   - A board leaves a field computed on read out of the sort of the view.
   - No id while labels are read; none of a removed option; numbers and dates formatted.
   - Assistant: versions zero, negative, broken, huge or no number for all four blocks (was the list only); what a view holds (filter, grouping, measure, sum, column field), written into a board, chart or figure of version 1 and 2, is refused as an invented field is.
5. `chart/Component.tsx`: an unused parameter and a lint comment without effect, both from this step (two warnings fewer).
6. Two lines in `docs/DECISIONS.md` for 1 to 3.

Frozen contract files changed by the step or by me: none. No file was copied; `THIRD_PARTY.md` needs no row. No form and no state kept on the client in this step, so the questions on those have nothing to ask.

## (A) The three blocks with a view

- **Something the person may not see:** no. A throw-away test (not kept) drew 600 random pages with the real `resolveConfig`, the real runtime and the real prefetch: views with random filter, sort, grouping, measures, type and roles; random hidden fields; own settings of every kind. 278 readers had the view, 151 had not (86 of them with hidden fields), 171 had no page. Without the view: no call, on the page or ahead. With it: the view's filter in every query, no hidden field that only the view could have brought in any query or on the page, and in 246 of 246 cases no further call after the view was taken away on the open page.
- **View of another type, removed, not given, too large:** the text and no call. Each guard taken out turns tests red.
- **A field only the policy hides (F-38):** `config.resolved` still gives such a view. The block then sends a query that the store refuses (`totals.ts`, `resolve`: unknown and hidden are one). Read in the code, not run with a view in a page. The same as for a block's own settings, and as in S12.
- **What a total or a name tells:** a group of records without read right has no label and is "Unnamed (n)"; that the group exists is what `records.totals` already gives this reader under their own read rule. A removed option and a unit are "Unnamed (n)", a member who left "Former member".
- **Joining:** view and own filter by `and`; the view's sort, grouping and first measure win, gaps come from the block; page parameters are bound over the result, in the block and ahead. As SPEC B3.1.
- **Version 1:** the same `records.list` and `records.totals` (`QU05.40`). New, and meant: a chart by a reference or a person also asks for the names.
- **Prefetch:** the same keys ahead and drawn in all 429 pages that opened, also where the block then says "not available".
- **System fields:** owner, creator, dates and version are right, in `en` and in `ar-XB` (drawn once with the real `ar-XB` catalog: month and money in Arabic form, "Unnamed" and "Former member" in the test language, no id). There is no system field for unit, company or status; fields of those types show "Unnamed (n)", or the option's name for a status.
- **"Being calculated":** chart and figure ask every 5 seconds and stop when another refusal comes, when the view is taken away and when the block goes (throw-away test). `records.totals` has no mark "partial", so there is none to show; the marks on a board's cards are S07b's, unchanged.
- **One function per total:** `formatSum` (board), `fmt` (chart, its table), `figureText` (figure). The chart's axis and tooltip show raw numbers, as before this step (see Open).

## packages/server/src/assistant

- **Small and additive, nothing renamed or moved, no refusal changed:** holds. Entries in two tables, one new function, one branch in `askColumns`, and in `screens.ts` one import and one line. Test: `screen-versions.test.ts`, "is judged, cut and answered as before, for every role, over 1,500 screens" (the server with the four catalogue entries of before beside today's: same issues, cut and `removed`).
- **A stored screen of version 1 is read as before with the same rights:** holds. The same test; over HTTP `screens-procedure.test.ts`, "keeps a stored %s of version 1 whole, and drops one with a saved view".
- **`viewId` in a screen is refused, in both versions, for every role, for a real and an invented view, alone and in tabs:** holds. `screen-versions.test.ts`, "a %s with a saved view"; `screens.test.ts`, "takes no saved view in a board, a chart or a figure either"; `screens-review.test.ts`, "is answered as a view that never existed, and no query is tried".
- **Unknown, future, zero, negative, non-integer and huge versions are refused:** holds. "a future or unknown one is refused, of every block"; "zero, negative, broken, huge and no number at all is no screen" (now all four blocks); "lets a block be of the version of the catalogue or of the table, and of no other".
- **Beyond the brief's entries, needed:** yes. The JSON schema of version 2 no longer asks for a chart's grouping and measure or a figure's measure. With the entries alone a chart without grouping, refused before, would be accepted and drawn as "not available". `lackedSettings` taken out: 3 tests red ("a %s without %s is refused and cut, as before").
- **The smallest way:** I found no smaller one. The other place, the catalogue, is generated from the block and cannot say "or a view". The name `askColumns` is now narrower than what it does; left, to keep the change small.
- **What `get_blocks` tells the model is true and enough:** holds. Word for word as before for all four blocks: grouping and measure required, no default told, `viewId` not told ("get_blocks tells the model of a %s what it told before"). Taking out the branch, or leaving the default in, turns 2 tests red.
- **The cases of `TAS10S08.review.md` on version 2:** hidden by the policy alone, by the role, by nothing, against an invented twin: `screens-review.test.ts`, "a saved view gives a %s of a screen nothing", with the new case "what such a view holds, written into the block itself, is judged as before"; and the generated 5,000 screens with both versions and planted `viewId` (`screens.test.ts`, `SCREENS_KPI=1`: 0 leaks, 0 differences).

## (C) Bundle

`pnpm bundle:report`, in this tree with my changes: client shell **321.81 kB**, 0.54 kB over the 321.27 kB of the start; the track may add 4 kB. (The builder measured 321.49 kB; I did not look for the 0.32 kB between.) The view gate and the names of a chart are in lazy chunks.

## Open

- `packages/server/src/totals/shapes.ts` (stored totals, part 32) reads only a block's own settings. For a chart or figure with a view it would plan the wrong totals or none. Nothing calls it but its tests today, and answers stay right; whoever wires it must apply the view first.
- The chart's axis and tooltip show money in minor units (12345 for 123.45), as before this step. TUI06 or the design track should send both through `fmt`.
- `screen-refs.ts` still says of the kind `view` "No block has such a setting yet"; the file is the other chain's (noted in S12).
- The builder's open points stand: names of units and companies, the AI builder help that no longer reports a missing grouping, calculated fields in the prefetch, `test:a11y`.

## What I ran

All through `tui05-checks.mjs heavy bash autobuild/steps/tui05-iso.sh R12b` (or `R12bf`), with my changes in the tree.

| Command | Result |
| --- | --- |
| The brief's `pnpm test` command | exit 0, 18 files, 287 tests (one more test came after it and ran in the next line) |
| `pnpm test` on all of `packages/blocks/test`, `packages/runtime/test`, `packages/builder/test`, `tools/ai`, and server `assistant`, `isolation`, `ai` | exit 0, 277 files, 7,377 tests |
| `pnpm test packages/server/test/assistant packages/server/test/totals tools/ai` | exit 0, 16 files, 597 tests |
| `SCREENS_KPI=1 pnpm test packages/server/test/assistant` | **exit 1**: 528 passed, 1 failed. `screens=5000 roles=6 leaks=0 differences=0 hidden_sorts=0 free_texts=0`. The red one is a time limit, "judges the largest screens in little time" (50 ms), judged only with this variable, while another chain's step may have run beside it |
| The two time tests alone on the machine (`heavy --alone`), `SCREENS_KPI=1`, three times | exit 0 each; the largest judged value 19.0 ms of 50 ms |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `tui05-checks.mjs asserts TUI05S12b` | exit 0 |
| `pnpm test:e2e e2e/blocks-board.spec.ts e2e/home.spec.ts` | exit 0, 6 passed |
| `pnpm bundle:report` | exit 0, shell 321.81 kB |
| Throw-away: 600 random pages; repeated asking of chart and figure; charts in `ar-XB` | exit 0, 4 tests. A first run of the random pages was red by a fault of the test itself (a key with a capital letter) |

35 faults planted one at a time in the throw-away copy; 34 are red now. Red tests per fault (of 145 to 148 client, 365 server tests):

- Client: no view draws its own settings 9; `useMemo` without the view 0, now 3; needs fall back to own settings 7; no type check 14; board looks at the type before the view 1; board sums without the view's filter 5; board's sort not declared 2; unknown field kept in the sort 2; field computed on read kept 0, now 1; view's grouping lost 5; needs without a grouping 1; blank label 1; unknown id 1; other calendar 1; loading label 0, now 1; removed option 0, now 1; member without name 4; unit 1; number 0, now 1; date 0, now 1; "being calculated" off in chart 1, in figure 1; capped count 3; chart without both accepted 1; chart version 1 22.
- Server: `viewId` plain in board 11, in figure 12; any version 23; any older version 2; board version 1 not read 4; `lackedSettings` off 3; figure's measure not asked 2; `get_blocks` rule off 2, default told 2.
- Still green: the sort left out of the key of the board's "being calculated". It only decides whether that text stays for one read after the sort changes; no test added.

Not run: the full `pnpm verify` (shared run), `pnpm test:a11y`, `pnpm ai:catalogue` again (`--only check` ran; I changed no setting).

I did not run the time test on the code of before this step: overwriting the copy from `git show` was refused to the builder by the permission system.

## What I read

- The diff of the step without the generated files and fixtures; `RULES.md` (reviewers), `ahead-rules.md`, the brief, the builder's report, `TUI05S12.review.md`, `TAS10S08.review.md`, SPEC section 3 (TUI06) and B2, B3.1, B3.2, B5 to B7.
- `packages/blocks/src`: `blocks/view.ts`, `blocks/{board,chart,figure}/**` (but the board's drag files), `blocks/list/query.ts`, `fields/{FieldValue,ComputedValue}.tsx`, `hooks.ts`, `fields/{format,computed}.ts` (in part).
- `packages/runtime/src`: `nav/prefetch.ts`, `render/AnswerScreen.tsx`, `data/{RuntimeDataProvider.tsx,views.ts,queries.ts}` (in part).
- `packages/server/src/assistant/{screen-versions.ts,screens.ts,screen-tools.ts}` (the last two in part), the diff of `screen-refs.ts`, `src/totals/shapes.ts`, `src/ai/builder-help.ts` (in part); `packages/records/src/store/{totals.ts,totals-sql.ts,labels.ts}`, `contract.ts` (in part); `packages/config/src/resolve.ts` (views).
- Callers followed: `BlockDefinition.data` (the prefetch), `viewedSettings`, `useWithView`, `figureNeeds`, `chartNeeds`, `boardNeeds`, `measureSettings`, `lackedSettings`, `askColumns`, `readsVersion`, and every reader of the settings of the three blocks outside `packages/blocks` (`shapes.ts`, `screens.ts`; print has blocks of its own).


*Orchestrator, 24 December 2026:* this review was made before the step came onto the branch, by an agent that had not seen the building. The commit of the step, dbf4d4098, holds the reviewed state with its repairs: all 35 files outside `autobuild/` and `docs/DECISIONS.md` were compared byte by byte and are the same.
