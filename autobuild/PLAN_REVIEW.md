# Plan review, track TADA

Written by the planning agent on 22 December 2026. Three critics read the first plan (39 steps, commit `0f95d43e5`): A architecture, B step
design, C model and cost. The plan has 36 steps now: 8 free, 28 after TADK, TADS and TADW
(until the list of part 39 came, 21 of them waited for it too).
`node autobuild/ab.mjs validate`: no errors, no warnings. No finding was factually wrong; two are applied in part (A7, C11), with the reason.

## A. Architecture

- A1 applied. TADAS03a: `cause_mark`, an entry of `pending` has an id; TADAS10c: an equal cause gets a new mark, `doneCause` removes only the mark its run took; only `refresh` is capped; test "the same cause while its own run is open". The repair is a **daily look** (`nextDue` never later than 24 hours) instead of a search for tenants without a due row, which would walk all tenants (Q41.1429).
- A2 applied. TADAS10a: `wakeRun`, a wait without an end; TADAS10c: `nextDue(state, openRun, now)` as a table; "now" only for a cause that ends the wait.
- A3 applied. TADAS10a: `also(tx, run)` in `openRun`, `storeStage`, `waitRun`, `endRun`, and `set` for brief, both hashes and the plan id; "Done when" lines in TADAS08 and TADAS10d. The lock order is run, then TADS's rows, then `ads_planner_state` **last** (contract file, section 5): `addCause` runs inside TADS's transactions, so the order the critic named would deadlock with the split.
- A4 applied. One request per call of `askPlan` and per slice (TADAS08, TADAS10d); `not_valid` also gives what the model said.
- A5 applied. `setSplit` reads the modes under the lock and answers `not_allowed` (TADAS07b); `launchPlan` gets `onlyInModes` (TADAS11b), a list, because staff launch in `approve`; tests with a change of mode in between.
- A6 applied. Staff's plan is seen in `gather` (TADAS10d), inside `setSplit` (TADAS07b) and at the save (TADAS11b).
- A7 applied; the rule about exclusions was replaced in the second round (A2.1, B2.1).
- A8 applied. Causes `brief` and `facts` (`knowledge.item.changed`, 60 minutes after the first change) in TADAS10c; KAD8a counts from the correction (TADAS12a).
- A9 applied. `progress_at`; `takeRun` gives `idleSeconds`; TADAS10d ends such a run `dropped` with its cause kept; tests at 23, 25 and 50 hours.
- A10 applied. `launchProposed` computes the split again, answers `amounts_changed`, puts the old limits back on a refusal (TADAS11b). The limits stand before the preview because a new account has the limit 0 until then.
- A11 applied. `last` is `{ made, launched, later }`; cause `mode`; `swap` per mode and with a newer version (TADAS12a, TADAS12b).
- A12 applied. A text for TADS (below); a question of TADAS01; the other order `save`, `guard`, `launch` is settled in TADAS11a in case TADS cannot.
- A13 applied. `takeOver` in the entry of the cause; `planner.run` opens the run and writes its cause in one transaction; with a run open the wish is an entry of its own and the answer says `queued` (TADAS13).
- A14 applied. TADAS04d: 40 services of 600 characters, 20 areas of 1,000, 60 pages, under 128 KiB, stored at `gather` and read only from there; a case with 500 facts.
- A15 applied. The radius in TADAS09c, the facets in TADAS08, the note on `sales` in TADAS13, finished texts in `last.later` in TADAS12a.

The columns of 4140 carry A1, A3, A9, A11 and A13, and from the second round `woken_by` and `looked_at`; A8 and A14 need none.

## B. Step design

