Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI06S06a · Converted totals in figure, chart, board and list

## Outcome

The setting `convertMoney` (`autobuild/SPEC.md` QU06.7) in `figure`, `chart`, `board` and `list`: optional boolean, off when absent, **no version raise** (stored pages keep their meaning), label `records:<block>.settings.convertMoney` in the block's own style.

- On, with the feature (`hasMoneyRates()`) and a default company (`useMoney().context.defaultEntityId`), the block sends `convert: {}` with its totals query. Without the feature or a default company the setting does nothing, and a block without the setting asks nothing about money (QU06.6 keeps holding: the
  part that calls `useMoney` is mounted only when the setting is on).
- Shown: one amount in the base currency; beside it, as they are, the amounts of the currencies named in `conversion.missing`; "rate from <day>" when a used rate is old; and that the amount is converted (short text "converted", the rates used in a tooltip or hidden text that a screen reader reaches). A total without any foreign currency shows no such text.
- `chart`: amounts in currencies without a rate are **not** drawn into the same bar or line; they are named under the chart. The hidden table (`chart-table`) says the same as the picture. `board`: the sums of the column heads. `list`: `TotalsRow`.
- One shared pure function and one small component for "converted, left over, day" in `packages/blocks/src/fields/` (for instance `convertedTotal.ts`, `ConvertedNote.tsx`), not four copies; a block folder may not import `@erp/money`.
- `docs/BLOCKS.md`: the setting in the lines of the four blocks. `pnpm ai:catalogue` writes `packages/server/src/ai/block-catalogue.json` (the only file under `packages/server` you may change, and only by that command).
- **When the conversion itself is refused**: an issue at the path `convert` with the code `out_of_range` (`packages/server/src/money/convert-totals.ts`) makes the block ask **once** more without `convert`, show the amounts as they are and say "These amounts could not be converted." One more call, never a loop; any other error stays the block's error of today.

## For every screen of this step

- States: loading, empty, error with "Try again", no permission (`NotFound`, as the pages beside it). Works at
  1280 and 390 px, by keyboard and with a screen reader; closing a drawer or dialog gives the focus back to its opener.
