# TFX1S01c · Builder-page :30: the draft store's second bug (an edit right after a save undid it), the review's parked fix applied and proven

## Outcome

`e2e/builder-page.spec.ts:30`, "admin adds a block, moves it to the top, previews the draft; sales
sees it after publish", passes 20 runs in a row under load with the second repair of the builder's
draft store in the tree (QFX1.1, QFX1.4).

**Why this step exists.** TFX1S01a restored the first repair (`reload` adopts a loaded draft only
when its `rev` is not lower). Its third review (`autobuild/reports/TFX1S01a.review.md`, problem 1)
then ran the 20-run proof under load and it failed once more (19 passed, 1 failed, repeat 13: line
77, `Expected: "builder-block-…" Received: undefined`; the new Text block at the top with its text
box empty, "Unpublished changes", no error). It found a second product bug: `useDraftStore` keeps
the unsent edits in `workingRef` and the page bodies an edit starts from in `baseRef`. When a save
answers, the saved page is dropped from `workingRef` and the new state adopted, but `baseRef` was
only updated at the next render; a "Move up" click delivered before that render started from the
page before the save and undid it, with no error. The review fixed it in
`packages/builder/src/store.ts` (`adopt` sets `baseRef` together with `stateRef`, via a new
`pageBodies(liveObjects(next))` helper; the render-time update is removed; `liveObjects` caches
per state in a `WeakMap`) with a new unit test `packages/builder/test/store/edit-after-save.test.tsx`,
and proved the test 20 of 20 under load (`builder30-review3b`). Its work was taken out and parked as
**`autobuild/failed/TFX1S01a.review3.patch`** only because one of TFX1S01a's checks was wrong (it
read `git status`, which is empty once the work is committed), not because the fix was wrong. The
review's `- TFX1S01a:` line at the end of `docs/DECISIONS.md` and its report are already committed.
This step applies the patch, confirms it and proves it.

**How.**

