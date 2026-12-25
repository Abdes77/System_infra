# TAB4: review of the plan

Round 1, 24 and 25 December 2026: three critics, 33 findings and one decision about screens. M = MUST. Each was checked against the code of `main` (b069e2035), TAB2 (3ac63eb89) and TAB3 (eb3fc7780). Nothing of the plan is built or committed.

## Decided

| Finding | What was done |
| --- | --- |
| Screens | New step TAB4S07c: `/experiments/proposals` with the AI's switch and amount, `/experiments/results`. One browser test under `e2e/a11y/`, so both browser suites run it, at most 60 s (order 112), counted by `tab4-checks.mjs browser`. The shell stays TUI01's (order 88); a menu entry is written on the board when its list is not here yet. No row in UI_DEFERRED.md. |

## Running the plan

| n | What was done |
| --- | --- |
| 1 M | The track session merges and commits while the run is paused and nothing is issued (TAB4-session.md, list 3). TAB4M2 and TAB4M3 are ordinary steps on the merged tree. |
| 2 M | Ours are only plan.json, state.json, SPEC.md, PLAN_REVIEW.md, kpi.json; all else comes in; both rename options; `frozen.mjs --reviewed` in both gates. |
| 3 M | TAB4-session.md: when to pause (list 1), merge (3), only waiting steps left (7). |
| 4 M | `models`: haiku, sonnet, opus. The review is planned opus/high; `tab4-checks.mjs fable on, skip, off` with the procedure in list 5. `on` and `skip` were tried on a copy: only TAB4S07b's review changes, the plan stays valid. `off` was only seen to refuse in a wrong state. |
| 5 M | Review F is the review of TAB4S07b, with the longer list, both new questions and `Merged by hand:`. `review-f` and `same-as-reviewed` are in TAB4S09a's gate; the session has the difference read right after TAB4S08b (list 6). |
| 6 M | TAB4S09a: `skip_verify`, `verified`, and `readings` for KTB11, its kills, the faults, K1, K2 and the evaluation: measured by the builder on the same code tree, read by the gate. |
| 7 M | "For every reviewer" in TAB4-common.md. |

## The design

| n | What was done |
| --- | --- |
| 8 M | `on` is asked in steps 1 and 6 of `enterProposal`, before a tenant's start, and in the start itself (`ai_off`); the row stays `written`. Attack 9 has the form, for both homes. Staff may start. |
| 9 M | The runner asks `versionsTried` before `finish`; a repeat is `refused`, `tried_before`, `sha256` null. **Differently:** `prepare` answers `{ ref }` only, so a changed content is impossible instead of forbidden. |
| 10 M | `mayEnter` beside `mayAsk`; it leaves the proposal itself out. `unanswered` is a CONFLICT. `too_few` → `started` is gone. |
| 11 M | True: gates.ts looks at `confirm` only while a code is missing. **Differently:** the comparison stands in the store's start (`proposalForStart`, TAB4S04a), not in `decide`, so `experiments.start` cannot go round it. For tests with a proposal only; the same gap for a test staff made themselves is TAB3's (below). Third form in attack 4, a group and a fault in KTB 11. |
| 12 M | The order of a pass: tidy, enter, ask; the same in a tenant before the checks of route, week and money. A `due` row that `mayAsk` now refuses is deleted: nothing was asked. PS16 and PS19 go through `runProposalTick`. |
| 13 M | `Story.not` as in TAB1. PS04, PS12, PS19, PS20 are not told to a tenant; PS21 and PS22 are new and for a tenant only: 20 and 18 stories. |
| 14 | `roomFor` before the `asking` row; `amount_used` is left for the race and counts for no rest. |
| 15 | `begin` and `finish` are joint acts of a home; `reserve` and `settle` take a transaction. One clock: the platform database's. |
| 16 | `no_forecast` for the AI in both starts; the row stays `written` and is tried a day later; a case per home. |
| 17 | 5t, 6t, 9t, 11t in the gates of TAB4S05c and TAB4S08b. |
| 18 | **Differently:** there is no fleet part any more. The loop of the staff worker chooses too, so a `due` row exists only where a worker lives and has a model. RUNBOOK and HUMAN_TODO 43-4 name the worker. |
| 19 | A pass goes from tenant to tenant until one question was asked or 20 s are over; the text for DECISIONS is corrected. |
| 20 | Reworded in TAB4-common.md and TAB4S05b. |