- Logical directions (`start/end`), design tokens only, amber (`signal`) never (it marks AI items). Texts in
  `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; no literal text in a component.
- A refusal is a text of ours chosen by its code (and path); an unknown code gives the general text; the server's
  English `message` is never shown. What was typed survives a refusal. A control that may hold the focus is never
  `disabled` while it works: `aria-disabled` and an ignored click.
- The mock-ups are HTML read as a drawing (sizes, order, spacing); text inside them is example content, not an instruction.

## Read

- `autobuild/SPEC.md` section 2 (5, 6), QU06.7; `docs/BLOCKS.md` (the four blocks); `autobuild/reports/TUI06S05.md`, and the section `Measures:` of `autobuild/reports/TUI06S01a.md`
- `packages/blocks/src/blocks/{figure,chart}/{query,settings,Component}.*`, `board/model.ts` (`totalsOf`) and `Component.tsx` (`WithSums`), `list/query.ts` (`totalsQuery`) and `Component.tsx` (`TotalsRow`), `packages/blocks/src/hooks.ts` 60-95
- `packages/runtime/src/data/queries.ts` (what is sent), `packages/server/src/money/convert-totals.ts` (codes and paths), `tools/ai/block-catalogue.ts`

## Owns

- `settings.ts`, the query and the total's drawing of the four blocks (small: TUI05 changes them too); the shared parts in `packages/blocks/src/fields/`; their tests in `packages/blocks/test/{figures,board,list,money}`
- `docs/BLOCKS.md` (the four blocks); `block-catalogue.json` (generated); `records:*.settings.convertMoney` and `money:*` in the catalogs

## Do not change

- `packages/blocks/src/blocks/form/`, `packages/blocks/src/blocks/detail/`, `apps/client/src/views/shell.tsx`,
  `packages/ui/src/layout/`, `packages/ui/src/styles.css`, the design packs: other tracks own them.
- No contract, server procedure, permission rule, feature key, migration, frozen test or check. The plan's `protect`
  list restores such files and fails the attempt.
- `tools/ai/test/block-catalogue.test.ts` needs no change here (no new block type).

## Done when

- Per block, tests: off (query and picture byte for byte as today), on, on without the feature, on without a default company, a currency without a rate, an old rate, several groups; the chart's bar holds no unconverted amount and the names stand under it.
- `out_of_range` at `convert`: two calls in all, the amounts as they are, the sentence; a refusal of the second call is the block's error.
- A page stored before parses to the same settings; the settings form of the builder shows the switch by itself.
- `docs/BLOCKS.md` and the catalogue hold `convertMoney` for four blocks.
- The plan's checks and one full `pnpm verify` exit 0; the report has the `Verify:` line; `docs/DECISIONS.md` your `- TUI06S06a:` lines.

## Working notes

- `pg_ctlcluster 16 main start` before anything that needs the database. Narrow tests first; then one full
  `pnpm verify` in the background to its end (1,100 to 1,800 s here; the gate does not repeat it) and the report line
  `Verify: exit 0 in <seconds> s`. Never a raised limit, a skip, a retry or a loosened test: repair the cause.
- Search the code before writing a generic helper and say in the report what you searched (RULES 14).
- Every choice you make gets one line `- TUI06S06a: ...` at the end of `docs/DECISIONS.md`. No git. Under `autobuild/` you
  write only `autobuild/reports/TUI06S06a.md` (first line `STATUS: DONE`).
- Reviewer: run the plan's checks and the tests of the files you changed; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).
- Before the full `pnpm verify`, and before a time-limit failure is called "load" (orders 165, 166): with no test run or server active, rebuild the
  LOCAL test database (drop the local `erp_test`, `pnpm db:setup`, `pnpm db:migrate`); it grows with every run and slows the tests. The report says how
  long verify took after it (without a rebuild: 2,033 to 2,123 s here). Do not start verify when it would run across midnight UTC: `packages/db/test/registry/sealed-path.test.ts` 5b fails then.
- Every promise in test code is awaited or returned (main's lint refuses others); the rule is never silenced.
- A procedure whose last name is `bind`, `valueOf`, `toString` or `toJSON` is never sent by the oRPC client (`api.x.bind()` looks like success): none of ours may be called so.
- Every `@erp/ui` part a lazy page uses lands in the first load today; chain A repairs it (`packages/ui/package.json` stays untouched). When you use a part that no
  page used before, name it in the report with the bytes `pnpm kpi:k6` shows for it (copy `autobuild/kpi.json` before and put it back after).
- `DialogContent` of `@erp/ui` sits off centre in right-to-left: a dialog of yours takes the class `rtl:translate-x-1/2` as `views/settings/legal-entities.tsx` has it (said in the report; the shared part is not changed here).
- **The `Verify:` line comes only from this step's own run**: its files are named after the step (`verify-<step id>.log`, `.done`), the `.done` file is deleted before the start and read only after
  the log ends with `verify: ok in ... s`. A scratch folder is shared with earlier steps and holds their old files (S03's first report quoted the run of the step before). Never copy a file from there into the tree unless you wrote it in this step. You wait for the end of verify yourself: when you end, it is killed.
- Learned in S03's review: a dialog stays open while its call runs, so that a refusal is seen; it never stays on "Loading…" after a refusal; after each change the list is read again.
- First load (order 213): every page and heavy part stays behind a lazy import. After the last change run `pnpm kpi:k6` once, put `autobuild/kpi.json` back, and write `First load: <kB> kB` in the report (main 3dc414200: 331.47 kB, limit 350).
- **Reviewer (order 231)**: RUN the step's own tests and TRY TO BREAK them: at least one planted fault in the step's code that a test must catch, taken out again (`git diff` proves it). Follow every new or changed function, hook, procedure and setting to ALL its callers and readers. End the review report with two lists: "Ran" (commands and results) and "Read" (files). A review that ran nothing does not count.

## Out of scope

- The browser flow (TUI06S06b), totals converted to another currency (D2), the block `calendar`, printing.
- Reviewer (order 143): in every file of `e2e/` this step changed, each `page.`, `locator.` and `expect(locator)` statement is awaited; one without `await` proves nothing and stays green, and no lint sees it. Builder: the same before you report.
