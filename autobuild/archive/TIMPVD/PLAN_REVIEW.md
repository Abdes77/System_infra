# Plan review of TIMPVD

Three read-only critics (opus, high) on 24 December 2026, 45 findings; the planning agent applied them.

Applied differently from what a critic asked:

- Archived boards are a known limit, not counted: counting would list deleted ones too, at the customer's daily calls.
- "Stop at half the day's quota" cannot be built (no header shows the day): a finding for TIMPVW, with a `calls_needed` notice per object.
- The floor of the full-run proof is 90,000 tests in 2,150 files (90,259 recorded on main 42dad6d6b).
- Cells calculated from lower levels are empty with a notice, because a stored sum would count twice.
- Screens: none here; orders 471 and 507 give them to TIMPVW.
- Full runs: the connector step, the hardening step (which covers the three source steps) and the measuring step (order 159).

The three reports follow as they were given.

## Critic: architecture

Review of plan TIMPVD, completeness and architecture. This comes from reading only; nothing was run or changed. "VF" = autobuild/VENDOR_FACTS.md, "S01" to "S05" = autobuild/steps/TIMPVDS0x.md. I found nothing in the plan that switches the key on or calls the vendor.

**1. MUST: the connector is told to judge answers by things `read` cannot see.**
- File: S02 "Answers".
- Evidence:
  - `ConnectorOperation.read(res, declared?)` (connectors/registry.ts) gets no input. `EgressResponse.call` holds only method, host and path (egress/src/types.ts), and here the path is always `/v2`.
  - So `read` cannot decide "more items than `limit`", "another board's id", "at `limit` 1 `rate_limited`", or "204/304 on the first page only".
  - A builder who remembers the input between `build` and `read` creates shared module state. Two parallel reads of two tenants would then be judged by each other's input.
- Correction:
  - Move these four rules to S03 (the source), which knows `q.size`, the object and the cursor.
  - The connector returns neutral markers beside the data, for example `{ empty: true }`, `{ field_limit: true }` and the raw board id.
  - S02 forbids any state between `build` and `read`. S02's tests for these rules move to monday.test.ts.

**2. MUST: subitems the vendor cuts are lost, and the read still ends `done`.**
- File: S03 "subitems" and "Done when" ("a list shorter than `subitems_ids` (the notice)").
- Evidence:
  - This contradicts S03's own outcome ("a read that cannot be whole ends with a code"), Q40.288 and KIMP20.
  - VF: no page promises that the nested list is never cut.
  - One parent with over 1,000 subitems also stops the whole object with `too_large`, so all later parents are lost too.
- Correction:
  - Put the missing ids into the source's own cursor and read them on the next page with root `items(ids:)`, at most 100 ids a call (VF confirms the argument and the maximum). S01 checks that it answers for subitems.
  - The pattern exists: `readLines` in intake/sources/pipedrive.ts.
  - Only ids still missing after that are a notice. This also removes the 1,000 limit.

**3. MUST: a board that needs over 60 minutes, or more calls than are left that day, never completes.**
- File: S03 "Known limits" ("is read anew"); HARDENING_LIST row 6.
- Evidence:
  - "Read anew" starts from row 1 with the same speed and quota. TIMPVW Q40.338 allows three restarts, then the run pauses.
  - Subitems of 100,000 parents at 100 a page are 1,000 calls. That is a full Standard day, five Free days, and needs a page every 3.6 s.
  - The runner never raises a halved size, so one dense stretch makes the rest hopeless.
  - Row 6 asks for either a way to go on without the vendor's cursor or a count that shows the problem beforehand. The plan gives neither for subitems.
- Correction:
  - S01 checks on the vendor's pages whether one group can be paged by itself (`groups(ids:) { items_page }`; VF does not list it). If so, S03 reads group by group with a fresh cursor each, and the source's cursor holds the group.
  - If not, S03 refuses a hopeless restart in advance through the notice of finding 8, and the limit reads "is never completed", not "is read anew".

**4. MUST: columns of the child board are not guarded, and may not be readable at all.**
- File: S02 rows `import_children` and `import_fields`; S03 "each page compares the board".
- Evidence:
  - `import_children` carries "the same guard", which is the parent board's columns. The subitem columns stand on the child board (VF "Subitems").
  - A child column deleted or retyped during the read therefore gives empty cells without a code, although S03 calls row 13 closed.
  - `import_fields` for a child asks `boards(ids:)` of a sub-item board. S01 lists that as unconfirmed, and no fallback is planned. `subitem_columns` exists only from 2027-01.
- Correction:
  - Ask the child's columns on every page and compare them: a second root field `boards(ids: [$child]) { id state columns { id type archived } }`, or `subitems { board { id columns … } }` if the vendor refuses the first.
  - Name that second form as the fallback for `import_fields`.
  - Add "a child column goes or changes type" to the describe `columns that change`.

**5. MUST: on multi-level boards with a rolled-up status, every row loses its status.**
- File: S03 "A status that answers as a rolled-up `BatteryValue` is empty, with a notice".
- Evidence:
  - VF: such a column answers as `BatteryValue` for "leaf items too". The leaf's own stored status is thrown away, not only the parent's calculated one.
  - VF also says other rolled-up cells are empty unless `capabilities: [CALCULATED]`. For numbers and dates S03 plans no notice, so they are empty without a word.
