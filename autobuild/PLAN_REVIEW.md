# Plan review of track T18R (23 December 2026)

One round, three read-only critics on Opus at high effort, none of which had seen the planning.
The planning agent checked each finding against the code and corrected the plan, the briefs and
`steps/t18r-checks.mjs`. `ab.mjs validate`: valid, 16 steps, 0 errors, 1 warning (the documents step
follows the acceptance step on purpose).

## Decided where critics disagreed or a choice was open

- Steps run one after another: `ab.mjs` holds one current step and there is one test database.
- The proof of a full `pnpm verify` is tied to a hash of the tree it ran on.
- Income and expense accounts open at the start of the fiscal year; the earlier result is a field of its own.
- The account statement sorts by day, entry number, position if T18L copies the number to the line; T18L was asked on 23 December.
- `ledgerSums` and more than 1,000 accounts: T18L was asked on 23 December.
- KR2 keeps its 100 ledgers in `engines.test.ts`. A missed KR1 is recorded as not met, never as met.
- T18RS02 and T18RS04 were split. No Fable (chain C, difference 4).

## Not applied as written

- KR2 in a slow test file: the spec names `engines.test.ts`.
- KR1 run by the gate itself: the builder measures and the gate judges that one reading, so a gate rerun cannot turn a miss into a pass.
- An extra run of the report tests in the acceptance gate: the proof already holds them.

The three reports follow as they were given.

## Critic: completeness

Critic report on the T18R plan (completeness and architecture). I read documents and code only; no file was changed and no suite was run.

## Verdict on the claim about journal order
**True for the account statement, false for the journal.**
- **The line type has no entry number.** Its columns are listed in `docs/design/part-18.md:402-428`. D7 (`:181`) copies only entity, date, kind, state, balance and VAT role.
- **The store cannot reach the number.** It sorts by at most 3 fields of the type itself, and a reference is not sortable (`docs/contracts/records.md` §2.1, §6.3).
- **The journal can have the design's order today.** It lists entries, which carry `entry_date` and `number`, and orders each entry's lines by `position`. T18RS04.md:62 already sorts entries by day and number.
- Any text saying the journal order "cannot be had" should be limited to the account statement.

## Findings

**1. MUST, T18RS04 / T18RS01c: a design order is dropped although it can still be kept.**
- Evidence: T18RS04.md:53-55 falls back to day, creation time, position. T18RS01c.md:63 asks about the number only after T18L is finished, and T18RS04.md:46 then forbids a new column.
- With creation-time order, lines of two drafts edited in turn on one day interleave, and entry numbers appear out of order.
- T18L is not built: `origin/claude/final-build-t18l` has no ledger server code or migrations, and `tracks.json` says "prepared".
- Correction: ask T18L now for a seventh D7 copy, a system column and field `entry_number` on `rt_ledger_line`.
  - It belongs in `1802` (T18LS02), the registry (T18LS04), the type file (T18LS06) and `postEntry` (T18LS09).
  - `postEntry` must then take the number before it writes the line copies; design 4.2 (`:637`) takes it after.
  - `ledger_entry_check` should compare the copy with the header.
  - Keep the creation-time order only as a recorded fallback.

**2. MUST, T18RS02 / T18RS03 / T18RS07: the track's own rights decision has no test.**
- Evidence: T18RS02.md:61-62 drops sums on accounts the caller cannot read. No brief tests a **row rule on accounts**: T18RS02.md:74-77, T18RS03.md:68 and T18RS07.md:59-62 cover row rules on lines and entries only.
- Hidden `report_line` (T18RS02.md:59) is untested too.
- Correction:
  - Add to T18RS02, T18RS03 and K2 case 6: a role that reads only some accounts. Expect `engine: records`, exact figures without the other accounts, `NOT_FOUND` for the statement of an unreadable account, and `null` number and name in the journal.
  - Add a case for hidden `report_line`.
  - Drop rows only when the engine is `records`. With `balances`, an unknown account must throw, because a full reader must never lose figures silently.

