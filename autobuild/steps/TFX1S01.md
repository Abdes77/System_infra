# TFX1S01 · Board and builder-page browser tests made deterministic (board :68 first)

## Outcome

Three browser tests that failed now and then each wait for the event they raced against, so
they pass every time without a longer timeout, a fixed sleep, a retry, `skip` or `fixme`
(QFX1.1). Each passes 20 runs in a row, and the report says what each one raced against.

**Priority: `e2e/blocks-board.spec.ts:68` first.** It turned `main`'s browser job red
(`main` 41720b0: 1 failed, 154 passed), so repair and prove it before the others:

1. `e2e/blocks-board.spec.ts:68`, "board: a dragged card is in the new column, also after a
   reload": failed at TSEC1 closing and on `main` 41720b0.
2. `e2e/blocks-board.spec.ts:88`, "board: the keyboard lifts a card, moves it to the next column
   and drops it": failed at T10C closing; "after the drop, the card was not in Open within 5 s"
   (`autobuild/archive/T10C/reports/T10CS07.md`, lines 55 to 60).
3. `e2e/builder-page.spec.ts:30`, "admin adds a block, moves it to the top, previews the draft;
   sales sees it after publish": failed once at TSEC1 closing; no output was kept.

**How.**

- **Reproduce before you repair.** A flake that does not show is not understood. Run under
  load: start `pnpm test packages/server/test` in the background and at the same time
  `pnpm test:e2e e2e/blocks-board.spec.ts -g "a dragged card" --repeat-each 30`; or slow the
  browser with a temporary `test.beforeEach` that opens a CDP session and sends
  `Emulation.setCPUThrottlingRate` with `{ rate: 4 }` (remove it before you finish; the
  no-loosening check below reads every added line in `e2e/`). Record in the report how you made
  each failure show, and how often.
- **Leads to confirm, not to assume.** For :68: the keyboard test's comment says the column
  totals arrive after the cards and move the layout, so a drag started before that can end over
  the wrong column; :68 only waits for the draft column's total to be visible, not for every
  total to stop showing `…`, and `dragTo` measures both boxes before it moves. For :88: whether
  a refetch of the list (after `records.update`, or the 30 s refresh) can put the card back
  before the update commits, or whether the drop is taken before the last move. For the builder
  page: the `while (await up.isEnabled()) await up.click()` loop against a re-render of the
  tree; Publish clicked before the draft's last save committed; the sales reload before the
  publish answered.
- **Wait for the event**: a response (`page.waitForResponse`, set up before the action), an
  element state or attribute, the `getByRole('status')` announcement, a server state read with
  `expect.poll` at its default timeout. Not allowed: `waitForTimeout`, `setTimeout`, any sleep,
  any `timeout:` option, `toPass`, retries, `test.fixme`/`skip`/`slow`/`fail`, a change to
  `playwright.config.ts`, an entry in `tools/e2e-gate-allow.json`.
- **A real product bug** (the board keeps a stale list, the builder loses a save) is repaired
  in the product with a unit test in the package's `test/` folder (`packages/blocks/test/board/`,
  `packages/builder/test/`), and named in the report as a product bug (QFX1.4).
- Every test keeps every assertion it has; a wait is added, nothing is taken out.
- Rule 14 of `autobuild/RULES.md`: a wait needs nothing beyond Playwright's own API; if you
  think a helper package is needed, look for an installed one first and say in the report what
  you searched. Add no dependency.

## Read

- `e2e/README.md` (the rules every browser test follows)
- `e2e/blocks-board.spec.ts` (all), `e2e/builder-page.spec.ts` (all), `e2e/helpers.ts`
- Only as the cause needs: `packages/blocks/src/blocks/board/Component.tsx`, `dnd.ts`,
  `model.ts`; `packages/builder/src/Builder.tsx`, `packages/builder/src/page-editor/BlockTreeView.tsx`
- `autobuild/archive/T10C/reports/T10CS07.md`, lines 50 to 62

## Owns

- `e2e/blocks-board.spec.ts`, `e2e/builder-page.spec.ts`; `e2e/helpers.ts` (an added helper only)
- For a real product bug only: `packages/blocks/src/blocks/board/**`, `packages/blocks/test/board/**`,
  `packages/builder/src/**`, `packages/builder/test/**`, and the server procedure it involves
- `docs/DECISIONS.md`: lines `- TFX1S01: …` at the very end, only for a choice you made

## Do not change

- `playwright.config.ts`, `vitest.config.ts`, `package.json`, `tools/e2e-gate-allow.json`,
  `tools/checks/**`, `tools/e2e/**`: a retry, a longer limit or an exception would loosen the suite.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`) and migrations.
- The other tests of this track (`packages/db/**`, `packages/permissions/**`,
  `packages/server/test/**`) and the documents (`e2e/README.md`, `docs/BUILD_REPORT.md`):
  other steps.

## Interfaces

- Consumes: the seeded gallery and acme tenants (`e2e/README.md`), `call`, `signIn`,
  `apiSignIn` of `e2e/helpers.ts`.
- Provides: for TFX1S06, in your report, one sentence per test on the cause and the event the
  test now waits for, worded so it can become a rule line of `e2e/README.md`.

## Done when

The browser runs take a while: start each in the background with its output in a file under
`.tmp/`, and wait for it.

- `pnpm verify` exits 0 (its e2e-gate check refuses skip, fixme, retries in the browser suite).
- :68 alone, first: `pnpm test:e2e e2e/blocks-board.spec.ts -g "a dragged card" --repeat-each 20`
  exits 0 with 20 passed; then the same for :88 (`-g "the keyboard lifts a card"`) and for the
  builder page (`pnpm test:e2e e2e/builder-page.spec.ts -g "admin adds a block" --repeat-each 20`).
- Both files whole, 20 times: `pnpm test:e2e e2e/blocks-board.spec.ts e2e/builder-page.spec.ts --repeat-each 20`
  exits 0, 0 failed, 0 flaky (about 140 runs).
- The no-loosening search of the plan's first check prints nothing and exits 0: no added line
  under `e2e/` holds `waitForTimeout`, `setTimeout`, `sleep`, `.fixme`, `.skip`, `.only`,
  `.fail(`, `.slow(`, `retries`, `retry`, `toPass(`, `setDefaultTimeout` or `timeout:`.
- The report has, per test: how the failure was made to show (and how often), the cause, the
  event it now waits for, the lines changed, product bug yes or no; and the summary line of
  each 20-run command.

## Out of scope

- `e2e/blocks-actions.spec.ts:61` (track TK4's).
- The database and server tests (TFX1S02, TFX1S03), `report.mjs` (TFX1S04), the documents (TFX1S06).
- Any other browser test, even one that fails: name it in the report for the chain session.