- Correction:
  - S01 finds out what a leaf's `BatteryValue` holds (its fields are not in VF). S03 takes the label of a leaf from it.
  - Every rolled-up column, not only status, gets a counted notice, recognised by the column's `capabilities` or settings.
  - The fake shows a leaf and a parent of both kinds.

**6. MUST: S05 depends on a file that does not exist.**
- File: S05 "Read" and TIMPVD-1.
- Evidence:
  - `autobuild/VENDOR_TERMS.md` is not in the tree or in git history; only S05 names it.
  - S05 must quote a clause "word for word" from it, and its gate wants an `https://` in that entry. The builder would have to invent or search for it.
- Correction: commit the file before the run starts. Otherwise rewrite TIMPVD-1 to say the terms were not read, with the address of the page the owner must open.

**7. SHOULD: halving does nothing for subitem pages at first.**
- File: S03 "pages of at most 100 parents (fewer when the runner lowers the size)".
- Evidence:
  - The runner starts at 500 and halves to 250 and then 125 (run.ts, `too_large`). `min(size, 100)` stays 100, so the identical refused request goes out three times without a wait.
  - For `FIELD_LIMIT_EXCEEDED` the vendor names `retry_in_seconds`, which is ignored.
- Correction: parents asked = `max(1, ceil(size / 5))`. Test that each request after a refusal is smaller.

**8. SHOULD: "the number of calls is given by `objects`" is only claimed.**
- File: SPEC "Decisions taken by default"; S03 "Objects" (`count` of subitems is null).
- Evidence:
  - The dearest objects (parents / 100 calls) show nothing. `SourceObject` has no member for calls, and define.ts is protected.
  - 3,000 boards cost at least one `fields` and one `read` call each: 6,000 calls, or six Standard days.
  - The design's "a read ends for the day at half" is dropped, so a read can use up the customer's whole shared daily quota.
- Correction:
  - `objects` returns a notice per object, `{ code: 'calls_needed', object, count }`, which `Paged.notices` already allows. It is computed from the parent's `items_count`, with the `fields` call included.
  - Pass `account.tier` and the "stop at half" rule to TIMPVW as a named finding.

**9. SHOULD: the fake as described would make the kit cases time out.**
- File: S01 "more than one page of boards in all (100 a page)".
- Evidence:
  - Every active board is a `FakeObject`, and the kit runs nearly every case over all objects. `hostile-param` alone makes about 13 calls per object, so over 1,300 gate calls with database writes.
  - vitest.config.ts sets no `testTimeout`, so the default of 5 s applies. The kit is protected. That this exceeds 5 s is my estimate from the call count, not a measurement.
- Correction: fill the second page of boards with `document` and `custom_object` boards, which are no objects. Keep about ten real boards. Test 3,000 boards only in H18, through `objects`.

**10. SHOULD: a page dearer than the whole minute budget is repeated for 24 hours.**
- File: S02 (complexity budget is `rate_limited`); HARDENING_LIST row 16.
- Evidence:
  - VF: trial, free and NGO accounts have 1M points a minute, while one query may cost up to 5M.
  - `nextWait` never lowers the size for `rate_limited`; only timeouts halve. The read ends as `quota_spent` with no rows.
- Correction:
  - In a 200 answer, if the `RateLimit` header shows the `complexityMinute` window practically unused, answer `too_large`; otherwise `rate_limited`.
  - Since a 429 shows only its status, start each board with at most 100 rows and keep a smaller limit in the source's cursor based on the measured `complexity { query }`.

**11. SHOULD: multi-level boards are recognised too late.**
- File: S02 row `import_objects`; S03 "a multi-level board is found on the first answer".
- Evidence:
  - The list document does not ask `hierarchy_type`, and nothing says how a multi-level board avoids also getting a `<parent>.<child>` object. Its subtasks column names the board itself (vendor note 3.6), so its rows would come twice.
  - `read` then throws away its first page on every such board.
- Correction:
  - Ask `hierarchy_type` in `import_objects`, and create a subitem object only for `classic` boards whose child id differs from the board's.
  - In `read`, take "all levels" from the saved fields (`parent_item` is there only for multi-level boards and subitem objects), so no call is wasted.

**12. SHOULD: rows are not checked to belong to the board asked.**
- File: S02 row `import_page`; S03 calls HARDENING_LIST row 4 closed.
- Evidence: the document asks `board { id }` for subitems only. `boards(ids:) { id }` just echoes the question. Row 4 demands `bad_answer` when the items of page 2 carry another board id, and that cannot be detected.
- Correction: add `board { id }` to `items` in both `import_page` documents. Compare it in the source, with the swap fault of row 4 as the test.

**13. SHOULD: two KPI proofs are weaker than the spec.**
- Files: S01 "at least 1,101 items (three pages of 500)"; plan.json, K6.
- Evidence:
  - Q40.291 demands "at least three full pages … at the page size the source asks for". 1,101 rows are two full pages and one of 101.
  - K6 is "not worse than at the start", but the gate only checks 150 ms and 350 kB, and S05 merely "states the difference".
