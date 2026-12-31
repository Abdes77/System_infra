STATUS: DONE

# TUI09S06a: History of a record in the browser, and the assistant's table of block settings after the merge

Verify: exit 0 in 3415 s

`erp_test` was rebuilt just before; 2249 test files and 90526 tests passed, none failed. No product file changed since the run started. This is one run; the first attempt's red run was TUI09S06's.

## Done when

1. **The assistant's tests pass, with the new cases: yes.** `pnpm test packages/server/test/assistant packages/runtime/test/render/answer-screen.test.tsx packages/blocks/test/screen-settings.test.ts`: 14 files, 578 tests passed. Before the change the same command gave 8 failed, 565 passed.

   | Case | Test in `screens.test.ts` |
   | --- | --- |
   | `showDelete` refused | "refuses a delete button, switched on or off, for whoever may delete" (`true`, `false`, a text, and in a nested block) |
   | a tab's `feature` refused | "refuses the feature of a tab, one that is on too, without repeating it" |
   | `createLabel` is free text | "the text of the create button is free text: dropText takes it, a cut without it does not"; the existing loop over every language map also covers it |
   | a stored screen with a refused setting | "a stored block with a delete button, and tabs with a feature, go" |
   | the refused list, exactly | "refuses a page variable, a delete button and the feature of a tab, and nothing else" |

2. **The history tests pass: yes.** `pnpm test packages/blocks/test/record-history.test.tsx packages/runtime/test/history.test.tsx packages/runtime/test/timeline.test.tsx packages/runtime/test/device packages/blocks/test/contract`: 16 files, 261 tests passed.

   | Case | Test in `history.test.tsx` |
   | --- | --- |
   | null without the key | "is null without the feature records.history, and nothing is asked" |
   | null without the procedure | "is null without records.history in the client, even with the feature" |
   | first page | "reads the first page of 25, loading until it is there" |
   | `loadMore`, end of the pages | "loads page after page with loadMore, and nothing after the last one" |
   | refusal, then `refetch` | "gives a refusal as error, and the entries after a refetch" |
   | null id | "asks nothing for a null id, not even by refetch or loadMore" |
   | another tenant | "never shows another tenant the first one's entries" |
   | `updateRecord` refreshes | "is refreshed by updateRecord of the type" |
   | device copy | "never stores the history, while the record beside it is stored" |

3. **`packages/blocks/test/contract/hooks.test.tsx` unchanged and green: yes.** `git diff HEAD --stat -- packages/blocks/test/contract` is empty; the file is in the run of item 2.
4. **The shell grows by at most 1 kB: yes, by estimate.** See `K6:`.
5. **The full verify is done: yes.** Line at the top. `node autobuild/steps/tui09-checks.mjs static`: typecheck exit 0, lint exit 0, check exit 0.

K6: `packages/runtime/src/data/history.ts` joins the start bundle: 833 bytes minified, 500 bytes gzipped (esbuild, the file alone). Beside it come one key function, one small hook and one condition in `RuntimeDataProvider.tsx`, and the wrapper in `hooks.ts`; I did not measure those. No library is added, `useInfiniteQuery` was already there. `pnpm kpi:k6` was not run on its own.

## What changed

- History: the saved patch of TUI09S06 applied cleanly. I read it through and changed nothing in it.
- `screen-refs.ts`: `list createLabel` text, `detail showDelete` refused, `tabs[].feature` refused. Nothing else in `packages/server/src`.
- Trial, undone: with all three entries set to `plain`, 10 tests of `screens.test.ts` failed, the four new behaviour cases among them. The three were changed together, not one at a time.

Expectations changed:
- "refuses a page variable and leaves the ids of tabs to the server" is now two tests. The refused half names the exact list of refused settings, because there are three; the half on tab ids is as it was.
- "tells the settings without what the model does not need": `showDelete` and `tabs[].feature` join the settings the model is not told of, because they are refused.
- `every-block.json`: the list sets `createLabel` ("New job"), because the fixture must set every allowed setting.
- `answer-screen.test.tsx`: the button on the page is "New job" instead of "New record", because of that fixture. The pattern looks for both names, so the check that a made screen offers no create button still sees it.

## For the next step (TUI09S07)

A block of another key that stays on screen while the tenant gains or loses `records.history` breaks React's rule on hooks. The timeline block is one (`records.comments`): it has to call `useRecordHistory` in a component of its own with `useBlockRuntime().useRecordHistory !== undefined` in its `key`. The hook's comment says so, and the test "follows the feature" uses that form.

A screen made by the assistant has no history (`null`): `AnswerScreen` lists the reads it passes on by name. This is from the first attempt's report; I left it as it is.

Deviations:
- `history` is optional in `RuntimeApi['records']`, so that a client without it is allowed by the type.
- The type check asks for identical types; the timeline's form would let a missing optional member through.
- `packages/server/test/assistant/screens-gen.ts` is not in "Owns", so the generated screens do not plant a marker in `createLabel`; the hand-made case covers it.

Skipped: none.

Existing code (rule 14): nothing generic to search for; TanStack Query, already installed, does the paging.
