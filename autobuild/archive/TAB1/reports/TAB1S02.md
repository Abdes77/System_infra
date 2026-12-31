STATUS: DONE

# TAB1S02 Stories first: 30 stories of a test's life

## Done when

1. `node autobuild/steps/tab1-checks.mjs told memory life,index,units packages/server-admin/test/experiments/stories.test.ts`: `tab1-checks: 30 stories passed for memory` (run three times on the final code, three passes; the whole file has 39 cases and takes about 5 s).
2. The stories bite. `stories.test.ts` tells every story but ST28 (it waits for a clock and is about none of the faults) to six faulty copies of the memory home and compares the exact list of stories that fail, each with an `AssertionError` and not a crash:
   - draws again instead of reading the stored row: ST24, ST25, ST26, ST27, ST29
   - a start that ignores rev: ST07
   - an event written before the state and kept after a kill: ST19
   - a second open test of one subject: ST09, ST10
   - a stage that moves stage 1: ST12
   - an index row overwritten by a lower rev: ST22
3. No story reaches past `StoryHome`: a test in `stories.test.ts` allows the folder only relative imports, `@erp/db/id`, `@erp/experiments`, `node:timers/promises` and `vitest`. `grep -nE "\b(skip|todo|only)\b"` finds the word "only" in one title and in prose, no `skip`, `todo` or `only` call.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (10.8 s, 4.0 s, 73.8 s).

Besides, not kept in the repository: 39 more one-line faults of the memory home, each told all 30 stories (among them lost updates between two calls, own clock instead of `now`, one day too many of intake, a forced draw ignored, checks left out). 38 were found by at least one story. The one not found answers a unit that has a row after the end of its test, which the brief leaves open. This ran before the last small edits (one assertion in `helpers.ts` that gives a clearer message for a missing time, two simplified switches in `memory-home.ts`).

Rule 14: nothing generic. The draw, the check and the states come from `@erp/experiments`, the ids from `@erp/db/id`; nothing was searched, nothing copied, no dependency added.

Settled details:

- `setShares` is given every version of the test, a dropped one with 0 (that is what `checkTest` asks). "Its part goes to `a`" is done by the caller: shares that do not reach 10,000 are `invalid`. No story says what happens when the freed part goes to another challenger.
- One `key` belongs to one test, also when the second create names another subject and also after the start. Whether two kinds may share a key is not told.
- `replace` takes over all of the input, kind and subject included.
- Every move records exactly the `now` it was given. Stories give times that lie hours or days back; ST28 cannot be told otherwise. Events are ordered by writing, not by `now`; stories with a past `now` compare the event names without order.
- ST08: the loser may be refused `changed_since` or `wrong_state`; ST10: `subject_busy`; ST15: only `changed_since`. Race stories run three rounds.
- ST13 also asks `invalid` at `create` (sum, a version that is not there), and that an engine-watched test whose challenger is above `a` is refused at the create or at the start.
- ST16 also asks `wrong_state` for a new stage on an ended test. A new stage on a draft is not told.
- ST18 also asks that a refused create leaves nothing under its key.
- ST19: the killed call must reject with an error that is no refusal code.
- ST21 counts the create as a move: a draft has its index row at once. ST22 tells create, start and stop without the index, so `repairIndex` must also write a row that never existed.
- Expected draws come from `drawArm` of the pure package, not from counting versions, so no story depends on luck.
- ST27 lets half of the ten calls force the other version; otherwise ten equal draws would prove nothing.
- ST28 waits for a real end of intake: 1.5 s, and 8 s or 40 s when the machine was too slow to note a unit in the shorter time. Told stories have a timeout of 120 s each.
- ST29 also asks that the person's row names the person, and that noting the person again changes nothing.
- Not told: the answer for a unit with a row after its test ended; a person who comes after the last day of intake when the visitor was noted before it; shares and events of a kind that `waits` or is `watching`, because `StoryHome` has no move that leads there.

For later steps:

How a home connects: `tellStories(() => home, '<name>', [groups])` from `stories/tell.ts`, with `home` made in `beforeAll`. The stories of a file run one after the other. The signatures are those of the brief; `stories/helpers.ts` is an extra file for the stories themselves. What an adapter must do for each member:

- `name`, `scope`: `name` must equal the second argument of `tellStories`.
- `kind`, `kindWithoutGate`, `kindWatchedByKind`: three stand-in kinds registered by the test. They must accept every input of `stories/input.ts` and `otherInput` of `life.ts` (goals `booked_14d`, `revenue_60d` in EUR, `complaints_7d`; days from 1; 2 to 4 versions with any JSON object as content). `kind` is watched by the engine; it and `kindWatchedByKind` pass their gates every time; `kindWithoutGate` can be created.
- `create`: answers the id. The same `key` answers the first test, also for two calls at once (both must succeed).
- `replace`, `start`, `setShares`, `stop`: pass `now` on unchanged; reject with an `Error` whose `code` is the refusal. Translate a unique violation on the open subject to `subject_busy`, a lost race to `changed_since`.
- `read`: null for an id that is not there. Times as ISO text with `Z` or `+00:00`, versions in the order `a` to `d`, stages in the order of their numbers, numbers as numbers. A new test has `droppedAt` and `dropCode` null.
- `events`: in the order of writing; `origin` is a text that is not empty.
- `killedAfterFirstWrite`: make the second write statement of the transaction fail while `fn` runs; a move of one statement must die before its commit. `fn` itself never rejects (the story catches the move's error), so do not wait for an error. Undo the switch afterwards: the same call must then work.
- `tamper`: one direct statement in the app role on a row that exists. Answer `refused` only for the refusal itself (SQLSTATE of missing right, or of the protecting trigger) and let every other error through, or a typing error would pass as protection. An update that touches no row, because a policy hides it, should be looked at too.
- `indexRow`: exactly `{ state, outcome, rev }`, or null. The row must be there when the move has answered, not a job later.
- `withoutIndex`: every write of the index row fails while `fn` runs, the move must not. `indexRow` is read inside `fn`.
- `repairIndex`: writes rows that are missing or behind, then returns.
- `putIndexRow`: the same write as a move's, with outcome null; a lower rev is no error and changes nothing; a higher one is taken (state `waits`, rev 3).
- `note`: `Draw` or null, never an error for a test that is closed. Options: `stage` draws in that stage, `draw` is stored as given unless a row exists, `before` is the visitor, `userId` the person. Units look like `visitor:<uuid>` and `user:<uuid>`. `userId` is a new id of nobody: when the column refers to a user table, the adapter must make that user first. Up to ten calls run at once.
- `unitRow`: `version`, `stage`, `share`, `counted`, `userId`, or null.
- Other tests in the same database: a watch job or repair that goes over all tests should be told in its tests to look at its own only. ST28 has tests that are one and two days old, past their last day of intake, and expects one of them to stay `running` for a few seconds.

Deviations:

- `stories/helpers.ts` is a file the brief does not name; it lies inside the owned folder.
- `memory-home.ts` has 257 lines ("under about 250").
- The full `pnpm verify` was not run: the brief asks for the three phases only and the plan says this step has none, because it adds tests only.
- While reading, one shell command also printed the briefs of TAB1S05 to TAB1S07, which the common rules say not to read. The output was cut off before them and I did not open the saved copy, so nothing of them went into the stories.

Decision line added under `## Final build, track TAB1` in `docs/DECISIONS.md`.

Skipped: none.