**3. MUST, T18RS02 to T18RS04, T18RS07: hidden fields are only partly defined.**
- Evidence: only `debit` and `credit` are named, and only for the account statement (T18RS04.md:59).
- The store refuses a hidden field in a filter or sort with `ValidationError unknown_field` (`permissions.md` §3.5). So a hidden line `entry_date`, `posted`, `legal_entity`, `account`, `position` or `cost_center`, or a hidden entry `number`, `entry_date` or `status`, gives a raw validation error instead of the promised `FORBIDDEN`.
- Correction: write one table in T18RS02 of the fields each report needs. A hidden needed field is `FORBIDDEN` `ledger_fields_hidden`, checked before any query. Fields that are only shown (`description`, entry `total`) become `null`, and T18RS01 must allow that. Test one hidden filter field, one hidden sort field and `cost_center` with the filter.

**4. MUST, T18RS01 against T18RS04: the output form refuses an answer the later step must give.**
- Evidence: T18RS04.md:65 answers a journal line with account `number` and `name` `null`. T18RS01.md:66 and :70 allow `null` only for an entry's number and description, and define an account's `name` as string or language map.
- T18RS04's "Owns" (:38-42) does not include `schemas/ledger-reports.ts`.
- Correction: in T18RS01 make the journal line's `number` and `name` nullable, plus whatever finding 3 makes nullable. Add an accepted case to the step's test and to `schemas` in `t18r-checks.mjs`, which today checks no output of the journal or account statement.

**5. MUST, T18RS04: the range rule is missing for two reports.**
- Evidence: design 4.4 applies `invalid_range` and the ten-year limit to every range. T18RS01.md:61-62 leaves both to the server. T18RS04 never mentions `assertReportRange` and has no test for it.
- Correction: call `assertReportRange` in both reports and test both codes for each.

**6. MUST, T18RS04 / T18RS07 / T18RS09: the running balance across pages can be wrong.**
- Evidence: the cursor carries the running balance (T18RS04.md:67-69). T18RS07 wants the next page to follow a changed role, but the carried balance was computed under the old role. The rule "last `running` equals `closing`" (:58) then fails. A back-dated posting between two pages does the same.
- Within one page, `totals` may come from the shared memory: at least 5 s, up to 60 s old (`totals-memory.ts:29-31`, `context.ts:265-275`). Only writes through that store clear it (`store/index.ts:27-35`), so a posting through system writes does not. Lines are read live.
- Correction:
  - Put the range's `opening` and `closing` in the cursor and recompute them on each page. If they differ, refuse with the bad-cursor error so the client starts again.
  - Check at the last page that running equals closing, and read again once on a mismatch.
  - Change the T18RS07 case to expect the refusal.
  - Say what "a changed cursor" is checked against; an unsigned running balance can be edited.

**7. MUST, T18RS02 / T18RS04 / T18RS09: opening balances of income and expense accounts are undecided.**
- Evidence: there are no closing entries (D8), and `opening` is all sums before `from` (T18RS02.md:66). So in year three, sales opens with two years of sales. T18RS09.md:50 fixes this as correct ("closing equals the next year's opening").
- The design's own SIE export separates `#IB`/`#UB` from `#RES` (4.6), so `pl.*` accounts carry no opening balance there. The design does not say which rule the trial balance follows.
- Correction: decide it and record it. My recommendation:
  - For `pl.*` accounts, open from the first day of the fiscal year holding `from`.
  - Return the earlier result as its own field so the opening totals still add to 0.
  - Use the same rule in the account statement.
  - Change the walk to compare `bs.*` accounts only.
  - Settle it before T18RS01 fixes the forms.

**8. MUST, T18RS01c / T18RS05: the records engine can cut off accounts silently.**
- Evidence: `store.totals` returns at most 1,000 groups and sets `truncated` (`contract.ts:364`, `records.md` §6.7). D10 groups by account. Neither the T18L spec nor any T18R brief handles `truncated`.
- KR2 cannot find it: a generated ledger has at most 60 accounts (`sums-generate.ts`, 1 or 2 per report line).
- Correction: ask T18L now that `ledgerSums` splits by account ids, or refuses, when `truncated` is true. Add the question to T18RS01c and a test with more than 1,000 used accounts to T18RS05.