- B1 applied. `free` does not read the planted strings of exactly `imports.test.ts` as imports; its own import lines still count. Tried with planted files.
- B2 applied. Rules file: a price is judged with the sentences beside it; a list `orders`; reviews with `said`, two capitalised words in a row or quotation marks are left out. TADAS02a and TADAS02d say "write only what the rules give".
- B3 applied. Entries with `%`, `#`, `$`, `/` stand in `signs` and are looked for in the raw text.
- B4 applied. `expected` has `what`, `goal`, `place`; `whatOf` stands in TADAS04c's "Done when", all values in TADAS04d's.
- B5 applied. TADAS00's brief and the plan's notes: one more `save TADAS00` before the pause when the review changed code.
- B6 applied. `report` takes no other label and no heading as an answer. Tried.
- B7 applied. `until: string | null`, with its meaning and a case (TADAS10a).
- B8 applied together with C7. TADAS04b (opus): sentences, proven phrases, offer, quotations; TADAS04c (sonnet): language, services, customers, brands, trades.
- B9 applied. `pace.ts` with `splitLimits` is in TADAS07b, behind the list; TADAS08 and TADAS09b say that counts and amounts are plain inputs and no budget row is read. Who decides the count is `campaignsFor` in TADAS07c.
- B10 applied. No parser and no new package; staff see the ratio found for each picture in the answer of the save (TADAS04a, TADAS05, TADAS13).
- B11 applied. The factory of `ads_briefs` makes an ended run (TADAS03a).
- B12 applied. Contract file, section 4; TADAS03a's review works in `psql` on `erp_test` in a rolled-back transaction.

## C. Model, effort, cost

- C1 applied. The state row's store is in TADAS10a (opus, free); TADAS05 keeps the shape, the media check and the needs.
- C2 applied. TADAS11b's review names the lines of TADAS10c, TADAS10d and TADAS11a; TADAS17's names TADAS12a and TADAS12b. No new Fable review.
- C3 applied. "Done when" names only `proof`; the contract file gives the pattern for long measurements.
- C4 applied. TADAS14b prints Q41.1431 only and has no budget file; TADAS14c may read the checks after the last answer.
- C5 applied. TADAS14b: no review, no full run; what proves it: `recording.ts check --from 6 --to 15`, `only` (nothing but the recordings changed), lint, check. TADAS14c's reviewer samples four of its answers.
- C6 applied. TADAS07b "Pace and limits"; TADAS07a is gone; TADAS02b takes the rules from Q41.1411 and TADP's Q41.1303.
- C7 applied. TADAS04a takes the picture reader (old TADAS09a), TADAS09b the texts (old TADAS10b); the third pair is arranged by difficulty, see B8.
- C8 applied. TADAS18a has no full run, but `only docs/ …`; TADAS18b has no review, but `readings`, which compares the report with autobuild/kpi.json.
- C9 applied. `proof` without the step in TADAS18b.
- C10 applied. New command `covered`: the builder's full run counts on exactly the same code, else the tests run.
- C11 applied to the brief: TADAS17's review has its list of files. **Not changed:** the row of the spec's outline, because the spec is the chain session's (below, text 5).
- C12 applied. New command `names`; joining shared lists belongs to whoever merges `main` (plan notes).
- C13 applied. `TADA-names-free.md` for the free steps only; the Fable line stands in the 6 briefs that need it; briefs point to `gate <id>`; `TADA-budget.md` is out of the briefs that decide nothing by it.
- C14 applied. TADAS04d names `readAiSettings`; TADAS13 its test files; the rest are questions of TADAS01 answered by path.

# Second and last round

Two critics read the corrected plan (commit `9b22b150e`): A2 architecture (nine findings), B2 step design (ten). All are applied; the steps, their order and their models did not change.
The text rules were run: a throwaway script held "Matching", "Sentences", "Proven phrases", "Offer", "Customers" and "Quotes" with the printed lists (it read three of the lists and the customers table out of
the rules file), against 143 examples in English and Spanish, among them every row of the two tables and the examples of TADAS02a and TADAS02d. All give the stated answer. The rules on language, brands and
trades were not run: their lists are written in TADAS04c.

- A2.1 with B2.1 and B2.7, one rule: an entry of `exclusions` anywhere in the sentence, in the fact's title or in a heading line above refuses the name; the only exception is "but not", "and not", "pero no", "y no" after a city
  and directly before a capitalised word. **Departs from A2 in one point:** "except", "excluding" and "outside" do not save the name before them, because they take something out of that place, and the plan cannot leave it
  out ("all of Florida except Orlando" gives neither). "Atendemos Tampa, no Miami" is refused for both: it cannot be told from "Miami, no longer served". `quoteHolds` gets the whole fact and the place's three members.