- Correction: at least 1,501 lean rows. In S05, the gate compares `shellKb` with the merge base's autobuild/kpi.json, with a stated allowance for the catalog texts.

**14. SHOULD: links to two boards lose their target without a word.**
- File: S03 "`refersTo` only with exactly one target board".
- Evidence: HARDENING_LIST row 7, which S03 calls closed, expects "two target boards are told apart". The plan gives a bare list of ids with neither target nor notice. A link to a sub-item board also needs `refersTo` in the form `<parent>.<child>`, which is not mentioned.
- Correction: a counted notice for each column with several targets, and one line in the file head on how the caller resolves the ids. Map a child board id to its object key, or leave `refersTo` out with a notice.

**15. SHOULD: archived boards and items are missing silently.**
- File: S02 (`import_objects` asks active boards only); S03 "Known limits".
- Evidence:
  - Q40.285 names "whether archived items are given" as a point to check. VF confirms that `items_page` gives active items only and that archived items cannot be browsed.
  - S03's known limits do not say so, and no notice or HUMAN_TODO line does either. HARDENING_LIST row 12 wants what is left out by state to be counted.
- Correction: add both to the known limits, to ARCHITECTURE and to the owed screen texts. Count archived boards in a notice through `state` in the list document, or write down why they are not counted.
## Critic: steps

Step-design review of the TIMPVD plan: 15 findings, 3 MUST and 12 SHOULD. I read files only, plus `ab.mjs validate`, which reports the plan valid. I ran no test and no gate command.

**1. MUST. `autobuild/steps/TIMPVDS05.md`: a file it depends on does not exist.**
- Evidence: "Read" and HUMAN_TODO item TIMPVD-1 rest on `autobuild/VENDOR_TERMS.md` ("clauses … with page and date, and a ready-made entry at its end"). The file is not in the tree and not in any commit (`git log --all` is empty). Only this brief names it. The builder must quote a clause "word for word" from it, so it can only invent one or block.
- Correction: commit the file before the run. Otherwise rewrite TIMPVD-1 to use design section 7.1 and 12.TIMP-1, say that nobody has read the terms, and name the address of the page the owner must open.

**2. MUST. `autobuild/steps/TIMPVDS02.md` "Answers": four rules cannot be built where the brief puts them.**
- Evidence: `ConnectorOperation.read(res, declared?)` (`connectors/registry.ts`) never sees the input. `EgressResponse.call` holds only method, host and path, here always `/v2`. `registry.ts` and `call.ts` are protected.
- So the connector cannot know:
  - that an answer holds "another board's id"
  - that there are "more items than `limit`"
  - that `FIELD_LIMIT_EXCEEDED` came "at `limit` 1" (which must become `rate_limited`)
  - that an empty 204 is "on the first page only"
- S02 may not touch `src/intake` either, and its describes `errors` and `no board` ask for these cases "on page 1 and page 2".
- Correction: S02 returns the board's id and the rows, one fixed code for the field limit, and an empty output for 204/304. Move the four comparisons, with their tests, into TIMPVDS03 (Interfaces and "Done when"). Say so in both briefs.

**3. MUST. `plan.json`, last check of S02 to S05, and the four gate notes: "at least 63,000 tests" no longer proves a full run.**
- Evidence: the last full runs recorded in this tree are 84,209 passed (TUI05A, on main cc4631227) and 90,196 passed, 63 skipped (`docs/BUILD_REPORT.md`, TIMPP closing, main 42dad6d6b). A run that leaves out about 30 % of the suite passes the gate.
- Correction: take the count from a full run on the start commit and set the floor just below it (about 90,000). Also require a minimum number of test files (`testResults.length`). Change the number in the four briefs too.

**4. SHOULD. `TIMPVDS04.md` "Interfaces" against its gate (check [5]).**
- Evidence: the brief lets a high finding that needs a protected file stay unrepaired ("is written in the report with what the read does meanwhile"). The gate demands the literal text `Open at high: 0`. An honest report fails, and a false line passes.
- Correction: keep the gate. Replace the sentence with: such a finding means `STATUS: BLOCKED` with file and line, and the chain session decides.

**5. SHOULD. `TIMPVDS03.md` against `HARDENING_LIST.md` row 14 and S04.**
- Evidence: S03 files "rows moved while reading" under known limits in the file head. Row 14 expects the row or a notice, "never plain `done`". S04 defines "rows … missing without a word" as high. S03 therefore plans what S04 must repair. The `import_page` document of S02 does not ask for `items_count`, which such a notice needs.
- Correction: add `items_count` to the `import_page` documents (S01 and S02). In S03 keep the first count and the rows read in the source's cursor, give a notice when they differ at the end, and name a test for it.

**6. SHOULD. TIMPVDS01 is two steps in the wrong order, on the cheap tier.**
- Evidence: one Sonnet/medium step does web research, a report with 25 or more facts, all query documents, and a fake with about 20 vendor behaviours and 12 describes. The Pipedrive fake is 1,630 lines and was built on Opus/high. `SPEC.md` suggests opus, high here. The fake is also written before "Plan changes needed" can correct the briefs it is built from.
- Correction: split it. S01a does the facts and "What exists"; the chain session then corrects the briefs; S01b builds the fake. Put S01b on Opus/high, or name in `why` what catches a wrong fake.