**9. SHOULD, T18RS09: a wrong premise and a repair that is out of reach.**
- Evidence: T18RS09.md:59-60 asks to repair a balance sheet whose `difference` comes from two queries seeing different states. Every entry balances and has one date, so each query's sums balance by themselves. For a full reader, different states cannot cause a difference.
- The real risk is the account statement (finding 6). A shared read would need T18L's `ledgerSums`, which the step may not change.
- Correction: move the consistency rule to T18RS04 and remove the balance-sheet sentence.

**10. SHOULD, T18RS02: `periods` depends on the wrong record type.**
- Evidence: it starts at the first *entry* the caller can read (T18RS02.md:63). A role that reads lines and accounts but not entries can have a trial balance, yet `periods` would throw `ForbiddenError` (`get.ts`, `readAccess`).
- Correction: take the earliest readable *posted line*, which has `entry_date` and matches the figures shown. Adjust T18RS07.md:62 and add this role as a test.

**11. SHOULD, T18RS02: no answer when the ledger types are missing.**
- Evidence: `ledgerTypes` returns `null` for a tenant without the template upgrade, answered by `NOT_FOUND` `ledger_not_installed` (design `:611`). `reportContext` (T18RS02.md:55-59) does not mention it, though the key can be on before the upgrade.
- Correction: make it the first check of `reportContext`, with a test.

**12. SHOULD, T18RS05: the generated ledgers do not fit the fixture packs.**
- Evidence: `generateLedgers` uses any start month from 1 to 12. `xa` and `xu` allow only 1, 4, 7 and 10 (`packages/country-packs/fixtures/*.json`). On the T14K branch, `money/entities.ts` refuses another month with `not_in_pack` once a pack is applied. The fixture charts also cover only 15 of the 30 report lines.
- Correction: tell the builder to use a changed fixture copy that allows all twelve months (the pattern of `test/packs/support.ts`) and to create the generated accounts in that pack. Otherwise the step is blocked or the generator is narrowed.

**13. SHOULD, T18RS06 / T18RS10: a missed speed target stops the track.**
- Evidence: both briefs prescribe `STATUS: BLOCKED` on a miss (T18RS06.md:46, T18RS10.md:41). T18RS09 depends on T18RS06, so hardening, acceptance and documents would be left out. `PLANNING.md:341-342` says a missed target must not stop the build, and `:356` says a brief must never make "blocked" the expected outcome.
- Correction: the T18RS06 check should prove the measurement ran and was logged. Report a miss as `pass: false`, with a finding and the query plan, and keep the strict verdict in T18RS10's report.

**14. SHOULD, T18RS01a: it would add a third copy of the day parser.**
- Evidence: `reportRangeIssue` must refuse unreal days. `parseDay` is private in `sums.ts`, which is protected, and `packages/money/src/fiscal.ts` has another copy.
- Correction: tell the builder to validate each day through the exported `splitRange(day, day)`, which already throws `RangeError`, and compare the ten-year limit as text.

## Checked, nothing to report
- **Requirements:** Q18.60 to Q18.71 each have a step and a check. Q18.68 is only the deferral row in `UI_DEFERRED.md`. The gaps are the ones above.
- **Buildable now:** T18RS01, 01a and 01b stand on code in the checkout and sit in the right packages. Correct findings 4 and 7 before T18RS01 starts. `fiscalYearsBetween` has no existing equivalent.
- **Large-list guard:** it does not stop these lists, because typed tables are not counted (`packages/records/src/store/counts.ts`).
- **Pack changes:** an entity's country is fixed once a pack is applied (T14K branch, `entities.ts`), so accounts of an earlier pack are not a risk.


## Critic: stepdesign

T18R STEP DESIGN critique: 14 findings (7 MUST, 7 SHOULD).

I changed nothing in the repo. `ab.mjs validate` reports valid, with one warning (the last step is not `accept`). I replayed the pause and merge order in a scratch repo with the real `ab.mjs`.

## MUST

**1. MUST, T18RS01c: the pause comes too late, and the merge then burns an attempt.**
- Evidence: `T18RS01c.md:22-30` says to pause "when T18RS01, 01a and 01b are done". But the gate that finishes T18RS01b already issues T18RS01c (`ab.mjs:675-676` `emit` → `nextAction`; `:597` and `:638` set `current` with `issued: true`, the old `base` and the guard hash).
- Replayed result, with pause, merge and resume done as the brief says:
  - `next` answers "already issued".
  - `replan` dies with "Step … is in progress" (`:537`).
  - The step's first gate fails with "The agent changed files it must not touch: packages". The merge itself changed the protected paths (`checkGuard`, `:469`), so the whole attempt is lost.