- A2.2 with B2.2 applied. "No." before a number is no negation when it is written as an abbreviation or stands after a word such as "license"; "No 24/7 service" stays one.
- A2.3 applied. `replaceSummary` in TADAS10a, used by TADAS11b; the second click launches; two clicks at once.
- A2.4 applied. The wish stands in the run's `work` from its opening; `gather` stores `mayReplace`; the split and the save accept exactly that version (TADAS07b, TADAS10d, TADAS11b); `takeOver` stays true in an equal cause (TADAS10c).
- A2.5 applied, in a way that works without TADS: `repairPlanDue`, one line of ours in TADS's sweep, and the look that adds `start` itself; text 6 asks TADS to do it. `looked_at` in 4140. Only entries read together with the state are removed at a stop.
- A2.6 applied. `nextDue` as a table with "ready"; `woken_by` in 4140: an entry ends a wait once, the run's own never. After an error the next look waits 10 minutes per attempt.
- A2.7 applied. `settleCause` removes first and adds then; `tries` in the entry is the count of 14 and of 3.
- A2.8 applied. From `approve` to `automatic` through `limits`, with budgets computed anew (TADAS12a); a limit is put back only while it has the amount the launch set (TADAS11b).
- A2.9 with B2.5, one rule: all neighbouring sentences on both sides that hold a condition are taken together, up to 150 characters; a condition that stands apart in the fact, or in its title, leaves the sentence out. It holds for every proven sentence, not only for
  prices ("24/7 emergency service. Except on holidays."). Customers: in the order of first appearance, from a list printed whole.
- B2.3 applied. Every `takeRun` sets `progress_at`; `wakeRun` only sets `wait_until`; the table of states with one test per row and column stands in TADAS10a. Walked by hand: open, taken, stored, freed, waiting with and without an end, woken, taken and dead, ended.
- B2.4 applied. The lone "1" is a test of TADAS04b; street addresses are in point 5.
- B2.6 applied. Commit and push both files, then pause (TADAS00, plan notes).
- B2.8 applied. The entity stands in `TADA-names-free.md` and in TADAS00's reading.
- B2.9 applied. `report` steps over headings and looks for text before the next label. Tried.
- B2.10 applied. One line, not at the start of a line (TADAS04a).

# Part 39's list on the budget

It came with the second round and stands in `autobuild/steps/TADA-budget.md`. No step became free and none was added; the marks name TADK, TADS and TADW only, because TADS brings the port and `shareMonths`. The gate
`needs … budget` asks for both in `origin/main`.

- Point 1 (free amount): TADAS07b owns `moneyForAds`, the one place that reads a budget, and the split; TADAS06 takes the free amount as an input; TADAS10d reads it in `choose`; TADAS12a compares it; TADAS11b's `launchProposed` through the split;
  TADAS02b has the cases worked by hand (a claim of 0, a claim, a ceiling below the budget, a claim above what is left, a share that changes during a run); TADAS07c measures it in KAD8a, with a planted fault.
- `view` wants the caller's lock on `ads_funding`, so `choose` reads it in a write transaction: `storeStage` of TADAS10a takes a function `decide` for that (a free step, corrected before it is built).
- Point 2 (cause `budget`): TADAS10c writes the line in TADS's `budgetShareChanged` after the merge, as the spec does for the other two lines. The call is `addCause(tx, { cause: 'budget', now })`, not `addCause(tx, 'budget')`. TADS does not import the planner. No cycle
  afterwards: `causes.ts` imports only `state.ts` and packages, what needs TADS stands in `wake.ts`, and `imports.test.ts` holds it.
- Point 3 (exports): TADAS04d, `planner/index.ts`, with `gatherBrief(db)` for others and `gather(…)` for the run. The count of usable platforms was never built.
- Decided by default: with a free amount of 0 a run ends `done`, `no_money`, stops nothing and asks no AI; a missing rate waits 6 hours and is never read as the whole budget.

## Decided by default (also for docs/DECISIONS.md, by the step named)

- TADAS03a: `enabled` instead of `on`; a null order means the order in the code; the causes are no closed list in the database.
- TADAS04a: a fact of an import counts as written by a person; a turned photo is shown, not corrected.
- TADAS04d: a site in another language is not advertised in English, also in the US; the limits of A14.
- TADAS08: the two helpers of the ad text get parameters, because they cannot move unchanged; one request per call.
- TADAS09b: no `run_role_id` means no lead form.
- TADAS10c: causes `brief`, `facts`, `mode`; a daily look; the waking job does not hang on `advertising.planner`.
- TADAS10d: a run nobody could work on for 24 hours ends `dropped`, keeps its cause and gives no alarm.
- TADAS01: `4142` is left out when TADS brought the values, as its plan says.

