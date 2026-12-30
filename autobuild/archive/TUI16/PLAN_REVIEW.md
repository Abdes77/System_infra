# Review of the plan of TUI16

Planned on 24 December 2026 by one agent (Opus, high) against the branch at `4dc8235d3`. Three critics (Opus, high, read-only) read the
spec, the plan, the briefs and `steps/tui16-checks.mjs`; the planning agent applied their findings the same day. One round.
The findings below are in the critics' order; the step numbers are those of the plan as it is now (16 steps; the first version had 13).

## The validator

`node autobuild/ab.mjs validate`: 16 steps, 0 errors, 1 warning:
"the last step should be kind accept (final KPI readings, end-to-end run, build report)". Answer: the documents come after the
acceptance, because they state its readings; `autobuild/CHAIN.md`, "A track session, step by step", step 3, orders it so.

## Rules for the session

- **"The strongest model" means `opus` for this track.** `ORCHESTRATOR.md` names it for the rewriting of a plan or a brief (rescue, milestone
  refresh); `COORDINATION.md` section 13 gives planning to Opus at high. `fable` is not in `models`; it comes in only for the review of
  TUI16S13, by `node autobuild/steps/tui16-checks.mjs fable in`, and goes out after it by `fable out`, each followed by
  `node autobuild/ab.mjs replan`. The report of TUI16S12 ends with how to decide, the report of TUI16S13 with how to go back.
- **`max_attempts` is 3**: the third attempt of a Sonnet step runs on Opus, the third of an Opus step on Opus. While `fable` is in, it is 2.
- **Deviation, for the keeper of the tooling**: section 13 puts a step that failed once on Opus at high. `ab.mjs` (`ladder`) gives the second
  attempt of a Sonnet step to Sonnet at high and only the third to Opus. A track may not change `ab.mjs`; nothing is added to work around it.
- **Product code after the independent review and its repairs** (a red acceptance, a merge of main): a step `TUI16S14b` (kind harden, Opus at
  high, an Opus review of its own) before the acceptance, which is planned again as `TUI16S15a` with its own id in its checks; or, at closing, an agent
  that did not see the change reads it, and here stands a line that begins `TUI16 code reviewed again up to:` with the commit.
- **A dropped review** (`state.json`): a step that reviews those commits again, and here a line `<step> reviewed again in <new step>`.
- The kind `integrate` of TUI16S08, S11, S12 and S13 has one effect: the run pauses after them and the session reads "Plan changes needed".

## Critic 1: completeness and architecture

1. MUST, the card can hide a value (`multiReference`, `attachment`) beside Confirm: applied. S06 `useValueWords` covers every field type; S09 `complete` needs words that say exactly which; a table over all types in both.
2. MUST, raw ids shown: applied. S06: names resolved or "Not available", never an id; tests with an unreadable reference, an `orgUnit`, a `legalEntity`.
3. MUST, `reread` races with `converse`: applied. S04: merge by `seq`, pending and failed questions survive, tests for both orders.
4. MUST, a confirmed update says "No change": applied. S09: a confirmed card shows only what was set; test after the record was read again.
5. MUST, the hand-over to TUI01: applied. `place: 'user'`; the block needs no open page (`useRecordTypes`, S03; test in S04), so the Ask panel needs no wrapping; `OwnPage` is dropped, `/chat` has its own `h1` and the block none; S16 looks how far TUI01 is and writes the hand-over.
6. MUST, an error in the builder's preview: applied. S04 `notKept()`, S05 calls it; test "a preview shows no list and no error".
7. SHOULD, answers without parts: applied. S04 reads again, then explains; test.
8. SHOULD, opening a record destroys the conversation: applied. S03: from the drawer into a window, else into the drawer; test.
9. SHOULD, Confirm after a certain refusal: applied. S10: "Ask again" is the main button as soon as the change is seen. Confirm stays as the plain button there, because the first row may have been an old one from the cache; after a conflict it is gone.
10. SHOULD, a filtered chart: applied. S07: a note without naming the filter; test.
11. SHOULD, "no byte of the first load": applied. The claim is about code (spec, corrections 7); S15 records the growth of `en.json`; S16 says it so.
12. SHOULD, missing pictures: applied. S12 has 26 names, `card-begun`, `card-incomplete`, `conversation-gone`, `conversation-failed`, `list-failed` and `not-kept` among them.
13. SHOULD, "shows its run" closed without being built: applied. S16: the row names TUI04 as open; also under `For the chain session:`.
14. SHOULD, keys switched on in the shared `gallery`: applied. S02 seeds a workspace of the track's own, `fjord`; `gallery` is untouched.