**7. SHOULD. `RULES.md` "Environment" contradicts TIMPVDS01.**
- Evidence: RULES says the npm registry and GitHub are reachable, "no other host". S01 must "look once more, on `developer.monday.com`", and its reviewer must "open the pages". A builder who follows RULES marks everything "not confirmed", and the gate counts that as an origin.
- Correction: state in S01 that the site answered on 24 December 2026, how to read it (page address + `.md`), and that this is the one exception to that RULES line. Require one line in the report for each of the listed open questions, with the page tried.

**8. SHOULD. `TIMPVDS03.md` "Reading": the 100-row fallback is left open although the plan already measured it.**
- Evidence: S03 asks for at most 100 rows in a board's first request if `too-many-rows` takes "over 1.5 s or 1 GB". S01 reports 3 s and 1.2 GB at planning. The condition is already met, so every customer board of over 100 rows would pay an extra call of a daily limit (200 on Free) because of a test fault.
- Correction: decide it in the plan. Either accept the measured cost and drop the clause, or fix 100 as the rule, give the reason, and count the call in "calls a read takes".

**9. SHOULD. `TIMPVDS03.md` subitems: the same refused request is sent three times.**
- Evidence: the page size is 500 and children are capped at 100 parents. After `too_large` the runner halves 500 to 250 to 125 to 62 (`run.ts`, `half`). With `min(100, size)` the sizes 500, 250 and 125 all ask for the same 100 parents. Each repeat is one more call, and S04 demands "never two calls for one question".
- Correction: specify parents = `max(1, min(100, ceil(size / 5)))`, and test that each request after `too_large` asks for fewer parents.

**10. SHOULD. Hardening rows are called closed, but no "Done when" item proves them.**
- Evidence: S03 says rows 8 and 12 are "closed here", but its "Done when" names neither. Missing are a label renamed or added after page 1, both settings forms, and boards that are private, multi-level or of an unread type. S04 says row 29 has tests "from the steps before", but neither S02 nor S03 lists the `askSource('account')` test.
- Correction: in S03 bind `cells` to row 8, `objects` to row 12 and `refusals` to row 29 (both answers give `signed_out`). Otherwise add H8, H12 and H29 to the describes S04 must have.

**11. SHOULD. TIMPVDS05 is too large, and it undoes a split the archived plan made on purpose.**
- Evidence: `archive/TIMPV1/PLAN_REVIEW.md` P4 split "measuring and writing" into S09 and S10. Here one Sonnet/medium step writes the live test, runs acceptance, K6 and a full verify of up to 43 minutes, and writes sections in five documents with five owner items.
- Correction: split it into S05 (live test, readings, commands, full verify) and S06 (documents, with the sentence-by-sentence review). The last step stays kind `accept`.

**12. SHOULD. `plan.json` S05 check [10] can fail with the work right.**
- Evidence: "No removed lines" is measured from the last TIMPVDS04 commit. If `main` is merged between S04 and S05, lines other tracks removed or reworded in `HUMAN_TODO.md`, `HOWTO.md` or `BUILD_REPORT.md` count as this step's.
- Correction: compare with `$(git merge-base origin/main HEAD)`. After a merge that leaves only the track's own changes.

**13. SHOULD. S01 to S04: the gates need top-level describes, and the briefs do not say so.**
- Evidence: every gate tests `ancestorTitles[0]`, the outermost describe. A builder who wraps the cases in `describe('monday connector', …)` meets "a passing test in every describe named" and still fails.
- Correction: add to each gate note: "each named describe is top level, and its title is the name alone or the name followed by a space".

**14. SHOULD. TIMPVDS03 may repair the connector but not its labels.**
- Evidence: S03 "Owns" repairs of `connectors/types/monday.ts`. Every operation and input needs a `labelKey` present in `en.json` (`test/connectors/registry.test.ts`, "labels are catalog keys…"). `en.json` and `ar-XB.json` are protected in S03, so a repair that adds an input or operation blocks the step.
- Correction: unprotect the two catalogs in S03 for added lines under `connectors:monday` only, with a numstat check for no removed lines. Otherwise say that such a repair is reported to the chain session.

**15. SHOULD. The plan's reason for building no screens cites a rule that says the opposite.**
- Evidence: the `plan.json` note and S05 cite `CHAIN_D.md` difference 5. That difference says a track builds its screens with its feature, and exempts only plans written under the old rule. This plan is dated 24 December, after the change of 23 December. `SPEC.md` "Out of scope" cites builder rule 16, which now also requires the screen.
- Correction: the chain session records one line in `docs/DECISIONS.md` saying which track owns the picker, token field and board list (for example TIMPVW). The notes and S05 cite that line. If no track owns them, add a screen step.

## Critic: cost

Review of plan TIMPVD for model, effort and cost, at 89cfbf2d6. I read only; I ran no tests. "TIMPVG" and "TIMPVM" are the two sister vendor tracks, read on `origin/claude/final-build-timpvg` and `-timpvm`. "Order N" is an order on the board (`claude/coord`).