## The steps

| n | What was done |
| --- | --- |
| 21 | TAB4S04 became S04a (settle, decline) and S04b (enter); TAB4S05a became S05a (rules, choice) and S05d (runner). |
| 22 | `proposalHash` (S02b) and `minorDigits` (S06a) stand in packages/server/src/experiments. |
| 23 | `ProposalStoryHome`. |
| 24 | `condition` and `needs` ask for a review that names the repair's commit and does not end in "Changes needed"; a dropped step counts when a later step named for it reviewed it. |
| 25 | Both halves are `build`. |
| 26 | 2,700 s, the process group is ended, exit 124 is recorded; tried with 3 s on a copy. |
| 27 | The lines for OPEN_QUESTIONS go under `For the chain session:`. |
| 28 | `tab4-checks.mjs opus <step>`, list 2 of the session page. |
| 29 | No full run in S01, S03b, S09b; S08a keeps its run. |
| 30 | One `tests` call for stories, attacks and counts; skipped tests are refused in TAB4's own files only. |
| 31 | Done. |
| 32 | The section "The gate" of every brief is written from plan.json. TAB4S09a quotes its requirements. |
| 33 | **First half rejected**, below. The single merge is in list 3, point 4 (`tab4-checks.mjs one-merge`, tried on a copy). |

## Rejected, with the reason

- **33, two steps side by side.** Not safe: `ab.mjs` holds one `current` step, and its gate counts every foreign change in the working tree as the agent's; ORCHESTRATOR.md forbids two build agents at once and any change of an agent's prompt, so work from a second worktree has no way in; the test databases have fixed names, and TAB4S02a migrates them; two full verifies spoil each other on four CPUs.

## Found on the way

- `startPlatformTest`'s comment lets a caller's transaction go on after a refusal. So the proposal is asked before the first write of the start, and written last.
- `TestKind` has no label for people: the name of a test is made from the kind's key.
- For TAB3 (gates.ts): once a list has become complete, a price test that staff made themselves starts on other amounts than were confirmed. TAB4S04a reports it.
- autobuild/SPEC.md still says "No screen is built", has "Screens for later" and one step TAB4S04. The briefs win; the spec was not mine to change.
- The 16 result texts were run again with the sentence about deleted companies (rule R10): 16 of 16 equal to the letter, 71 keys used.

## Checked

`node autobuild/ab.mjs validate`: valid, 23 steps, 0 errors. Warnings: `protect` names files that earlier steps create; the last step is documents, not `accept`; milestone A has no `integrate` step (it needs only `main`). Not run: a full `pnpm verify`, because no product code changed.

## Round 2, 25 December 2026

Second and last round: 13 numbered findings. Corrected on a copy, while TAB4S01 was being built; TAB4S01.md and plan.json are unchanged.