## Notes for the orchestrator

- The plan's `notes` hold what binds: no build on Fable; the pause after TADAS00; no step that reads the budget before TADS is in `main` with the port of part 39; who joins shared lists.
- The gate `needs` runs only after a build. So look yourself before issuing TADAS01 and TADAS02b: `node autobuild/steps/tada-checks.mjs needs tadk tads tadw`, and with `budget`.
- A replan after TADAS01 also fills in the paths TADAS01 answered (TADAS09b, TADAS13) and, when needed, a step for `4142`.
- `verify_timeout_s` has no effect, because every step has `skip_verify`.

## Open point, not settled here

- A claim whose fact is archived ("from $49") stays in a running ad: Q41.1425 leaves a campaign out only when its **service** is gone. Text 4 below asks for a word.

## Texts for the chain session

1. **To TADS, before TADSS18a is built (preview of a plan that is not saved).** TADA checks the guard's answer before it saves a version (Q41.1420, stage `guard` before `save`), so it needs `previewPlan(db, { plan, now })` for an `AdPlan` that is not stored, beside the saved version: `planChanges` against the live state and the guard's verdict per change, writing nothing, with the refused changes named by campaign key. If only saved versions are possible, please say so: TADA then saves first and previews the saved version.
2. **To TADS, TADSS18b (launch).** TADA will add two optional members to the third argument of `launchPlan`: `keepBudgets: true` leaves every `set_budget` out of the difference; `onlyInModes: readonly Mode[]` is checked inside the launch's own transaction, under the lock on `ads_settings`, for the tenant and every account of the plan, and answers `mode_changed` with nothing written. Please keep the difference in one place where changes can be filtered, and the modes readable there. Nothing has to be built for it.
3. **To TADS, TADSS26a (mode).** A change of mode, of the tenant or of one account, should leave an event in the same commit with a topic of its own that TADA can listen to (ids and the new mode only, for example `advertising.settings.changed`), and the closing or activation of an account likewise (`advertising.account.changed`, already planned in TADSS11a). A tenant that goes from `approve` to `automatic` otherwise keeps a finished plan that never launches.
4. **To the owner of TADA's spec (chain session).** Three causes were added to Q41.1424, because a corrected or archived fact would otherwise run on until the monthly run: `brief`, `facts`, `mode`; and the due time is never later than 24 hours, a look without any AI request, so that a lost wake-up repairs itself. One question: shall a running ad be replaced when the fact behind a **claim** in its text (a price, a year) is archived? The spec does so only for a service.
5. **To the owner of TADA's spec (chain session).** The outline's row TADAS17 gives Fable "the whole diff". By the owner's rule of 22 December 2026 Fable reads isolation, permissions and money only; the brief names those files. Please correct the row, so that nobody widens the review again.
6. **To TADS, TADSS24a (sweep), new in the second round.** Please let `advertising.sweep` also cover the kind `plan`, which TADA's planner uses: for a tenant whose advertising is `starting` or `on` and whose feature `advertising.planner` is on (once that key exists), a missing `ads_due` row of the kind `plan`, or one whose `due_at` is more than 2 hours in the past, is put with `due_at` now. Without it a tenant whose first wake-up was lost is never planned. If you would rather not, say so: TADA then adds one line of its own to `watch/sweep.ts`, after your merge.
7. **To TADS, TADSS12a (`budgetShareChanged`).** Please do not import the planner and do not call `addCause`: the module does not exist when you are built. After your merge TADA adds one line there, `await addCause(tx, { cause: 'budget', now })` from `planner/causes.ts`, as it does for the budget in force and an account's status. For that, let the split after a changed share be one `commitChange` whose `apply` we can add a last statement to, after your last lock, with the time from `adsNow()` in a variable; if the watchdog runs in the same transaction, the line stands after it. TADA also needs `share-port.ts`, `shareMonths(tx, now)` and the ceiling's function importable inside `packages/server/src/advertising/`, and `ads_funding` lockable for a tenant that has no row in it.