- Correction: run `pause "waits for T18L"` after the T18RS01b review agent has finished and **before** its gate. I replayed this: the gate still passes, `next` answers `paused`, and `current` is null. Reading the code, `resume` + `next` after the merge then issues T18RS01c with a fresh base and guard.
- Fallback if T18RS01c is already issued: after the merge run `takeover` (it un-issues the step, `:1268`), then record the watchdog again.

**2. MUST, T18RS01c: the pause is not durable and the orchestrator will not see it.**
- `cmdPause` (`ab.mjs:~1025-1034`) only writes `state.json`; it does not commit or push. T18L has not started (its branch is still at 73dab2b50), so the wait is long. A replaced container loses the pause, and the next check-in's `start` issues T18RS01c.
- The instruction exists only in the brief of a step the orchestrator never opens. `ORCHESTRATOR.md` tells it to do what `next` prints, and `next` does not print `why`.
- Correction:
  - The order in finding 1 also fixes durability: the finalize commit then holds `status: paused`.
  - Put the procedure where the orchestrator reads it: the check-in prompt and the top of `autobuild/SPEC.md`.
  - Say what ends the wait, for example: each check-in fetches and tests the condition of finding 3.

**3. MUST, T18RS01c: "T18L is finished" is not defined, and the report path is wrong.**
- A finished track moves `plan.json`, `state.json`, `SPEC.md`, `steps` and `reports` to `autobuild/archive/<id>/` (`CHAIN.md`, step 6a). Merging T18L's head before that brings its own `plan.json`, `state.json` and `SPEC.md` into conflict with this run's. After it, `autobuild/reports/T18LS*.md` (`T18RS01c.md:44`) no longer exists.
- Correction:
  - Merge only when `git cat-file -e <head>:autobuild/archive/T18L/state.json` succeeds and its status is `finished`. Add the same test to `need`.
  - Read `autobuild/archive/T18L/reports/`.
  - The merge list also omits HOWTO "After merging main": `contract:record`, main's `suites.json` entries, `findings.mjs --report --write`, `api:openapi`, and main's `kpi.json` readings. Point to it.

**4. MUST, all steps: `verified` accepts a stale or partial proof.**
- Evidence: `t18r-checks.mjs:44-60` reads only the report line, `success`, the failure counts and named entries. I fed it a hand-made JSON with one test in total and empty `assertionResults`; it answered `ok`. Nothing ties the proof to the tree.
- What passes as a result:
  - The review-phase gate reuses the builder's file, so reviewer edits in every step are never proven by a full run.
  - A retry can pass on the previous attempt's file.
  - A filtered `vitest --reporter=json` run also passes.
- Correction:
  - Add a `prove <id>` command that copies the JSON together with a hash of the tree, without `docs/` and `autobuild/`.
  - `verified` recomputes the hash and requires a minimum test count (the count of the start commit) and at least one passed assertion in each named file.
  - Tell the reviewer to run `pnpm verify` and `prove` again when it changed code.

**5. MUST, T18RS07 (also 08 and 06): the checks pass with no new tests.**
- T18RS07: both named files already exist from T18LS15. K1 coverage already comes from the inputs of T18RS02 to 04 (`k1.mjs` only wants a case titled `tenant procedure <path>:`). K2 only wants 100 % of whatever cases exist. So the isolation proof can be left out and only the DECISIONS line would be missed.
- T18RS08: `verified T18RS08` names no file, and `pnpm test packages/blocks/test/ledger packages/runtime` passes on T18LS16's tests alone.
- T18RS06: `verified T18RS06` names no file, and `tools/perf/test` already holds 7 test files.
- Correction:
  - Add a `cases <id>` check that reads the proof JSON and requires passed titles. For T18RS07: "K1 case 9 <procedure>" and "K2 case 6 <procedure>" for all six procedures, plus the cursor, role-change and row-rule clauses.
  - Pass the exact new files to `verified` for T18RS06 (`tools/perf/test/ledger.test.ts`) and T18RS08 (both files). Drop "in the folder they use".

