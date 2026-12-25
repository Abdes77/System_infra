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