| n | Checked | What was done |
| --- | --- | --- |
| 1 M | right | `test_rev`, `waits_since` with their checks (S02a); 30 days from `at` for `written`, from `waits_since` for `waits` (S02b `expired`, S04a, a case of day 31); `testRev`, `waitsSince` in the list (S07a). |
| 2 M | right | `nextDue`, `dropDue`, `chosenOn`, `testsOf`, `expired`, `lastAsked` in `ProposalHome`; S05a, S05d, S05b, S04a, S04b, S05c may add a member and name it. |
| 3 M | right | `move(id, rev, change, now, tx?)`, with and without `state`; `tenantHome(db, actor = SYSTEM)` refuses a `tx`. Added: `decidedBy`, only with `state`; without it nobody could write who declined. |
| 4 M | right | `costOf` (S02b) and `routeOf` (S05b) are exported by packages/server/src/experiments/index.ts. |
| 5 M | right | `holdAiSettings` in propose/ai-settings-lock.ts, for every file that writes the settings, the use or a platform proposal, or runs a pass: the five a day and the oldest `due` row are shared too. |
| 6 | right | No case in S03a; the folder, its schema and `caseFolder` come in S03b. |
| 7 M | right | `mayAsk(facts, now, claimed?)`. |
| 8 M | right | `unavailable` is out of the 7 days, also in `lastAsked`. |
| 9 M | right | `experiment_off` with the home's tenant; `cursorPrefix` through `runProposalTick` to `chooseToday` and `nextTenant`. |
| 10 M | right | The platform is asked for only with a key and room; the tenants always follow; both cases tested. |
| 11 | right | Order of a tenant's `finish`, what a kill between `settle` and the row leaves, and tenant-store.test.ts as its proof. On the platform a 23505 undoes the whole transaction, so there `finish` runs again and still settles once. |
| 12 | one part wrong | Exports and `READ_ONLY_PROCEDURES` lines named; a decline has its own transaction and target. **Not** `recordTenantMove` for a tenant's decline: it asks for a test id, which a `written` or `too_few` proposal may not have. The decline writes the same kind of row with `{ proposalId }`; the start (S07b) uses the function. `mustHaveFeature` and `movePlatform` are exported by S07b. |
| 13 | right | Attack 14 leaves `modelHooks.languageModel` unset and stubs environment and `fetch`, also in S05c. |

Found while re-reading: noting new amounts on a waiting proposal raises its `rev`, so staff's next yes would have been refused every time. The detail of `decide` now has `proposalRev` (S07b), and the page sends it (S07c).

## Round 3, 25 December 2026

The briefs of the steps on TAB2 against its head 15774e4fd (order 542): 12 numbered findings. Corrected on a copy, while TAB4S02a was being built; TAB4S01, TAB4S02a and their plan entries are unchanged.

| n | Checked | What was done |
| --- | --- | --- |
| 1 M | right | Ours are four files; autobuild/kpi.json is theirs (TAB4-session.md, list 3, point 6). Round 1, row 2 is superseded in this. |
| 2 | right | 66 and 64, at the merge of TAB3 67 and 65; the lockfile only in conflict; the expected conflicts and the lists of both sides under point 7. |
| 3 | right | K1 in TAB4M2: red for our table is repaired there, red for a table of TAB2 is BLOCKED. `notes.before_TAB4M2` names the head. |
| 4 M | right | Case 10: `decided.units` 400 and 400. TAB4S06a says what the test adds to a case. Worked out with a private copy of TAB2's `reportFrom`: all 16 `report` and both `decided` equal. |
| 5 M | right | `decided` drops the totals of the watch's stages too; equal in all members but `settledUntil`, also with 80 missing results of the watch. |
| 6 M | right | The reading functions answer four members; results.ts adds `unit` and `apply`. The export line and the exact list in kinds.test.ts: a rule in TAB4-common.md, and in S02b, S03a, S05b, S06a, S06b, S04a (there also the list in gates.test.ts). S05c adds no export. |
| 7 | right | Planted rows in S06b, one case through the real moves in TAB4M3. |
| 8 | right | The DECISIONS gate was true from the start in 13 steps (S02b, S05a, S05d, S05b, S07a, S06b, S03c, S04a, S04b, S05c, S07b, S07c, S09b). Each asks for words of its own now, which its brief quotes and which stand in no DECISIONS.md of this branch, TAB2 or TAB3 today; S09b asks for all of them. |
| 9 M | need right, way not taken | `answerOf` of packages/server-admin/src/experiments/walk.ts is that wait of 5 seconds, in the same package, and S05b uses it too. No export of `within` is needed. |
| 10 | right | `decided` of `platformResultInput` and `tenantResultInput`. |
| 11 | right, and more than a default | See below. |
| 12 | right | Both sentences are in the gate of S03c. |

