# TUI16S08a · The chart block on a page draws money in whole units, and the chat is empty for the next person

## Outcome

A chart on an ordinary page says the same amounts in its axis and its tooltip as in its table: €150.50 stands at 150.5, not at 15050,
for every currency and for converted totals. When somebody else signs in, nothing of the chat of the person before is left.

**Rules of the track** (a reviewer flags a violation as MUST)
- Screens in the design of `autobuild/designs/vanyre/` from the parts of `@erp/ui` and the tokens that exist (builder rule 16). Texts
  only from the catalog (`packages/i18n/locales/en.json`; then `pnpm i18n:test-language` writes `ar-XB.json`), `start/end`, no hex
  colour. The existing keys under `records:chat` and their texts stay as they are; add keys beside them.
- The server decides: the browser computes no right, sends a proposal's id only, and shows errors as catalog texts chosen by code, never
  the server's message, issue paths or field ids. No change in `packages/server/src` (beside a file this
  step's "Owns" names), `packages/api-contract` or a frozen contract: when a requirement cannot be met without one, report `STATUS: BLOCKED` with the proof.
- Not ours: the frame, navigation and tokens (track TUI01), blocks `form` and `detail` (TUI09), the inbox (TUI17), the assistant (part 46).
- The keys `ai.history`, `ai.actions`, `workflows.core` stay in no plan. No live model.
- In `e2e/`, every `page.`, `locator.` and `expect(locator)` statement is awaited (order 143); the reviewer looks for one that is not.
- Platform code: no package search (builder rule 14); look in the repository for what exists first (rule 15). No new dependency.
- Each choice you make: one line at the end of `docs/DECISIONS.md` (`- TUI16S08a: <choice> (<why>)`), with `cat >>`; the file has 3 MB, never open it.

**Verify and time.** `pg_ctlcluster 16 main start` before any test. Iterate with `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check` and the step's own tests; at the end run the full `pnpm verify` once, in the background with the
tool's `timeout` set to 3600000 (it takes 20 to 35 minutes; the default of 30 minutes would cut it off), wait for its end, and write the line `Verify: exit 0 in <seconds> s` into the report (the gate reads it). A test outside the step fails: run it alone, then verify once
more, and say what you saw. Never raise a limit, never skip or loosen a test. Stop every server you started. **Reviewer:** changed no
code: do not run the full verify; changed code: run it once and write the same line into the review report.

**State on 29 December 2026.** The step is built already; do not build it again. Its work is `autobuild/handoff/TUI16/TUI16S08a.patch` (with the first report of it inside, `autobuild/reports/TUI16S08a.md`). Main has been merged since, up to `5067f0a71`: that merge is the commit "TUI16: merge main 5067f0a71".
Builder: apply the patch with `git apply --exclude=docs/DECISIONS.md` (it fits; add its lines of `docs/DECISIONS.md` by hand at the end of that file), read it against this brief, run the checks and one full `pnpm verify`, and bring the report up to date. Two tests of "TUI02-F1" in `packages/server/test/procedures/builder-portal-roles.test.ts` ran over their time under load on 25 December;
main may have repaired it: red again, name it, change neither the test nor a limit. The panel of the "Ask" button (`apps/client/src/views/ask-panel.tsx`, new in main) draws the same block: "nothing of the chat is left for the next person" holds for it too. Delete `TUI16S08a.patch` when all is green.
Reviewer: the step's own changes are the last commit (`git show HEAD`), not the long difference from the base, which holds the merge of main.

**Where it comes from.** S07's review repaired the first fault for a chart in an answer only (`drawnRows` in `chat/parts/chart-figures.ts`); the
chart block still hands minor units to the drawing. The chain session gave this repair to this track on 25 December 2026. Main is merged
(`1a94b9df1`), with the converted totals of track TUI06 in the chart block (`convertMoney`, `ConvertGate`, `splitConverted`).

