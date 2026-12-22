# Plan review of track TIMPA

The planning agent wrote the plan from `autobuild/SPEC.md` (step outline TIMPAS01 to TIMPAS09), the code of this branch and
the briefs of TIMPK and TIMPS1. Two read-only critics then reviewed it:

- **Critic A**, completeness, architecture and security: opus, high (would have been Fable; owed, see "For the orchestrator").
- **Critic B**, step design, model, effort and cost: opus, high.

The coordinator ruled on each finding; the planning agent checked them against the code first. No finding was refused. Four were
applied in another form than the critic's first proposal (A5, A8, A11, B5); the lines say how. The plan had 9 steps and has 10 now.

## Critic A

| # | Finding | Outcome |
| --- | --- | --- |
| A1 | The AI is never asked about columns the rules made a new field of | Accepted. TIMPAS02 "What is askable", TIMPAS03 rule 1 (the rules' new field stands when the item is dropped); quality cases (TIMPAS05) and ceiling (TIMPAS06B) run with `allowNewFields: true`. The planner's stricter rule is gone for these columns. |
| A2 | Empty rows break the rules and the choice maps | Accepted. Tables are whole (TIMPAS02 `MapTable`, TIMPAS04 contract 2); labels are matched over all distinct values first, references pass O7 (TIMPAS03 rules 3, 6); no rows is `no_rows`, never a guess (rule 8). |
| A3 | Columns beyond the limit are never asked | Accepted. A `stillToAsk` entry is `{ table, from }`, `from` only grows (TIMPAS02, TIMPAS04); a table of 100 columns is tested in both. Differs from the spec's list of names: decision line. |
| A4 | 40 columns do not fit into 20 s | Accepted. `MAX_COLUMNS_ASKED` 12 (TIMPAS02); TIMPAS06B reports the size of request and answer. |
| A5 | A full name can never be split | Accepted. TIMPAS03 rule 7. Both halves are taken together or both dropped (`half_name`), so half a name is never lost; TIMPAS05 counts a split as no field, on its own as `splits`. |
| A6 | The time limit leaves out the rules | Accepted. TIMPAS04: the clock starts on entry, `MIN_TURN_MS`; with `goOn` the turn is always made, so the loop ends. |
| A7 | Failures without a defined ending | Accepted; `providerFailure` and `taskSettings` do behave as described. TIMPAS04: the table of endings, one catch-all, a test each. |
| A8 | Usage lost in two endings | Accepted; both confirmed in `sdkTurn`, `runTurn` and ai 7.1.1. TIMPAS04 "Usage", three estimates. The model id tells of the fallback only for a misfit; a fallback that times out gives no id, so there the estimate stays at one ask. |
| A9 | `none` sends counts | Accepted. TIMPAS02 "What is sent", with a `samples:` test. |
| A10 | The call does not fit the core's port | Accepted. "The contract for the caller" in TIMPAS04; a message to the chain session goes out now. |
| A11 | A type settled by the AI loses the rules' certainty | Accepted. TIMPAS03 rule 2: `matchHeaders` for key, label and concept and O5 for `sourceId`, in our own code. The other way, asking TIMPK for a fixed type, is not taken. |
| A12 | Gaps in the size rule | Accepted. TIMPAS02: rows are cut first, a last cut for targets, one type of 200 × 200 options tested. |
| A13 | The AI's guesses leave no trace | Accepted. `date_order` is not asked with `none` (TIMPAS02); `taken` is returned (TIMPAS04). |
| A14 | An old error in the plan wastes the turn, a hidden key could be sent | Accepted. TIMPAS03 "How" (only new errors count), TIMPAS02 (a settled key only if it is in `targets`), a `goes on:` test in TIMPAS04. |
| A15 | The allowance is spent before it is known that there is something to ask | Accepted. The request is built in step 2 of TIMPAS04, before any count. |

## Critic B

| # | Finding | Outcome |
| --- | --- | --- |
| B1 | `models` lists fable | Accepted. haiku, sonnet, opus; the sentence in TIMPAS07 and its `why` follow. |
| B2 | The merge of TIMPK has no place in the run | Accepted. TIMPAS05 and TIMPAS07 are of kind `integrate`; their reports carry the line under `Plan changes needed:` (checked by the gate). Two merges only: before TIMPAS04 (TIMPKS09), before TIMPAS08 (TIMPKS10). |
| B3 | "Lines removed" of TIMPAS09 can fail through a merge | Accepted. The base is the commit just before the step, in both phases. |
| B4 | The judge is not protected | Accepted. The generator had left out files that do not exist yet. TIMPAS06 protects the cases, `case.ts`, the checks and their test; TIMPAS06B also TIMPAS06's files. The gates of 05 and 06 prove the files exist, since a missing path would switch the guard off. |
| B5 | "Only added to" is proven by nothing | Accepted, for the tests, cases and checks but not for `intake-map-run.ts`, which TIMPAS08 may repair. A reviewer who corrects a test names it under `Tests corrected:`; the gate looks for that line. |
| B6 | Reviewers run the full verify | Accepted. TIMPAS01 to 08: this step's checks only. TIMPAS09: the full verify only if more than documents changed. |
| B7 | `Verify: exit 0` is only a sentence | Accepted. A log per step, `.tmp/<step>-verify.log`, read by the gate. A log lost after the build was committed is no fault in the review phase. |
| B8 | TIMPAS01 one tier too high | Accepted. sonnet, medium; review opus, medium. |
| B9 | TIMPAS09's review adds little | Accepted. Review opus, medium. |
| B10 | TIMPAS06 is too big | Accepted. TIMPAS06 (run and readings, sonnet, high) and TIMPAS06B (ceiling and tuning, opus, high). |
| B11 | `none` sends counts | Accepted, with A9. |
| B12 | `source` cannot be computed | Accepted. `goOn.source`, a `goes on:` test (TIMPAS04). |
| B13 | A repeated reading cannot be recovered | Accepted. TIMPAS09: delete this step's own earlier row first. |
| B14 | "Added lines only" has no command | Accepted. TIMPAS01's gate, against the commit before the step instead of a fixed one, so that a merge of `main` does no harm. |

## Warnings of `validate`

- First version: "milestone M1 has 4 steps but no integrate step". Answered by B2: TIMPAS05 is of kind `integrate`.
- Now: no errors, no warnings.

## For the orchestrator

- Line for `autobuild/FABLE_OWED.md`: `| TIMPA | plan review | completeness and architecture critic of the plan (run on Opus at high) | autobuild/PLAN_REVIEW.md |`