1. **MUST: the reviewer notes invite empty reviews.**
   - File: "Reviewer." line of steps/TIMPVDS01.md to TIMPVDS04.md ("No change, no run").
   - Evidence: order 231 names this wording ("no change: no rerun") as the cause of two one-minute connector reviews in TIMPVG. A stronger reading then found three medium faults there. Chain D's rule since then is that a reviewer runs the step's tests and tries to break them, follows each operation to all its callers, and lists what it ran. Order 237 adds that every review plants a fault.
   - Correction: put that text in S01 to S04. Keep "the full verify is not repeated without a change to a shared file".
   - No Fable review is missing. Sign-in, permissions, isolation and `call.ts` are untouched and protected. FABLE_OWED.md closed the same case (TIMPV1S05a) as "done on Opus, sufficient".

2. **MUST: S03 is on a dearer model than the table gives, and is too big for one step.**
   - File: plan.json TIMPVDS03 (opus, high).
   - Evidence: it is one package with a written spec and named tests, which COORDINATION section 13 puts on Sonnet, medium. The `why` calls it "concurrency", but it is the vendor's data that moves; our code has no locks or parallel writes. It has 15 describes plus all kit cases, and the model file `pipedrive.ts` has 1,032 lines. TIMPVM built the same thing as three Sonnet/medium steps (S04 to S06) in 2, 1 and 1 attempts.
   - Correction: split into three Sonnet/medium steps, each with an Opus/high review:
     - (a) `monday-cells.ts`: fields, options and cells, as pure functions.
     - (b) Objects, users and the whole read of boards.
     - (c) Subitems, levels, moving lists and columns, all kit cases, KIMP20 to KIMP22.
   - Keep the reviews strong: TIMPVM still needed repair steps after a later outside reading.

3. **MUST: `fable` stands in `models`.**
   - File: plan.json `models`, and the first note.
   - Evidence: `ladder()` and `reviewer()` in ab.mjs take the strongest listed tier for attempt 4, a retry and the third review. The plan relies on the orchestrator remembering a note. TIMPV1 (PLAN_REVIEW P1), TIMPVG and TIMPVM all list only haiku, sonnet, opus.
   - Correction: remove `fable` and shorten the note.

4. **MUST: the stated time of a full run is out of date.**
   - File: gate notes of S02 to S05 and the plan note ("20 to 40 minutes").
   - Evidence: on 24 December TIMPVG measured 3,371, 3,640, 3,691, 3,743 and 4,234 s, so 56 to 71 minutes. A background command of the Bash tool stops after 30 minutes unless `timeout` is set (default 1,800,000 ms, maximum 7,200,000).
   - Correction: write "55 to 75 minutes; start it with `run_in_background` and `timeout: 7200000`".

5. **MUST: too many full runs.**
   - File: plan.json S02, S03, S04 and S05 each prove a full run, and the closing needs another. That is five runs of about an hour, before any repeat.
   - Evidence: order 159 allows reviewed steps to share one run (its wording is for steps that own different files). TIMPVG dropped the run of S07 and S08 and let S09 cover them. S05 changes no `src` file.
   - Correction:
     - Keep S02 (shared lists of four packages), S04 and S05.
     - Drop the run of S03 and its parts. Add `monday.test.ts`, `monday-connector.test.ts` and `monday-fake.test.ts` to the files S04's proof requires.
     - Merge `main` between S04 and S05, so that S05's run is also the closing run.
     - S05's check "lines removed" must then compare with that merge commit, not with the last TIMPVDS04 commit, or main's own edits fail it.

6. **MUST: a red run outside the track costs a whole new build attempt.**
   - File: gate notes of S02 to S05 ("repeat once … A second failure is reported, not repeated"), while the gate demands `success === true`.
   - Evidence: TIMPV1S02 and TIMPV1S04 each needed four runs, with different outside tests red. TIMPVGS10's one run was red in three outside files.
   - Correction, as in TIMPVGS09:
     - Before the run, prune and then `vacuum analyze` erp_test. Order 391: KINB9 was red 2 of 6 before that and 0 of 6 after.
     - If only outside files are red, run them alone up to three times and end with STATUS: BLOCKED. The orchestrator then repeats only the run, with no new builder and no second run by the builder.

7. **MUST: a 50 ms wall-clock test will go red in the full run.**
   - File: steps/TIMPVDS04.md, "every regular expression on 100,000 characters under 50 ms".
   - Evidence: this kind of test turned two TIMPVG full runs red. S07 had 92.3 ms (run of 3,743 s). S09 had 76 ms (run of 3,371 s), where the same text takes 4 to 11 ms on a quiet machine.
   - Correction: keep the 50 ms, but measure CPU time or take the shortest of five runs. Say so in S04, and in S02 and S03 for any timing test there.