**The first test of a kind.** Design 5.4 lets the AI start a test only when a difference of 50 % can be found within `maxDays`; otherwise the proposal is `too_few` and staff may start it. Design, spec, requirements and open questions name no way past a missing history. Revenue of a platform kind that measures is read from signups, so there the AI can start a first test once a company has paid. Every other goal, and every kind of a tenant, is read only from tests of the kind with the same goal that ended in the last 180 days: there the AI can never start the first test by itself, nor the next one after 180 days without an ended test. docs/REQUIREMENTS.md section 17 says staff do not have to launch tests. **Decided by the chain session the same night (order 564): the requirements win, and there is no question to the owner.** New step TAB4S03d after TAB4S03c:

- A kind may give `past(read, subject, goal, window)` in its `Proposer`: sums of what it measured before any test. It is asked only when TAB2's answer has `littleHistory` (order 632; before: `n` 0), its figures are taken whole and only when their `n` is larger, and never for revenue that the platform measures.
- It counts for the forecast only. Absent, stale, zero, too few, malformed, failing or slow figures leave the design's way, `too_few` with `no_forecast`, and staff may start it.
- The longer of two forecasts counts (the goal's baseline and the measured mean), because the baseline of a first goal is often a guess. The mean stands in a copy of the goal inside one function and never in the stored goal: the verdict's band is made of that baseline.
- No line of TAB2's files changes. `startPlatformTest` takes the forecast it is given; `startTenantTest` stores one without days, which does not stop a start, so results.ts tells the proposal's.
- The first start by itself is shown in TAB4S04b (platform) and TAB4S05c (tenant); half of the kinds of KTB 11 have past figures only.
- Chain E agreed (order 569) on three conditions: not for measured revenue; true `n` and `littleHistory`, both refused by our gate when there is none or too little; fixed at the start. All three are met in our own files. The kind gives sums instead of the whole `BaselineFigures`, so that TAB2's own function makes `n` and `littleHistory`.
- Known limit, gone with order 632: an ended test with fewer than 50 units no longer ends the use of past figures. One with 50 or more that showed nothing still does, for 180 days.

## Round 4, 25 December 2026

Two adversarial readings, 22 findings, corrected on the copy while TAB4S02a was being built. TAB3 was read at 7c2bc94f3cf9.

**The steps that start prices and offers (S04a to S08b)**

| n | Checked | What was done |
| --- | --- | --- |
| 1 M | right (gates.ts: `codes.length === 0 \|\| !kind.confirmsMissing`) | `proposalForStart` asks the plan's question again for every start not by staff; case in attack 8. |
| 2 M | right | Proposal and test find each other by `test_id`, else by the test's `key`; `proposalStarted` notes `test_id`; a null of `move` ends `enterProposal`. |
| 3 M | right (`createPlatformTest` answers a known key unchanged) | The draft is checked after step 6, `test_rev` 1 is stored, step 7 hands on the stored one. |
| 4 M | right | `facts` and `amounts` read the thing behind a true ref. No type changes; TAB5, TAB6 and TWS6 must hear it. |
| 5 M | right | Codes and amounts are compared in every case. |
| 6 M | right | With TAB3S09d its comparison is called; TAB4M3 writes down what it finds. |
| 7 M | right | The two faults blind what the child hands in. |
| 8 S | right | Seven groups beside the 200; three more moments for a kill and a day on the clock; two more faults. The time is not known before it is measured; no group shrinks for it. |
| 9 S | right | `gateRun` and `useRefusal` exported; `lookInto` with its fourth argument, our older calls repaired in TAB4M3. |
| 10 S | right | State before `rev`; `testId` in the detail; the repeated first call answers the detail. |

**The steps that ask (S02b to S07a)**

| n | Checked | What was done |
| --- | --- | --- |
| 1 M | right | `Saved.inUse`, required with `content`. |
| 2 M | right (`usageOf` turns a missing usage into zeros; the fallback adds two models) | When `usage` is null and when it is zeros; zeros cost 0 for any model. |
| 3 M | right, and one more reason | The adapter forbids tools in the last step, so with `maxSteps` 2 a second submission was impossible. Added: `maxRetries` 0, because a retry inside the SDK is a request nobody counts. A busy provider therefore ends a question sooner, and its subject rests a day. |
| 4 M | right | `unstorableText`, which is there. |
| 5 M | right | `current` and `facts` before `begin`, 5 seconds each. |
| 6 M | right | Each row and each part is caught by itself. |
| 7 M | right | All four failures end the row; `not_asked` with 0 requests. |
| 8 S | right | `options.clock`. |
| 9 M | right | Day 7. |
| 10 M | one part changed | A null of `move` undoes step 6. **Not** every `origin` `ai` without a proposal is refused: TAB3's start-gate.test.ts and guard/start.ts start such tests, in both homes. Refused is one whose `key` is an id, which only a proposal gives. |
| 11 S | right | `monthIsUsed` is `roomFor('platform')` = `amount_used`. |
| 12 S | right | The tests of S02b use kinds, ids and a time of their own; the file of TAB4S02a takes no lock and is not changed. |
- TAB6's point on TAB4S03d (25 December 2026): the age of past figures counts from the end of the goal's window. The brief had it so; it now says it, with a case for a goal of 30 days.
- TAB4S02a's full verify was ended by our own limit of 2,700 s against a hang (exit 124). Full runs now take 2,200 to 3,350 s here: the limit of tab4-checks.mjs `verify-run` is 5,400 s, and it ends the whole family of processes, also those in a group of their own.
- Independent reading of TAB4S02a (25 December 2026, no MUST): two checks changed by 4332 and 4333 (an answered proposal has its version; the codes are bounded by size, not by 40), and the store of TAB4S02b lets no database error out.

## Round 5: the briefs of the open steps read once more against the code (25 December 2026)

Five independent readings of 15 briefs, TAB2 at 15774e4fd, TAB3 at 91a288c44. All 33 points were accepted and are in the briefs. The heavy ones:

- **Money** (S03a, common page): the prompt had no upper bound, so the reserved dollar was none (now 32,000 characters, else `too_long`); a 200 that broke off would have been booked as free (refused means 400 or above); a fallback run could send a third request (the tool factory refuses it).
- **Never asked, or for ever the same** (S05a): a subject whose `facts` fail left no row and came first again every day; the turn of the kinds had no beginning.
- **A tenant that loses the feature in its turn** (S05b, S05c): `tenant_runtime` is read again before `begin`, before `finish`, before the draft and before the start.
- **Staff** (S04a, S07b, S07c): `whatToConfirm` threw for every kind without `amounts`, so most `too_few` proposals could not be started; a version that is no longer in use was confirmed in a circle; the page sent `confirm` beside `tenantId`, which is refused; the first call on a `too_few` one is told as what it is, not as a preview.
- **Out of step** (S04b): a proposal with a live draft became `too_few`; the facts of step 6 were read on a second connection inside a transaction.
- **What one company paid** (S03c): leads of an amount need 50 payers in each version.
- **First tests** (S03d): 5,000 rows in less than 7 days counted as too few.
- **Settings** (S07a): three existing suites would have set the month's amount to a millionth of a dollar; it is whole cents now.
- **Measures that could be blind** (S08a, S08b): answers that end another way than expected fail the run; questions count per home and subject; `--fault all` finds seven faults and stands in the gate of S08b.
- **Texts** (S06a): `why.undecided` and `why.same` were untrue for a waiting test and after a dropped version.