## Critic 2: step design

1. MUST, a red acceptance dead-locks: applied. The base is the newest review of `TUI16S14…` or the line above; S15 says which step and review follow.
2. MUST, whole suites only after the review: applied. S12 runs all of the browser suite in GitHub's three parts and repairs, before S13.
3. MUST, a dropped review passes: applied. `tui16-checks.mjs reviews` reads `state.json` for every step, the independent review by name.
4. MUST, `awaited` misses floating promises: applied. It walks the syntax tree (`@swc/core`; TypeScript 7 has no parser API for scripts); the critic's five cases and 13 more are its `selftest`, which S02's gate runs; no false alarm in the 81 files of `e2e/`.
5. MUST, gates pass without the scenarios: applied. `titles` reads `test.step`; ten fixed titles each for S08 and S11, eight tests for S03.
6. MUST, acceptance without a full verify: applied. S15 always runs it; its gate runs the phases and the tests in two halves, as T13B's.
7. MUST, "attack 9" too early: applied. It is built and asked for in S10.
8. MUST, props undefined: applied. `AnswerPartsProps` in S04, `Decision`, `Decisions` and `ProposalCardProps` in S09; the decisions live above the messages, by proposal id; S10 reads all files it changes.
9. MUST, "empty list" breaks with S11: applied. S08 asks that the list does not hold this conversation and that `get` answers `NOT_FOUND`.
10. SHOULD, `shell 334` proves nothing: applied. `chat-block` is a marker from S03 on, each call names the markers it expects, and Recharts may not be among the chat's static imports.
11. SHOULD, old readings count: applied. A reading must be newer than the last commit of product code.
12. SHOULD, K3 to K5: applied. `kpi:k5` runs; S15 says in one line each why K3 and K4 do not.
13. SHOULD, the list of server answers: applied. `PROPOSAL_LIMIT` and `HISTORY_UNAVAILABLE` stand in S10 and in its table-driven test.
14. SHOULD, S01 does six things: applied. The limit is a step of its own (S01).
15. SHOULD, the mock-ups are not named: applied. S09 names both files and what to look at.

## Critic 3: model, effort and cost

1. MUST, escalation reaches Fable: applied. `models` haiku, sonnet, opus; `max_attempts` 3.
2. MUST, a safeguard that cannot be carried out: applied. The sentence is gone.
3. MUST, nobody makes the session decide: applied. The last section of S12's report is given word for word and the gate looks for its lines.
4. MUST, how to read the usage: applied. The method is quoted there; the margin is 0.65; no figure means Opus and the line in `FABLE_OWED.md`.
5. MUST, a repair after the review can never pass: applied, as critic 2, finding 1.
6. MUST, first full run and first look after the review: applied. S12, before S13.
7. MUST, background commands cut off: applied. Every brief says `timeout` 3600000 and 20 to 35 minutes.
8. SHOULD, the reviewer repairs his own findings: applied. S13's reviewer only reports (the gate refuses a changed file); S14 repairs, with an Opus review.
9. SHOULD, the second attempt stays on Sonnet: recorded above as a deviation.
10. SHOULD, rescue reaches Fable: applied by the first rule above.
11. SHOULD, the acceptance is two jobs: applied. The pictures are in S12.
12. SHOULD, the same code read twice: applied. S08 reads the files, no diffs.
13. SHOULD, gates that prove nothing new: applied. No `kpi:k2` before S15 (S14 runs it only when the server changed), no `actions.test.ts` in S11, `shell` in the gates of S03, S07, S10 and S15 only.

## Overlaps, as the session ruled

The whole suites and the pictures are one step (S12, Opus at high, because it repairs across packages) rather than a Sonnet step for the pictures alone. The seed
gets a tenant of its own rather than `gallery` with a listed deviation. TUI01's code is not used; only the hand-over is corrected.