8. **MUST: the kit case `too-many-rows` is near the 5 s limit and uses 1.2 GB.**
   - File: steps/TIMPVDS01.md (measured at planning: 330 million characters, 3 s, 1.2 GB); steps/TIMPVDS03.md ("If … over 1.5 s or 1 GB … ask for at most 100 rows").
   - Evidence: the condition is already met by the planning measurement. `sourceCases` sets no timeout, so vitest's 5,000 ms holds. The full run has two other test workers and the typecheck, lint and check lane beside it.
   - Correction: decide it now. The first request of a board asks for 100 rows, later ones 500, as a rule in S03 with its line in DECISIONS. Remove the measuring task. S01's fake and its hand-written expectations should assume it.

9. **MUST: S05 reads a file that does not exist.**
   - File: steps/TIMPVDS05.md names `autobuild/VENDOR_TERMS.md` twice, and TIMPVD-1 must quote a clause "word for word" from it.
   - Evidence: the file is not in the tree and has no git history. The gate also wants an `https://` in that entry.
   - Correction: commit the file before the run starts, or name the source that exists.

10. **SHOULD: S01 repeats finished work and mixes two jobs.**
    - File: steps/TIMPVDS01.md, "Look once more" and "## Facts that bind the code"; the check for at least 25 facts.
    - Evidence: VENDOR_FACTS.md was read twice on 24 December and still lists most of these points as not confirmed. A third reading by Sonnet spends web turns, and the table copies what VENDOR_FACTS.md holds. TIMPVM and TIMPVG kept facts and fake in separate steps, and TIMPV1S01 needed two attempts.
    - Correction: finish the facts at planning. Settle "Plan changes needed" now. Let the briefs point to VENDOR_FACTS.md. Drop the 25-row check. S01 then builds only "What exists" and the fake, and stays on Sonnet, medium.

11. **SHOULD: the threshold for "a full run" is too low.**
    - File: the proof in S02 to S05, `numTotalTests>=63000`.
    - Evidence: that is TIMPV1's count of 23 December. TIMPVG's runs of 24 December had about 89,690 tests, and order 401 reports 91,713. A run missing a quarter of the suite would pass.
    - Correction: at least 85,000, in the four checks and the four gate notes.

12. **SHOULD: S03 reads far more than it needs.**
    - File: steps/TIMPVDS03.md, "Read".
    - Evidence: it lists two reports with their reviews, all of VENDOR_FACTS.md (19 kB), `pipedrive.ts` (42 kB), HARDENING_LIST rows 3 to 28, and "kit.ts from `SourceFake`", which is nearly the whole 90 kB file. Every turn pays for it again (COORDINATION section 14).
    - Correction: give kit.ts line ranges as S01 does (78 to 185, 355 to 520, then only the failing case). Name the sections of VENDOR_FACTS.md. Drop the review reports. Give each part of the split only its own rows of the list.

13. **SHOULD: HARDENING_LIST.md contradicts the plan, and S04 reads it whole.**
    - File: autobuild/HARDENING_LIST.md, "One guard for rows 3, 4 and 13" and rows 3, 4, 9, 10, 19 and 28.
    - Evidence: they assume `next_items_page`, reading the child board by `items_page`, and a filter by day. The plan uses `items_page` under `boards`, subitems inside their parents, and `full`. S04's brief warns only about rows 9, 10 and 15.
    - Correction: rewrite those rows to the planned requests, and close row 10 as "not applicable: `full`".

14. **SHOULD: the gates of S03 and S04 run the same tests twice.**
    - File: plan.json, the named `vitest run` and then `pnpm test packages/server/test/intake/sources packages/server/test/connectors`.
    - Evidence: the first set is contained in the second. The sources folder alone took 144 s in TIMPVG and 294 s in TIMPVM, and each gate runs after the build and again after the review. I expect no gate over 1,000 s once the full run is outside it.
    - Correction: one run of the two folders with the JSON reporter, and check the describes and case ids in that file.

15. **SHOULD: the texts of the notices are left out, which cost both sister tracks an extra step.**
    - File: steps/TIMPVDS03.md protects the catalogs; steps/TIMPVDS05.md lists "the words for each notice" as owed.
    - Evidence: TIMPVM needed TIMPVMS11 ("Texts for every notice") after its run was archived, and TIMPVG added TIMPVGS10b ("texts from the catalog").
    - Correction: the last part of S03 adds `connectors.importNotices.<code>` to en.json and ar-XB.json, with a test that every notice code in the source has a text. Remove the catalogs from its `protect`. S04's full run covers it.


## Second round: one critic, 25 December 2026, all 11 findings applied

Second review of plan TIMPVD: 11 findings, 4 MUST and 7 SHOULD. From reading only; nothing was run or changed.

**1. MUST: the documents as briefed are not valid GraphQL, and nothing in the track can notice.**
- Files: `autobuild/steps/TIMPVDS02.md` (operations table), `TIMPVDS01b.md` (`DOCUMENTS`).
- Evidence:
  - The group form of `import_page` asks `groups { id }` and `groups(ids: [$group]) { items_page }` under one board. `import_children` asks `columns(types: [subtasks])` beside the guard's `columns { id type archived }`. GraphQL refuses one response name with different arguments unless one has an alias. The table gives aliases only to `before` and `child`.
  - Fragments collide too. VENDOR_FACTS gives `LocationValue.country` as a text and `CountryValue.country` as an object (`code`). The same name with two shapes is refused even on different types.
  - The fake compares the query character for character with its own text. No `graphql` package is installed, and nobody may call the vendor. A query the vendor refuses would pass every gate.