**6. MUST, T18RS01, 01a, 01b and T18RS05 to 08: "side by side, a git worktree each" cannot run with `ab.mjs`.**
- State has one `current`. `ab.mjs:109` requires every checkout to be on `plan.branch`, and git refuses one branch in two worktrees. `ORCHESTRATOR.md` says "Never run two build agents at once".
- Each step also ends in a full `pnpm verify` on the same `erp_test` database and CPUs. `CHAIN_E.md`, difference 12, records tests at their 5 s limit failing under such load.
- Correction: remove the `beside` lists and the sentence, and state that steps run one after another in plan order. Otherwise write the real procedure: temporary branches, who gates, who merges `state.json`, one verify at a time.

**7. MUST, T18RS01 ↔ T18RS04: the output form refuses what the later step returns.**
- `T18RS04.md:65`: a journal line on an unreadable account has `number` and `name` `null`. `T18RS01.md:66-72` makes `name` "a string or a language map" and allows null only for an entry's `number` and `description`. T18RS04 does not own `schemas/ledger-reports.ts`. The `schemas` check never parses a periods, trial balance, balance sheet, account statement or journal output, so it will not notice.
- Correction: state in T18RS01 that the journal line's `number` and `name` are nullable. Add one accepted and one refused output of all six reports to `schemas`, including this null and `compareFrom` without `compareTo`.

## SHOULD

**8. SHOULD, T18RS02, 03 and 09: one consistent state is decided too late.**
- T18RS09 is told to repair a balance sheet whose two queries saw different states (`T18RS09.md:60`). But `ledgerSums(ctx, q)` takes no transaction (`part-18.md:659`), and T18L's engine is "Do not change" there. The trial balance has the same two-query gap.
- Correction: T18L is not built yet, so ask it now for a form that runs several queries in one read snapshot. Make that a point of T18RS01c, and have T18RS02's `reportSums` use it, with the concurrency test in T18RS02 and 03.

**9. SHOULD, T18RS01c: `need` covers only part of what later steps take.**
- `t18r-checks.mjs:223-235` greps seven words. Missing: `verifyBalances`, `createSystemEntry` or `postEntry` (T18RS05, 06), the hook member `ledger` in `packages/blocks/src/hooks.ts` (T18RS08), both `part-18.test.ts` files (T18RS07), the seed ledger (T18RS09), `packages/server/test/packs/support.ts` (T18RS03).
- The step has `review: null`, and its report check wants only the text `Plan changes needed:`.
- Correction: add these names. Require eight numbered answers, each holding a `path:line` that exists.

**10. SHOULD, T18RS01c: a red test after the merge has no good way out.**
- The brief forbids repairs and orders `STATUS: BLOCKED`. That spends the step's one rescue; a second BLOCKED is blocked automatically (`gaveUp`) and `cascade` skips every later step. PLANNING section 12 says a brief must not make "blocked" the expected outcome.
- Correction: the orchestrator gets the merged tree green before `resume`, with a repair agent as in CHAIN step 6c. A test outside the track that fails now and then goes to FINDINGS and the full run is repeated.

**11. SHOULD, T18RS09 and T18RS11: wrong path for reviews.**
- Both read `autobuild/reviews/T18RS*.md` (`T18RS09.md:33`, `T18RS11.md:28`). Step reviews are written to `autobuild/reports/<id>.review.md` (RULES, reviewer rule 6; `ab.mjs` `reviewPrompt`). `autobuild/reviews/` holds one independent review of T15V.
- T18RS09's `findings.mjs --report` checks `docs/security/findings.json` against BUILD_REPORT, not open review items.
- Correction: name `autobuild/reports/T18RS*.review.md`. Add a check that T18RS09's report names each of the nine reviewed steps from T18RS01 to T18RS08.

**12. SHOULD, T18RS06 and T18RS10: the KPI checks accept a weak or old reading.**
- `kpi` (`t18r-checks.mjs:237-243`) looks only at `pass` and at any log row. A reading with fewer lines or runs passes. In T18RS10, T18RS06's old reading and T18RS05's old KR2 row pass without a new measurement.
- Correction: check `value.lines >= 2000000`, `runs = 50` and both p95 at most 300. Take the step id as an argument and require a log row tagged with it (`T18RS10` for KR1 and KR2).

