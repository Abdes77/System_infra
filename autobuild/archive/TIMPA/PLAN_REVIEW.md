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
| B12 | `source` cannot be computed | Accepted. `goOn.source`, a `goes on:` test (TIMPAS04). Now optional, see C4. |
| B13 | A repeated reading cannot be recovered | Accepted. TIMPAS09: delete this step's own earlier row first. |
| B14 | "Added lines only" has no command | Accepted. TIMPAS01's gate, against the commit before the step instead of a fixed one, so that a merge of `main` does no harm. |

## Rulings of the chain session

After the review the chain session answered on the call. TIMPAS01 (TIMPAS01A since a replan) was under build and is unchanged.

| # | Ruling | Where |
| --- | --- | --- |
| C1 | `stillToAsk` as `{ table, from }[]`; the core stores it unread and looks only at whether it is empty | SPEC Q40.64, TIMPAS02 `ToAsk`, TIMPAS04 contract 1 |
| C2 | Failed tables count as asked and are reported in `dropped` | TIMPAS04 `Unfinished`: `not_finished` (asked, no result), `not_asked` (the call stopped before the model) |
| C3 | Withholding is TIMPA's alone; no value of any row leaves at `none` | TIMPAS02 "What is sent", three tests `samples: none`, report line `At none:`; TIMPAS04 on the request that was sent; TIMPAS07 attack 2. Options' labels of `targets` are the customer's set-up and are sent; the kind of a column is the one thing read off cells, as design part-40-core 4.4 says |
| C4 | `goOn` works from `{ plan, stillToAsk }` alone | TIMPAS04 `openOf`, `readToAsk`, `done` on the first entry; TIMPAS06 runs every case that way. Replaces A10's and B12's need of `open` and `source` |
| C5 | `goOn: { plan }` is a first call; what a profile or person settled stays | TIMPAS04 contract 1 and "What is open"; TIMPAS02 `askableColumns` (only a new field as rule O8 writes it is the rules' own), TIMPAS03 rule 1 |

## After TIMPKS09D

| # | Fact or ruling | Where |
| --- | --- | --- |
| D1 | `proposePlan` is merged before TIMPAS03 | TIMPAS03 on; no merge after TIMPAS05, the one before TIMPAS08 stays (see E1 for TIMPKS09E). Replaces part of B2 |
| D2 | What the briefs had wrong about it | A date question is asked on a new field too, and from two alternatives on; a reference is unresolved whatever the reason of the match; a table without data, unnamed or of a repeated name is `type_unknown`; a repeated column name means its first column; a new field is shared between tables of a type only when equal (TIMPAS03 rules 2, 3, 5, 6; TIMPAS04 `openOf`). `openOf` so written was tried in a scratch folder against `proposePlan` on the 40 open tables, alone and three a file, with and without new fields: 156 of 156 equal |
| D3 | The figures to plan with | The code has the limits 0.5 and 0.1 (`O1 outcome: FALLBACK`): fresh tables 33.3 % right, 1.6 % wrong, type 47.6 %. 49.2 % and 66.6 % belong to 0.45 and 0.05, which were taken back there and come again with TIMPKS09E. Nothing asserts a share or a limit, so both pairs hold |
| D4 | Cases like an unknown file | TIMPAS05: 12 files more, tests `shape:`; 54 quality cases |
| D5 | The fresh tables are measured, never tuned on | TIMPAS06 does not run on them; TIMPAS06B once, after its tuning, in a test of its own that asserts no share; TIMPAS08 and 09 repeat the figure |
| D6 | More calls per file | TIMPAS06B `Calls per file:`; the size of 12 columns stays |
| D7 | Models | Reviews of TIMPAS08 and TIMPAS09 opus, high (replaces B8's rule for them and B9). The steps keep their models: TIMPAS03 to 07 use two packages or guard the tenant's data, and none is dearer than opus, high |

## A type given by the caller (TIMPKS09E)

| # | Ruling | Where |
| --- | --- | --- |
| E1 | `proposePlan` gets `types`; we write no second copy of its rules | TIMPAS03B `settleTypes`. Merge before it; TIMPAS04 is of kind `integrate` and stops the run for that, TIMPAS05 no longer |
| E2 | What can go first goes first | Order 03, 05, 04, 03B. The old TIMPAS03 is split where a function ends: `mergeProposal` fills tables that have a type (`no_type` else, for good), `settleTypes` gives one. No stub: until 03B an open type stays open, and nobody calls `proposeWithModel` before TIMPS1. TIMPAS06 needs 03B, since cases without a type cannot pass before |
| E3 | If TIMPKS09E is not pushed when nothing else is left | The fallback in TIMPAS03B, one marked function behind the same shape; TIMPAS08's gate refuses the mark |
| E4 | No share, no limit value in a test | TIMPAS05 `shape:` by counts of clear cases; TIMPAS06B's ceiling tests check each right answer, shares are printed. Replaces D4's shares. KIMP2's own targets and the 85 % of a quality case stay: they count only what was asked |

## Warnings of `validate`

- First version: "milestone M1 has 4 steps but no integrate step". Answered by B2: TIMPAS05 is of kind `integrate`.
- Now: no errors, no warnings.

## For the orchestrator

- Line for `autobuild/FABLE_OWED.md`: `| TIMPA | plan review | completeness and architecture critic of the plan (run on Opus at high) | autobuild/PLAN_REVIEW.md |`

## After TIMPK's end and the merge of 71700b6a (23 December 2026)

`TIMPAS03` was issued before the merge and is `TIMPAS03A` now; where this section differs from the ones above, it holds.

| # | Fact or ruling | Where |
| --- | --- | --- |
| F1 | TIMPK is finished: every wait, merge, fallback, mark and check for it is gone. Replaces B2's rest, D1, E1's merge and E3 | All briefs; the gates; TIMPAS07 is of kind `harden` now. TIMPAS04 stays `integrate`: it joins request, types and merge, and its stop costs no agent |
| F2 | TIMPAS03B stays a step, now a pure function on a cheaper model, **before** the cases and the call. Folded into 03A or 04 it would make the two largest steps larger; before the call no version of it exists with types left open | Order 03A, 03B, 05, 04, 06, 06B, 07, 08, 09; the `settles:` tests and the time reserve moved to TIMPAS04 |
| F3 | `openOf` tried anew against the final `proposePlan`: 40 open tables, alone and three a file, with and without new fields and given types, 300 of 300 equal. The rule did not change; a named e-mail column, a two-digit birthday and unproven signs are `column_unmatched` by it | TIMPAS04 |
| F4 | Open instead of guessed, in the merge too: `short_year`, `signs_unproven`. Two open tables (`en-08`, `mx-10`) have a right field whose signs the cells do not prove, so signs that the answer itself names after seeing cells are taken, with `check: 'signs'` for a person | TIMPAS03A rule 9, TIMPAS05 `expectedAnswer`, TIMPAS07 attack 8 |
| F5 | The `path` of a `planSchema` error holds a cell; a plan is fixed after the first `applyPlan` | TIMPAS03A, 03B, 04, 05, 07 |
| F6 | Time: rules, `openOf` and request for a given plan stay under 0.5 s; `settleTypes` 0.1 to 1.5 s, so the reserve of 3 s stays, now part of the turn's time in TIMPAS04. Rules over a whole large file can take a minute: the core runs them in a job and calls from a request with `goOn` | SPEC Q40.64, TIMPAS04 contract 1 and 2 |
| F7 | A first call may not pass the `[]` that `intake_projects.plan_to_ask` starts with: that means done. Leaving the list out, or every table as `{ table, from: 0, type: true }`, gives the same requests (tried) | TIMPAS04 contract 1, a `goes on:` test |
| F8 | New case: `Direktnummer`, `Kontaktens mejl`, `Revisorns mejl` in an organisation table; 55 quality cases | TIMPAS05, the gates of 05 and 06, TIMPAS06B's tuning |
| F9 | The failing test of TIMPAS02: its column needs no header (`column_1` for `Q`) to separate the two files; tried, all assertions kept | TIMPAS03A, with a gate line for the two assertions |
| F10 | Models: 03B and 06 sonnet, medium; 08 opus, high (two calls at once); reviews opus, high; no fable. The review of TIMPAS07 is final on opus (`COORDINATION.md` section 13), so its line for `FABLE_OWED.md` is dropped | plan.json, SPEC |

`validate`: no errors, no warnings.