- Change:
  - S02, after the table, add: "A field asked twice in one selection with different arguments has an alias: `one: groups(ids: [$group])`, `subtasks: columns(types: [subtasks])`, `links: column_values(types: [subtasks])`. A name with different types in two fragments has one too: `country_value: country { code }`."
  - S01b "Done when", `documents`, add: "each document is parsed by a small reader in the test: brackets close; every variable is declared and used; no response name stands twice in one selection, fragments included, with other arguments or with and without members; a planted `groups { id } groups(ids: [$group]) { id }` is refused."

**2. MUST: reading by groups can still lose a row without a word, and a removed group stops the read.**
- Files: `TIMPVDS03b.md` "rows that move" and "Long boards"; `TIMPVDS02.md` "Answers".
- Evidence:
  - The notice compares only rows handed on with the smaller `items_count`. Row A moves from an unread group into one already read and is lost. Row B is created in, or moved into, a later group and is read, or read twice. The sums match, so the read is a plain `done`. HARDENING row 14 says "never plain `done`". On a board of over 50,000 rows read for an hour this is ordinary.
  - 03b takes the next group from the previous page's list. If that group is deleted or archived before it is asked for, `groups(ids:)` is an empty list. S02 names no code for that. By its "missing `items_page`" rule it is `bad_answer`, although 03b says no group is skipped "when one goes".
- Change:
  - 03b, "rows that move", add: "The cursor keeps the time the read began, also when a group begins anew. A row with a later `created_at` is not counted. In a read by groups a row with a later `updated_at` is not counted either, since it may have been handed on from another group before. The notice then says how many rows at most may be missing. Whether `updated_at` moves with a change of group is a known limit and a point of the live check."
  - S02 "Answers", add: "`groups(ids:)` that is an empty list: `{ board, group_gone: true }`, no rows and no error."
  - 03b "Long boards", add: "`group_gone`: an empty page, and the next group."
  - 03b "Done when", `long boards`, add: "one row moved to a group already read while another is added to a later one gives the notice; a group removed just before it is asked for does not stop the read."

**3. MUST: the same refused request still goes out several times.** The first round's repair was made for parents only.
- File: `TIMPVDS03b.md` "size"; also `TIMPVDS03c.md` and `TIMPVDS04.md`.
- Evidence:
  - The first request asks `min(100, size)`. After `too_large` the runner halves 500 to 250 to 125 (`run.ts`, `half`), so the identical request for 100 rows goes out three times. 03c gives exactly this reason for `ceil(size / 5)`. S04 demands "twice at most, and only at one parent".
  - The kit's `too-many-rows` meets it. 3,001 copies of 100 rows are about 65 million characters, over the 4 MiB limit, so the answer is `too_large` and is built three times (0.5 s and 0.25 GB each by the planning figure).
  - The largest limit kept in the cursor has the same fault: with 120 kept, the sizes 500, 250 and 125 all ask for 120. So has `import_items` "up to 100 a call".
  - That limit is bounded only by eight tenths of the minute's budget, which is 8M points of a 10M account. VENDOR_FACTS caps one query at 5M.
- Change:
  - 03b: "the first request of a board asks for `max(1, ceil(size / 5))` rows (100 at 500), every later one for `max(1, floor(cap * size / 500))`. `cap` is 500, or the largest limit whose cost, by the first page, stays under eight tenths of the smaller of the account's budget a minute and 5,000,000."
  - 03c: "asks for them with `import_items`, `max(1, ceil(size / 5))` ids a call".
  - S04: "The same refused question goes out again only at one row, one id or one parent."

**4. MUST: whether a board is long is judged once, from a count that can be far too low, so the endless restart remains.** This is first-round architecture finding 3.
- File: `TIMPVDS03b.md` "Long boards"; the same in 03c.
- Evidence:
  - The decision is taken "when the first answer shows that more than 100 calls are left", from `items_count`. TIMPVDS01a says of that count: "nothing about subitems, levels or archived items". A multi-level board with 8,000 top rows and 60,000 rows in all looks like 17 calls and takes 121.
  - The runner never raises a halved size, so a board judged at 60 calls can take 500.
  - If the vendor ties a cursor to the 100 rows it was made with (unconfirmed, HARDENING row 19), every board takes five times the calls worked out.
  - In all three cases a dead cursor is plain `cursor_expired`. The caller starts at row 1 with size 500, and the same happens again.
- Change:
  - 03b, replace "So when the first answer shows that more than 100 calls are left:" with: "The cursor counts the calls made. Each page works out the calls left from `items_count` and the rows the last page really gave. A board is long as soon as calls made plus calls left are over 100; calls made alone are enough, since `items_count` may leave out the lower levels. When the first answer shows it:"
  - Add a bullet: "a board found long only later goes on. When its cursor dies it begins anew once, by groups where it can be, and is refused the second time. The limit of 1,500 calls is looked at on each page too."
  - Known limits, add: "on a multi-level board `calls_needed` is a lower bound, and `rows_moved` can miss a loss, until the live check shows what `items_count` counts."
  - "Done when", `long boards`, add: "a multi-level board whose `items_count` names the top rows only, and a board whose size is halved after page 1, each with a wait of 61 minutes: no third start."