**13. SHOULD, T18RS02, T18RS04 (size) and T18RS05 (time).**
- T18RS02 holds the key, contract file, four pinned lists, shared context and rights, periods, trial balance, handlers, K1 inputs and tests: about 16 files. PLANNING section 5 says up to a dozen. Split it into "key, contract, context, periods" and "trial balance".
- T18RS04 is two reports plus a cursor. Split it into account statement with cursor, and journal.
- T18RS05 allows its file 180 s inside `pnpm verify`, which already takes 1,150 to 1,370 s here, and four writers beside tests with 5 s limits. `vitest.config.ts:40-42` keeps minutes-long tests in `*.slow.test.ts`. Put the 100 ledgers in `engines.slow.test.ts`, run with `ERP_SLOW_TESTS=1` in the gates of T18RS05 and T18RS10. Keep a few ledgers in the fast file. Adjust the KR2 command and T18RS10's `verified` arguments.

**14. SHOULD, T18RS10 and T18RS11: the gate note does not match the gate.**
- Both briefs say the gate runs typecheck, lint and check. In `plan.json`, T18RS10 has none of the three and T18RS11 only `check`. Difference 8 asks for all three on build steps, and T18RS10 has `review: null`.
- Correction: add the three commands to T18RS10, and typecheck and lint to T18RS11, or correct the note in both briefs.

## Checked, no finding
- The hand-worked figures of `statements` agree with `packages/ledger/src/sums.ts`.
- `statements`, `years`, `schemas` and `need` all load and fail today for the right reason (missing exports or names).
- On `origin/claude/final-build-t14k`, `requirePack`, its area `accounting`, `packs/support.ts` and the types of `reportLabels` and `statementLayout` match the briefs.
- `grantTenantFeature`, `addDays`, `generateLedgers` and `kpi-log.mjs` exist as named.
- Names from T18L and T15D could not be checked: neither branch has code yet.


## Critic: cost

**T18R plan critique: model, effort, cost, run time.** Read-only; nothing was changed and nothing was run except file reads, `git`, `df` and `psql` listings. 13 findings: 7 MUST, 6 SHOULD. Items marked "estimate" are not measured.

Tier and effort of every step and review match the rules in force, except T18RS01c (finding 7).

## MUST

**1. All 12 reviewed steps: the proof of the full verify is not tied to the code it proves.**
- `t18r-checks.mjs:44-60` (`verified`) only looks for a report line and `.tmp/t18r-verify-<id>.json`. It never compares them with the tree.
- The gate runs the same check again after the review. A reviewer who changes code therefore passes on the builder's old JSON. The same holds for a second build attempt.
- `.tmp/` is git-ignored (`.gitignore:9`). A new container between build and review fails the gate for no code reason.
- *Correction:*
  - Add `prove <id>` to `t18r-checks.mjs`. It copies the vitest JSON and stores a tree hash (temporary index, `git add -A`, `git write-tree`, leaving out `autobuild/` and `docs/`).
  - `verified` recomputes the hash and fails on a difference.
  - A missing proof should say "run the full verify again on this tree", so it is not treated as a code defect.

**2. All 12 reviews: the reviewer is told to run a full verify, and no brief says when it is needed.**
- `ab.mjs` `reviewPrompt` item 4 says "keep "pnpm verify" passing". `RULES.md`, reviewer rule 4, says to run it before finishing. The gate note in every brief speaks only to the builder.
- `RULES.md:158` still says verify takes "about four minutes", so an agent may run it in the foreground and hit the 10-minute limit.
- Cost: 14 builder runs plus up to 12 reviewer runs is 26 × 1,150 to 1,370 s, about 8.3 to 9.9 h. The builder runs alone are 4.5 to 5.3 h.
- *Correction:* add a "Reviewer" paragraph to each gate note:
  - No file outside `docs/` and `autobuild/` changed: do not run it, the builder's proof holds (hash of finding 1).
  - Any such file changed: one full run in the background, last, then `prove`.
  - State that this replaces the "four minutes" line.

