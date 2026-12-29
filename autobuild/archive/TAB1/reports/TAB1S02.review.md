# Review of TAB1S02: 30 stories of a test's life

Six holes found and closed: wrong homes that passed the stories. No story was found that a correct home
would fail. The memory home, the runner and the test file are unchanged.

## Problems found and changed

Each was shown with a one-line fault in a temporary copy of `memory-home.ts` (removed again), told every
story but ST28. Before the change each copy passed all of them; now each fails with an `AssertionError`.

| # | How serious | A home that ... passed | Now found by |
|---|---|---|---|
| 1 | high | started an ended test again (`start` with the newest rev) | ST16 |
| 2 | high | started a running test again with its present rev, which moves stage 1 and the days of intake | ST11, ST16 |
| 3 | high | kept units without the test id, so a visitor's version in one test was the answer in every other test | ST23 |
| 4 | medium | replaced the content of an ended test | ST16 |
| 5 | medium | took a new stage on a draft | ST16 |
| 6 | medium | checked the content at `create` but not at `replace` (wrong shares, unknown kind) | ST13, ST18 |

Changed files: `packages/server-admin/test/experiments/stories/life.ts` (ST11, ST13, ST16, ST18) and
`packages/server-admin/test/experiments/stories/units.ts` (ST23). The added demands are one line in
`docs/DECISIONS.md`. No assertion was removed or loosened.

These faults were not added to the six permanent faulty copies: the brief names those six.

## For later steps (TAB1S05, TAB1S06, TAB1S07)

- `start` looks at the state as well as the rev: `wrong_state` for a running or ended test, even when the rev
  is right. For a running test that answer comes before `subject_busy`.
- `replace` of an ended test is `wrong_state`; on a draft it is checked like a create (`invalid`, `unknown_kind`).
- `setShares` on a draft is `wrong_state`. The builder's report says this is not told; it is now.
- The row of a unit is keyed by test and unit; one unit is noted in two tests.

## Checked without a finding

- `StoryHome`, `StoredTest`, `Story`, `STORIES` and `tellStories` against the brief: same members and signatures.
- Every story against its sentence in the brief, for demands on time and order. Moves with a `now` in the past
  compare event names without order. ST28 waits for a real end of intake with a second and third longer try.
- The six faulty copies: each fails exactly the stories the test names, by an assertion and not by a crash.
- No `skip`, `todo` or `only` call; the stories import only what the test in `stories.test.ts` allows.
- Nothing copied, no dependency added, no SQL, no server code.
- `memory-home.ts` has 257 lines against "under about 250": left as it is.

Still open, as the builder wrote: the answer for a unit with a row after its test ended; the moves of a test
that `waits` or is `watching`; a stage whose freed part goes to another challenger.

## Commands after the changes

- `node autobuild/steps/tab1-checks.mjs told memory life,index,units packages/server-admin/test/experiments/stories.test.ts`:
  `30 stories passed for memory`, three runs of three.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (13.9 s, 4.1 s, 74.8 s).
- The full `pnpm verify` was not run: `TAB1-common.md` ("For every reviewer") replaces it with the three phases.
