# TFX1S01a · Board :68 and builder-page :30: the earlier attempt's repairs restored and proven (board :68 first)

## Outcome

Two flaky browser tests are repaired by their cause and proven, so they pass every time without a
longer timeout, a fixed sleep, a retry, `skip` or `fixme` (QFX1.1):

1. `e2e/blocks-board.spec.ts:68`, "board: a dragged card is in the new column, also after a
   reload": it turned `main`'s browser job red (`main` 41720b0). **First.**
2. `e2e/builder-page.spec.ts:30`, "admin adds a block, moves it to the top, previews the draft;
   sales sees it after publish".

The work is already done once. The first attempt, step TFX1S01, reproduced both on the old code,
named the causes and repaired them; it reported BLOCKED only because of a third test
(`e2e/blocks-board.spec.ts:88`, now step TFX1S01b's). The orchestrator's replan saved that
attempt's diff to **`autobuild/failed/TFX1S01.patch`** and removed it from the tree. Its report,
`autobuild/reports/TFX1S01.md`, and its two `- TFX1S01:` lines at the end of `docs/DECISIONS.md` are
already committed. This step puts the diff back, confirms it, and proves it.

**How.**

- **Restore:** `git apply autobuild/failed/TFX1S01.patch`. It must give exactly three changed
  files: `e2e/blocks-board.spec.ts` (the :68 test only), `packages/builder/src/store.ts` (`reload`
  adopts a loaded draft only when its `rev` is not lower than the one held) and the new unit test
  `packages/builder/test/store/stale-load.test.tsx`. If the patch file is missing, the same work is
  in the stash named `autobuild: TFX1S01 replaced by replan` (`git stash list`; take only those
  three files from it, the new file from the stash's untracked parent `stash@{n}^3`). Read the diff
  against the report: it must match what the report says, and nothing else.
- **Confirm the product bug on the old code:** with `HEAD`'s `store.ts` in place
  (`git show HEAD:packages/builder/src/store.ts > packages/builder/src/store.ts`),
  `pnpm exec vitest run packages/builder/test/store/stale-load.test.tsx` fails as the report says
  (`expected +0 to be 1`); put the repaired file back and it passes.
- **The browser reproductions** of :68 and :30 on the old code are in `autobuild/reports/TFX1S01.md`
  ("Each test was made to fail on the old code"). Carry them into your report with their commands,
  runs, failures and messages; you need not run them again (the reviewer re-runs one).
- **Prove** each test 20 times in a row under load (commands under "Done when"). If a proof fails,
  that is a real finding: find the cause in the failure output and the error context in
  `test-results/`, repair it by its cause, and prove again under a new proof name (the old name is
  marked failed for this tree). Never rerun a failing proof hoping for a pass.
- Waits are events only (a response, an element state, the `getByRole('status')` announcement, a
  server state with `expect.poll` at its default timeout). Not allowed in added lines (the guard
  refuses them): `waitForTimeout`, `setTimeout`, any sleep, any `timeout:` option, `toPass`,
  retries, `repeatEach`, `test.fixme`/`skip`/`slow`/`fail`/`only`, `describe.configure`,
  `setDefaultTimeout`, `setDefaultNavigationTimeout`.
- Every test keeps every case and assertion. The keyboard test (:88, "the keyboard lifts a card")
  stays exactly as it is in `HEAD`: it is TFX1S01b's (a check compares it).
- Rule 14 of `autobuild/RULES.md`: nothing beyond Playwright's and Node's own API; no dependency.

## Read

- `autobuild/reports/TFX1S01.md` (all: the reproductions, causes and proofs of the first attempt)
- `autobuild/failed/TFX1S01.patch`
- `autobuild/steps/tfx1-proof.mjs` lines 1 to 22 (how the proofs and guards work)
- `e2e/README.md`; only as a failing proof needs: `e2e/blocks-board.spec.ts`,
  `e2e/builder-page.spec.ts`, `e2e/helpers.ts`, `packages/builder/src/store.ts`

## Owns

- `e2e/blocks-board.spec.ts` (the :68 test only), `e2e/builder-page.spec.ts`, `e2e/helpers.ts`
- For a real product bug only: `packages/blocks/src/blocks/board/**`, `packages/blocks/test/board/**`,
  `packages/builder/{src,test}/**`, `packages/server/{src,test}/**`, `packages/records/{src,test}/**`
- `docs/DECISIONS.md`: lines `- TFX1S01a: …` at the very end, only for a new choice you made

`node autobuild/steps/tfx1-proof.mjs owned TFX1S01a` refuses a changed file outside these.

## Do not change

- Config and environment files (`playwright.config.ts`, `vitest.config.ts`, `package.json`,
  `.env.*`), `tools/**`, `autobuild/steps/tfx1-proof.mjs`: a retry, a longer limit or an
  exception would loosen the suite.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`) and migrations.
- The keyboard test of `e2e/blocks-board.spec.ts` (TFX1S01b's); the other flaky tests of the track.

## Interfaces

- Consumes: the saved diff and report of TFX1S01; the seeded gallery and acme tenants
  (`e2e/README.md`); `call`, `signIn`, `apiSignIn`.
- Provides: for TFX1S07 and TFX1S08, in your report, one sentence per test on the cause and the
  event the test now waits for (or the product repair), product bug yes or no, and a line that is
  exactly `Generalises: yes` or `Generalises: no`: yes when a cause is of a kind other browser
  tests can meet, worded so it can become a rule of `e2e/README.md` (the first attempt found two).

## Done when

The browser runs take a while: start each in the background with its output in a file under
`.tmp/`, and wait for it. Before them: `pg_ctlcluster 16 main start`.

- `pnpm verify` exits 0.
- The three files of the saved diff are in the tree and match `autobuild/reports/TFX1S01.md`; the
  unit test fails with `HEAD`'s `store.ts` and passes with the repaired one.
- 20 in a row under load, :68 first:
  `node autobuild/steps/tfx1-proof.mjs proof b68-a --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-board.spec.ts -g "a dragged card" --repeat-each 20`,
  then `node autobuild/steps/tfx1-proof.mjs proof builder30-a --runs 1 --load --assert playwright -- pnpm test:e2e e2e/builder-page.spec.ts -g "admin adds a block" --repeat-each 20`.
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S01a && node autobuild/steps/tfx1-proof.mjs loosen TFX1S01a && node autobuild/steps/tfx1-proof.mjs kept TFX1S01a` exits 0.
- The report has, per test: the reproduction on the old code (from TFX1S01's report), the cause,
  the event it now waits for or the product repair, the lines changed, product bug yes or no, the
  summary line of each proof; and the `Generalises:` line.
  The gate also runs both whole files under load, `--repeat-each 20`, without the keyboard test.

## For the reviewer

Copy the changed files to `.tmp/`, put the old version of each back (`git show HEAD:<file> > <file>`),
run one reproduction from the report (for :30 the unit test; for :68 the report's repro aid,
removed afterwards) and confirm it fails as the report says; restore the repaired files from your
copies; then run one of the 20-run proofs above under load under a new name. Judge each wait: is it
a real event, or a delay in disguise?

## Out of scope

- `e2e/blocks-board.spec.ts:88` "the keyboard lifts a card" (TFX1S01b).
- `e2e/blocks-actions.spec.ts:61` (track TK4's); the vitest tests (TFX1S02 to TFX1S05).
- Any other browser test, even one that fails: name it in the report for the chain session.