**3. T18RS03 / T18RS09: the consistent-state decision comes after the speed and engine proofs, and T18RS09 may not be allowed to make the repair.**
- `T18RS03.md:51-53` fixes "exactly two queries". `T18RS09.md:58-60` then asks for a repair if those two queries saw different states.
- `T18RS09.md:44` forbids changes to T18L's engine, and `ledgerSums(ctx, q)` takes no transaction or snapshot (design 4.2). I found no repeatable-read use in `packages/*/src` apart from a comment in `server-admin`.
- KR1 (T18RS06) and KR2 (T18RS05) would already be proven on the old form.
- *Correction:*
  - T18RS01c gets a ninth point: can two `ledgerSums` calls share one snapshot, and how?
  - T18RS03 decides and builds it, with a test that posts between the two reads. The same applies to the trial balance of T18RS02.
  - T18RS09 only re-tests it.

**4. T18RS09: product code can change, but KR1 is not measured again there.**
- Its gate has KR2 (through the `reports` folder), K1 and K2, but no `perf:ledger`.
- A slowdown shows up only in T18RS10, which "repairs nothing" and ends BLOCKED (`T18RS10.md`, "A later attempt"), after another full verify.
- *Correction:* add `KR1_STEP=T18RS09 pnpm perf:ledger --gate` (3,600 s) and the `kpi` check to T18RS09's gate and "Done when". On a seeded database this is only the measuring runs.

**5. T18RS10: the acceptance reading of KR1 and KR2 can be the old one.**
- The plan's `why` says "every reading is judged by a command of the gate, so no review". But KR1 is run only by the Sonnet builder (`T18RS10.md:27`).
- The gate check `kpi T18R-KR1` accepts any passing entry and any row (`t18r-checks.mjs:237`), so T18RS06's reading satisfies it. `kpi-log.mjs T18R-KR2` is likewise satisfied by T18RS05's row.
- *Correction:*
  - Put `KR1_STEP=T18RS10 pnpm perf:ledger --gate` in T18RS10's gate, before the browser suites, and take it out of the builder's list.
  - Give `kpi` a second argument, the step id, and require a KPI_LOG row with that step tag. Do the same for KR2.

**6. T18RS05 to T18RS08 (also T18RS01, 01a, 01b): the briefs allow side-by-side work that neither the tool nor the machine supports.**
- `ab.mjs` holds one `current` step, and `PLANNING.md:113` says steps run one after another.
- Separate worktrees still share one PostgreSQL, one `erp_test` (`.env.test`) and one `erp_perf`. Verify alone already uses all 4 CPUs (tests beside the typecheck/lint/check lane).
- Two verifies at once would push tests over their 5 s limits. T18RS06's rule "measure only while no other step runs a test suite" cannot be checked by its builder, and its gate measures as well.
- *Correction:* replace the "Side by side" line in all briefs with "Steps run one after another on this machine; no other suite, seed or server runs meanwhile". T18RS06's tool should refuse with a "no reading" row while a vitest or playwright process is alive.

**7. T18RS01c: nothing catches a wrong answer, and the tier is dearer than the table.**
- `review: null`. Its checks prove only that names exist somewhere (`need` is a `git grep`) and that the line `Plan changes needed:` is present. The eight answers then rewrite up to ten briefs.
- `PLANNING.md` section 7 refuses a step nothing would catch. `COORDINATION.md` section 10.2 wants each step reviewed by another agent.
- Collecting facts from code is Sonnet work in `COORDINATION.md` section 13; the plan has Opus high.
- *Correction:* build on Sonnet medium, review on Opus high. The reviewer opens every cited file and line and checks the resulting brief changes. Keep the full verify here, because the merged tree is new.

## SHOULD

**8. T18RS11: superfluous full verify.**
- The step may change only documents (`packages`, `tools`, `apps` are protected), yet its brief and `verified` check demand a full run right after T18RS10's.
- `CHAIN_C.md` difference 8 places the full run in build steps, acceptance and closing. The closing run on merged `main` still follows.
- *Correction:* drop `verified T18RS11` and its gate note, and keep `--only check` and the findings check. Saves 1,150 to 1,370 s, and the same again if the reviewer runs it.