**5. SHOULD: a board that must end in `too_many_rows` is not refused beforehand.**
- File: `TIMPVDS03b.md` "refused".
- Evidence: the runner stops an object at 250,000 rows (`SOURCE_LIMITS.objectRows`). The brief refuses only over 1,500 calls, which is 750,000 rows. A board of 300,000 rows costs about 500 calls, half a Standard day, and then stops, although the first answer names its count.
- Change: replace "a board that counts as one group and needs over 1,500 calls" with "a board whose `items_count` is over `SOURCE_LIMITS.objectRows`, by groups or not (for a subitem object this count is of parents and does not apply), or a board that counts as one group and needs over 1,500 calls". Add that case to the refusals in "Done when".

**6. SHOULD: the notice codes and where each is given are fixed nowhere, but two agents need them.**
- Files: `TIMPVDS01b.md`, `TIMPVDS03a.md`.
- Evidence: 01b writes `SourceFake.notices` by hand, before 03a invents the codes. The kit's `notices` case compares code, object, column and sum exactly, and only over the notices of `read`. Only `calls_needed`, `rows_moved`, `board_too_long` and `subitems_not_given` have names. 03a does not say whether "one notice for the column" (two targets, unit, columns not asked for) comes from `fields` or from every page. On every page its sum would depend on the number of pages.
- Change: put a table in 03a "Interfaces" and point to it from 01b "Read": code, question that gives it, `object`/`column`, what `count` counts. Add the rule: "What is known from the columns alone (not asked for, several targets, unit, settings that cannot be read) is given by `fields`, once. `read` gives only what a cell or a row shows, and each cell or row counts once."

**7. SHOULD: S02's rules for answers would make the lists fail.**
- File: `TIMPVDS02.md` "Answers".
- Evidence: "With `me`: `boards: []` is `not_found`. `boards` that … holds … more than one board … `bad_answer`" is written for every operation. `import_objects` gives up to 100 boards, and 03b ends that list "at an empty page". 03b would then never see an end.
- Change: begin that bullet with "In `import_fields`, `import_page` and `import_children` (and for `child` in `import_items`):". Add: "In `import_objects` and `import_users` an empty list is `rows: []`; only a null or missing list, or a null member, is `bad_answer`."

**8. SHOULD: one subitem moved to another board between two pages stops the whole object.**
- File: `TIMPVDS03c.md` "a list the vendor cut".
- Evidence: the page guard says "a subitem of another board … is `bad_answer`". Ids kept for the next page are asked for later with `items(ids:)`, which answers wherever the item stands now. A person who moves or converts one subitem meanwhile ends the read with `bad_answer`, which is never tried again.
- Change: after "deleted meanwhile", add: "An item asked for by id that now stands on another board is no longer a subitem of this one: it is left out and counted in `subitems_not_given`, never `bad_answer`. An id that was not asked for is `bad_answer`." Add the case to `cut lists`.

**9. SHOULD: TIMPVDS03b is too large for Sonnet at medium.**
- File: `autobuild/plan.json`, step TIMPVDS03b.
- Evidence: after the redesign it holds `account`, objects, users, two guarded page lists, a limit worked out from cost, a cursor schema, the column guard, the count of moved rows, group reading with restarts, and two refusals. It has 12 describes and closes 8 rows of the hardening list. The state across pages is where rows get lost, and it has no kit case: the kit runs only in 03c and never reads a long board. Findings 2 to 4 add to it.
- Change: either set `"model": "opus", "effort": "high"` with the `why` "the state of a read over many cursors, where a mistake loses rows and no kit case shows it", or move "Long boards" and `rows that move`, with their two describes, into a step between 03b and 03c.

**10. SHOULD: HARDENING_LIST row 2 contradicts S02.**
- File: `autobuild/HARDENING_LIST.md` row 2, "Expected".
- Evidence: it says "Only an error whose `path` ends in one column's value may leave that cell empty, with a counted notice". S02 says an answer with `errors` is "**never** a page, whatever `data` holds", and calls row 2 closed. S04 reads the list whole and would report or build the opposite.
- Change: replace that sentence with "No exception for an error in one column's value: the page is refused. That one such cell can stop a board is a known limit in the head of the connector." Drop "Source (the notice)" from "Concerns". Add the known limit to S02.

**11. SHOULD: the gate of 05b fails on the form the brief shows.**
- Files: `TIMPVDS05b.md` "Interfaces"; `plan.json`, second check of TIMPVDS05b.
- Evidence: the check wants a line that starts with `12.TIMPVD-` and the text `12.TIMPVD-2 ` with a space after the number. The brief writes `**12.TIMPVD-2**`, and the Pipedrive section it reads as a model starts its items with `- [ ] `. A right section in either form is refused.
- Change: add to the HUMAN_TODO bullet: "each item starts at the beginning of its line as in the ready-made entry, `12.TIMPVD-2 (…) **…**`: the number not bold, no `- [ ]`, a space after it".