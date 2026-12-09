# TFX1S01 · Board and builder-page browser tests made deterministic (board :68 first)

## Outcome

Three browser tests that failed now and then each wait for the event they raced against, so
they pass every time without a longer timeout, a fixed sleep, a retry, `skip` or `fixme`
(QFX1.1). The failure of each was made to show on the old code first, the cause is named, and
each passes 20 runs in a row under load.

**Priority: `e2e/blocks-board.spec.ts:68` first.** It turned `main`'s browser job red
(`main` 41720b0: 1 failed, 154 passed). Reproduce, repair and prove it before the others:

1. `e2e/blocks-board.spec.ts:68`, "board: a dragged card is in the new column, also after a
   reload": failed at TSEC1 closing and on `main` 41720b0.
2. `e2e/blocks-board.spec.ts:88`, "board: the keyboard lifts a card, moves it to the next column
   and drops it": failed at T10C closing; "after the drop, the card was not in Open within 5 s"
   (`autobuild/archive/T10C/reports/T10CS07.md`, lines 55 to 60).
3. `e2e/builder-page.spec.ts:30`, "admin adds a block, moves it to the top, previews the draft;
   sales sees it after publish": failed once at TSEC1 closing; no output was kept.

**How.**

- **Reproduce on the old code before you repair.** Run under load with the track's proof
  script, which keeps `pnpm test packages/server/test packages/db/test` running in the background:
  `node autobuild/steps/tfx1-proof.mjs proof b68-old --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-board.spec.ts -g "a dragged card" --repeat-each 20`.
  If that does not show it, slow the browser with a temporary `test.beforeEach` that opens a CDP
  session and sends `Emulation.setCPUThrottlingRate` `{ rate: 4 }` (remove it before you finish).
  Record per test: the command, how many runs, how many failed, the failure message.
- **Leads to confirm, not to assume.** :68: the keyboard test's comment says the column totals
  arrive after the cards and move the layout, so a drag started before that ends over the wrong
  column; :68 waits only for the draft column's total to be visible, not for every total to stop
  showing `…`, and `dragTo` measures both boxes before it moves. :88: whether a refetch of the
  list (after `records.update`, or the 30 s refresh) puts the card back before the update
  commits. Builder page: the `while (await up.isEnabled()) await up.click()` loop against a
  re-render of the tree; Publish clicked before the draft's last save committed; the sales reload
  before the publish answered. All three: `signIn` waits for the sign-in code with `codeFor` in
  `e2e/helpers.ts`, which polls the fake inbox 50 times every 100 ms (5 s); under load the code can
  arrive later. If that is a cause, make `codeFor` wait on the event (for example `fs.watch` on
  the inbox folder, checked once before watching) instead of polling with a sleep.
- **Wait for the event**: a response (`page.waitForResponse`, set up before the action), an
  element state or attribute, the `getByRole('status')` announcement, a server state read with
  `expect.poll` at its default timeout, a file event. Not allowed (the gate's guard refuses them in
  added lines): `waitForTimeout`, `setTimeout`, any sleep, any `timeout:` option, `toPass`,
  retries, `repeatEach`, `test.fixme`/`skip`/`slow`/`fail`/`only`, `describe.configure`,
  `setDefaultTimeout`, `setDefaultNavigationTimeout`; `playwright.config.ts` and
  `tools/e2e-gate-allow.json` are protected.
- **A real product bug** (the board keeps a stale list, the builder loses a save) is repaired in
  the product with a unit test (`packages/blocks/test/board/`, `packages/builder/test/`, or the
  server's tests), and named in the report as a product bug (QFX1.4).
- Every test keeps every case and assertion; a wait is added, nothing is taken out.
- **Repeats:** the board fixture shows at most 200 cards (`pageSize` 200, ordered by id) and each
  run adds cards, so a whole-file `--repeat-each` above 24 makes the newest cards drop off the
  board: that is not a flake. Keep whole-file repeats at 20.
- Rule 14 of `autobuild/RULES.md`: a wait needs nothing beyond Playwright's and Node's own API;
  add no dependency; say in the report what you looked at.

## Read

- `e2e/README.md`; `e2e/blocks-board.spec.ts`, `e2e/builder-page.spec.ts`, `e2e/helpers.ts` (all)
- `autobuild/steps/tfx1-proof.mjs` lines 1 to 22 (how the proofs and guards work)
- Only as the cause needs: `packages/blocks/src/blocks/board/Component.tsx`, `dnd.ts`,
  `model.ts`; `packages/builder/src/Builder.tsx`, `packages/builder/src/page-editor/BlockTreeView.tsx`
- `autobuild/archive/T10C/reports/T10CS07.md`, lines 50 to 62

## Owns

- `e2e/blocks-board.spec.ts`, `e2e/builder-page.spec.ts`, `e2e/helpers.ts`
- For a real product bug only: `packages/blocks/src/blocks/board/**`, `packages/blocks/test/board/**`,
  `packages/builder/{src,test}/**`, `packages/server/{src,test}/**`, `packages/records/{src,test}/**`
- `docs/DECISIONS.md`: lines `- TFX1S01: …` at the very end, only for a choice you made

`node autobuild/steps/tfx1-proof.mjs owned TFX1S01` refuses a changed file outside these.

## Do not change

- Config and environment files (`playwright.config.ts`, `vitest.config.ts`, `package.json`,
  `.env.*`), `tools/**`, `autobuild/steps/tfx1-proof.mjs`: a retry, a longer limit or an
  exception would loosen the suite.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`) and migrations.
- The other flaky tests of this track and the documents: other steps.

## Interfaces

- Consumes: the seeded gallery and acme tenants (`e2e/README.md`); `call`, `signIn`, `apiSignIn`.
- Provides: for TFX1S08, in your report, one sentence per test on the cause and the event the
  test now waits for, and a line that is exactly `Generalises: yes` or `Generalises: no`: yes when
  a cause is of a kind other browser tests can meet, worded so it can become a rule of `e2e/README.md`.

## Done when

The browser runs take a while: start each in the background with its output in a file under
`.tmp/`, and wait for it.

- `pnpm verify` exits 0.
- Each test was made to fail on the old code (the report gives command, runs, failures, message).
- After the repair, under load, 20 in a row for each test, :68 first:
  `node autobuild/steps/tfx1-proof.mjs proof b68 --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-board.spec.ts -g "a dragged card" --repeat-each 20`;
  the same with `-g "the keyboard lifts a card"` (name `b88`) and with
  `e2e/builder-page.spec.ts -g "admin adds a block"` (name `builder30`).
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S01 && node autobuild/steps/tfx1-proof.mjs loosen TFX1S01 && node autobuild/steps/tfx1-proof.mjs kept TFX1S01` exits 0.
- The report has, per test: the reproduction, the cause, the event it now waits for, the lines
  changed, product bug yes or no, the summary line of each proof; and the `Generalises:` line.
  The whole-file proof under load (both files, `--repeat-each 20`) runs in the gate.

## For the reviewer

Put the old version of each changed test back (`git show HEAD^:<file> > <file>`), run its
reproduction and confirm it fails as the report says; restore (`git show HEAD:<file> > <file>`);
then run one of the 20-run proofs above under load. Judge each wait: is it a real event, or a
delay in disguise?

## Out of scope

- `e2e/blocks-actions.spec.ts:61` (track TK4's); the vitest tests (TFX1S02 to TFX1S05).
- Any other browser test, even one that fails: name it in the report for the chain session.