**9. T18RS10: the reports, ledger and money tests run three times on one unchanged tree.**
- They run in the full verify, again by the builder ("Done when"), and again in the gate (1,200 s limit). The `verified` check already requires passing entries for `engines.test.ts` and `integration.test.ts`.
- *Correction:* remove the builder's separate run. Keep the gate's run as the KR2 reading, and let it write the T18RS10 row of finding 5.

**10. T18RS06: the seed's restart and fallback do not work as written.**
- *Marker:* `tools/perf/seed.ts:294` runs `delete from perf_seed.marker` without a filter. A K3 reseed erases the ledger marker, the tool loses its tenant id, and 2,000,000 rows stay behind while it seeds again. Lines 296-297 also delete every tenant whose subdomain starts with `perf-`.
- *Cleanup:* T15D's `document_line_guard` refuses to delete a line whose parent is posted, or missing (`docs/design/part-15.md:418-423`). "Removes only its own tenant's rows" fails after the first posted batch.
- *Fallback:* `alter table ... disable trigger` takes a lock that conflicts with itself and with inserts, so four connections block each other. `session_replication_role` needs a superuser, and `erp_migrator` is `nosuperuser` (`tools/db/setup.mjs:11`).
- *Disk:* "4 GB free" is tight. I estimate 2 to 4 GB for the lines with their indexes, plus dead rows and WAL. This machine has 59 GB free.
- *Correction:*
  - Use an own marker table, and a fixed subdomain that does not start with `perf-`.
  - Clean up by `truncate` of the ledger tables in `erp_perf` (only this tool fills them), then the balances.
  - Run the fallback as one committed step by the table owner before the four connections start, and switch the triggers back on in a `finally` and at every start.
  - Ask for 10 GB free.

**11. T18RS06: the measured case is loosely defined and not the hardest one.**
- `T18RS06.md:63-65` says "middle fiscal year with a date inside a month". The 2nd reads one or two edge days and the 30th reads thirty (about 1,800 lines a day), so the builder picks the difficulty. A full fiscal year's trial balance has no edge days at all.
- The middle year also sums fewer earlier months than the last one.
- All 50 runs repeat one warm query after two unrecorded runs, and the row does not say so.
- *Correction:*
  - Fix the cases: trial balance of the last full fiscal year, and of the range ending on the day before the end of a 31-day month; balance sheet at that same day in the last year.
  - 50 runs each. The gate takes the highest p95, by the nearest-rank rule of `k3-run.ts:71`.
  - Print the first run after a PostgreSQL restart as an extra figure, and write "warm" in the KPI row.

**12. T18RS06, 09, 10: a missed KR1 can pass on the second try.**
- `ab.mjs:745-749` runs a failed check once more and only lists it as flaky. For a p95 gate that means "miss, then hit" counts as met. `COORDINATION.md` section 10.3 forbids retry until green.
- *Correction:* the gate command uses its own tag (for example `KR1_STEP=T18RS06-gate`), and the `kpi` check fails when any row with that tag says "target missed" or "no reading". The cause is then examined before a new measurement.

**13. T18RS05 and T18RS10: two time budgets are nearly spent before the track starts.**
- *`engines.test.ts`:* "under 180 s" (`T18RS05.md:53`) goes into every later `pnpm verify` of every track. Verify is already at 1,150 to 1,370 s against a 1,000 s limit (`docs/HOWTO.md:992`).
  - *Correction:* keep all 100 ledgers and all comparisons, but make the set-based write (drafts, then one posting `update` per ledger, same triggers) the first choice, not the fallback. Report the file's time alone and inside verify with `node tools/test/count.mjs --slowest 20 .tmp/verify`.
- *`test:e2e`:* it last took 2,116 s of its 2,400 s limit (`docs/acceptance/suites.json`, `tools/accept/suites.json`), and T18L adds `e2e/ledger.spec.ts`. T18RS10 could then end BLOCKED on time only.
  - *Correction:* T18RS01c reads T18L's recorded seconds for `test:e2e`, `test:a11y` and `check:selftest` (49 of 60 s). Anything above 90 % of its limit goes to the keeper then, not after eight more steps.

