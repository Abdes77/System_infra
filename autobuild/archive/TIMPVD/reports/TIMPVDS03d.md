STATUS: DONE

Step TIMPVDS03d: the source `monday` reads the object `<parent>.<child>` (new file `monday-subitems.ts`), passes every case of the kit, and each
notice code has a sentence in en and ar-XB and a line in `autobuild/handoff/TIMPVD/NOTICES.md` (53 lines).

## Done when

The commands are the gate's own `checks` for this step in `autobuild/plan.json`; each ended with exit code 0.

- Every case of `SOURCE_CASES` and `EXTRA_CASES` passes in `source cases: monday`: 40 of 40. `.tmp/intake-sources/monday.json` is at target:
  rows 1737, missing 0, repeated 0, pages 16, stops 16, requests 949, badRequests 0, badBuilds 0, planted 1, found 0.
- `cut lists`, `subitems`, `child columns`, `long boards`, `levels`, `notices` are top-level describes of `monday-subitems.test.ts`, all passing.
  `vitest run packages/server/test/intake/sources packages/server/test/connectors`: 1961 tests in 38 files, 1961 passed, 0 failed, 0 todo, 0 skipped.
  - At one parent under the field limit the source answers `rate_limited` (asked at size 5); a whole read then ends through the runner, which
    may name it `quota_spent` after an hour of waits, so the test accepts either end and looks at the first refusal.
  - "An answer without `before` or `parent` is `bad_answer`, one test": already there as `refuse an answer without a member that was asked for`
    in `monday.test.ts` (03b).
- Both `tsc --noEmit` lines of the gate (step test file, kit test file): no output.
- NOTICES.md length and codes, both catalogs, the i18n comparison with origin/main, the list of files outside the track: no output.
- Three phases: `(node tools/verify.mjs --only typecheck & ...; node tools/verify.mjs --only lint)` rc 0 (typecheck 48 of 48 tasks);
  `node tools/verify.mjs --only check`: `verify: ok`, selftest 217 fixtures of 41 checks.
- No full `pnpm verify`, as the brief says (TIMPVDS04 runs it). No server was left running by this step.

## What was built

- A page is a page of parents with nested subitems (`import_children`); ids the vendor cut off wait in the cursor and are asked for with
  `import_items` before the next parents (100, after `too_large` 50, 25, 5, 1). At most 1,000 rows a page and 2,000 waiting ids.
- Guards: parent board, the subtasks column naming the child board, the child board's column types on parent pages and id pages, board and
  parent of every nested row. Long boards and `rows_moved` are counted over parents through `monday-long.ts`, unchanged.
- Levels needed no new code; tests added.
- Existing code used: the helpers of `monday.ts`, `monday-cells.ts` and `monday-long.ts`. No new dependency, no search (nothing generic here).

## Repairs of earlier files

- `monday.ts`: the header comment, the hand-over of a subitem object in `read` (it answered `refused` before), and `export` on 15 helpers.
  No behaviour of a board read changed; its tests in `monday.test.ts` pass.

Deviations:
- In `monday.ts` more than the hand-over lines changed (the exports above), and `monday.ts` and `monday-subitems.ts` import each other; neither
  uses the other at load time. See docs/DECISIONS.md.
- A nested row's id is not required to have the digit form (the kit's case `bad-text` wants it cleaned, as a board row's is); only an id that
  must wait and be asked for by id is, else `bad_answer`.

Known limits (also in the head of `monday-subitems.ts`): one item with over 3,000 subitems ends `too_large`; a subitem moved from an unread
parent to a read one shows only if the vendor moves that parent's `updated_at`; if the vendor leaves the ids out for parents without subitems,
`subitems_not_compared` counts them until the live check shows it.

Skipped: none. No live check belongs to this step.

## Plan changes needed

None.