- **Apply:** `git apply autobuild/failed/TFX1S01a.review3.patch`. Check exactly what it holds
  before you rely on it (`git apply --stat`): it must give exactly two files,
  `packages/builder/src/store.ts` (the change described above) and the new
  `packages/builder/test/store/edit-after-save.test.tsx` (two cases). If it holds anything else
  (review report text, `autobuild/` files, `docs/DECISIONS.md`, any other path), keep only those
  two files and drop the rest (`git apply --include=<path>`). Do not add the `- TFX1S01a:`
  DECISIONS line again: it is already committed (`grep -c '^- TFX1S01a:' docs/DECISIONS.md` is 1).
  If the patch file is missing, the same work is in the stash named
  `autobuild: TFX1S01a review changes dropped (try 3)` (`git stash list`; take only those two files,
  the new test from the stash's untracked parent `stash@{n}^3`).
- **Confirm the bug on the old code:** with the committed `store.ts` in place
  (`cp packages/builder/src/store.ts .tmp/store.fixed.ts && git show HEAD:packages/builder/src/store.ts > packages/builder/src/store.ts`),
  `pnpm exec vitest run packages/builder/test/store/edit-after-save.test.tsx` fails with
  `expected { en: 'Hello two' } to deeply equal { en: 'Hello one two' }`; put the fixed file back
  (`cp .tmp/store.fixed.ts packages/builder/src/store.ts`) and it passes, together with
  `packages/builder/test/store/stale-load.test.tsx` (the first repair must still hold).
- **Read the fix** against the review's explanation: `adopt` is the only writer of `baseRef`; a
  render of a more urgent update cannot put an old base back; `liveObjects` returns the same
  objects for the same state. If you find a fault in it, repair it by its cause and say so.
- **Prove** the test 20 times in a row under load (command under "Done when"). If the proof fails,
  that is a real finding: find the cause in the failure output and the error context in
  `test-results/`, repair it by its cause (a product bug with a unit test under
  `packages/builder/test/`), and prove again under a new proof name (the old name is marked failed
  for this tree). Never rerun a failing proof hoping for a pass.
- Waits are events only, as in `autobuild/steps/TFX1S01a.md` ("How"); the `loosen` guard refuses
  fixed waits, longer limits, retries and skips in added lines. Every test keeps every case and
  assertion.
- Rule 14 of `autobuild/RULES.md`: nothing beyond React's, Playwright's and Node's own API; no
  dependency.

## Read

- `autobuild/reports/TFX1S01a.review.md` (problem 1 and "Checked, no change needed")
- `autobuild/failed/TFX1S01a.review3.patch`
- `packages/builder/src/store.ts` (the store, before and after the patch)
- `autobuild/steps/tfx1-proof.mjs` lines 1 to 22 (how the proofs and guards work)
- Only as a failing proof needs: `e2e/builder-page.spec.ts`, `e2e/README.md`

## Owns

- `packages/builder/src/**`, `packages/builder/test/**`
- `e2e/builder-page.spec.ts`, only if a failing proof shows a test fault
- `docs/DECISIONS.md`: lines `- TFX1S01c: …` at the very end, only for a new choice you made

`node autobuild/steps/tfx1-proof.mjs owned TFX1S01c` refuses a changed file outside these.

## Do not change

- `e2e/blocks-board.spec.ts`, `e2e/crm.spec.ts`, `e2e/helpers.ts`, `packages/blocks/**`
  (TFX1S01b's keyboard drags).
- Config and environment files (`playwright.config.ts`, `vitest.config.ts`, `package.json`,
  `.env.*`), `tools/**`, `autobuild/steps/tfx1-proof.mjs`: a retry, a longer limit or an exception
  would loosen the suite.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`) and migrations.

## Interfaces

- Consumes: TFX1S01a's committed first repair (`reload`'s `rev` guard) and its review's parked fix.
- Provides: for TFX1S07 and TFX1S08, in your report: one sentence on the cause and the product
  repair, product bug yes, the unit reproduction (command and message), the proof's summary line,
  and a line that is exactly `Generalises: yes` or `Generalises: no` (the review proposed yes: a
  store that both renders and reads refs updates each ref together with the state it derives
  from, never during a render; word it so it can become a rule of `e2e/README.md`).

## Done when

The browser run takes a while: start it in the background with its output in a file under
`.tmp/`, and wait for it. Before it: `pg_ctlcluster 16 main start`.

- `pnpm verify` exits 0.
- The two files of the patch are in the tree, and nothing else of it; the unit test fails with
  `HEAD`'s `store.ts` with the message above and passes with the fixed one;
  `pnpm exec vitest run packages/builder/test/store/edit-after-save.test.tsx packages/builder/test/store/stale-load.test.tsx` passes.
- 20 in a row under load:
  `node autobuild/steps/tfx1-proof.mjs proof builder30-c --runs 1 --load --assert playwright -- pnpm test:e2e e2e/builder-page.spec.ts -g "admin adds a block" --repeat-each 20`.
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S01c && node autobuild/steps/tfx1-proof.mjs loosen TFX1S01c && node autobuild/steps/tfx1-proof.mjs kept TFX1S01c` exits 0.
- The report has the reproduction, the cause, the repair with its lines, product bug yes, the
  proof's summary line and the `Generalises:` line. The gate also runs the unit tests and a
  20-run proof of :30 under load; it compares the tree with this step's base (the parent of the
  first commit `TFX1S01c: …`), never with `git status`.

## For the reviewer

Copy `packages/builder/src/store.ts` to `.tmp/`, put the old version back
(`git show <this step's base>:packages/builder/src/store.ts > packages/builder/src/store.ts`; the
base is the parent of the commit `TFX1S01c: …`), run the unit test and confirm it fails as the
report says; restore the fixed file from your copy; then run the 20-run proof above under load under
a new name. Judge the fix: does any other path still write `baseRef` or read a stale base?

## Out of scope

- `e2e/blocks-board.spec.ts` (:68 and :88) and `e2e/crm.spec.ts:81` (TFX1S01a, TFX1S01b).
- The admin template source's late-load label the review noted (`apps/admin/src/routes/templates/source.ts`,
  not a regression): name it for the chain session.
- Any other browser test, even one that fails: name it in the report for the chain session.