**1. Red first.** `packages/blocks/test/money/chart-units.test.tsx` draws the chart block with totals whose currencies have two decimals (EUR), none
(JPY) and three (KWD), and once with `convertMoney` on and a converted total. For each it reads the numbers in the drawing (the axis, and the tooltip as
it is shown for a group) and compares them with the amounts of the hidden table, which stays the reference. Run it before the repair and
write into the report what failed. How `figures.test.tsx`, `converted.test.tsx` and `chat/chart.test.tsx` read a drawing: use the same way. If the
tooltip cannot be made to show in the test's DOM, check what the drawing is given for it and say so in the report.

**2. One helper.** Move `drawnRows` to `packages/blocks/src/blocks/chart/query.ts` as an exported pure function; the chart in an answer and the chart block both
use it, and no second copy stays. Only the drawing gets whole units: the hidden table, the notes and the amounts left over keep reading the minor units through
`formatMoney`, so their texts do not change. A number that is not money, and a count, stay as they are. A bar, a line and a pie all get it.

**3. The chat of the person before.** In main the provider draws everything below it anew when another user signs in (`RuntimeDataProvider`, `followOwner`,
`onOtherUser`; order 477). The open conversation (`useConversation`) and the list (`useConversations`) hold their data in the block's own state. Prove by a test, with the real `RuntimeDataProvider`,
that after another user signs in: no question, answer, title or list entry of the first is in the page, an answer to a question of the first that comes late
is not shown, and the list is read for the second. If the test is red, repair it inside `packages/blocks/src/blocks/chat/**`; if that is not enough, report `STATUS: BLOCKED` with the proof. If it is
green at once, show that it can fail (for example without the new drawing of the provider, locally, put back afterwards) and say so in the report.

## Read

- `packages/blocks/src/blocks/chart/Component.tsx`, `query.ts`, `Drawing.tsx`; `packages/blocks/src/blocks/chat/parts/chart-figures.ts`; `packages/blocks/src/fields/convertedTotal.ts`
- `packages/blocks/test/money/converted.test.tsx`, `packages/blocks/test/figures/figures.test.tsx` from "chartData", `packages/blocks/test/chat/chart.test.tsx` ("draws money in the units its figures have, not in minor units")
- `packages/runtime/src/data/RuntimeDataProvider.tsx` from "the provider"; `packages/runtime/test/data/owner.test.tsx`; `apps/client/test/chat.test.tsx`

## Owns

- `packages/blocks/src/blocks/chart/Component.tsx`, `query.ts`; `packages/blocks/src/blocks/chat/**`; `packages/blocks/test/money/chart-units.test.tsx` (new); `packages/blocks/test/chat/**`; `apps/client/test/chat.test.tsx` or a new file beside `packages/runtime/test/data/owner.test.tsx`; `docs/DECISIONS.md`

## Do not change

- The paths the plan protects; `packages/blocks/test/figures/**` and `packages/blocks/test/money/converted.test.tsx`; settings and version of the chart block.

## Interfaces

- Consumes `ChartDrawing` (S07). Provides `drawnRows` in `chart/query.ts`.

## Done when

- `pnpm verify` exits 0, with its line in the report. It is the first full run after the merge of main: a red test outside the step is named in the report with its message, run alone and once more.
- `chart-units.test.tsx` holds tests titled "two decimals", "no decimals", "three decimals", "a converted total", "a count stays as it is"; the first of them and "three decimals" were red before the repair, as the report says.
- `pnpm test packages/blocks/test/chat packages/blocks/test/figures packages/blocks/test/money` passes with `figures.test.tsx` and `converted.test.tsx` unchanged.
- A test titled "nothing of the chat is left for the next person" passes; the report names its file.
- `node autobuild/steps/tui16-checks.mjs shell 346 chat-block conversation-list answer-chart` passes.

## Out of scope

- A currency sign in the axis or the tooltip, new settings, the drawer's focus (S08b, after track TUI01).
