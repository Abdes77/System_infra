# Plan review, track TADV

Written by the planning agent on 22 December 2026, before TADS is in `main`; corrected after three critics (round 1): A architecture, B step design, C cost.
17 steps: 7 free, 10 after TADS. `node autobuild/ab.mjs validate`: no errors, no warnings.

## For the track session

**Before the first step, and in every new container:** `git rev-parse --is-shallow-repository`; when it says `true`, `git fetch --unshallow origin`.
Without the history `frozen.mjs --reviewed`, `scope`, `free` and `reviewed` fail for no fault of the track.

**The wait after TADVS00.** Its gate prints `milestone_closed` and offers `replan` or `next`. Do neither first: both issue TADVS01B at once, and a builder without TADS
reports BLOCKED, which skips every later step. The order, tried in a scratch clone:

1. `node autobuild/ab.mjs pause "waits for TADS in main"` (writes state.json only: nothing is committed or pushed yet);
2. correct the briefs that `Plan changes needed:` of TADVS00 names, if any;
3. `node autobuild/ab.mjs replan`, also when no brief changed (it commits the paused state and answers `paused`; it does not push);
4. `node autobuild/ab.mjs start` (it pushes and answers `paused`). Check: `git fetch -q && git show origin/claude/final-build-tadv:autobuild/state.json | grep '"status": "paused"'`.

When the later half of TADS is in `origin/main` too (events and tenant procedures; `node autobuild/steps/tadv-checks.mjs needs` asks for both):

5. `git fetch origin && git merge --no-edit origin/main`, `pnpm install`, `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm contract:record`, commit, push; now `needs` passes;
6. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: TADVS01B is issued with a base after the merge.

After TADVS01B the loop stops once more: correct the briefs its report names, then `replan`, which goes on by itself.

**The review of TADVS07 on Fable.** The owner's rule of 22 December 2026 (`COORDINATION.md` section 13 of the owner's plan) requires Fable, high, for "the independent review, before the
merge, of a change to tenant isolation, sign-in or permissions". For this review it replaces "Fable reviews wait for the owner" in `CHAIN.md`, difference 4 of `CHAIN_C.md` and
"never on Fable" in `CHAIN_E.md`; the chain session's start message says so while the account's Fable usage of the week is below 70 %.

- `validate` refuses `review.model: "fable"` unless `fable` is in `plan.models`, and then the ladder would take it for the third and fourth attempt of a build. So the plan says `opus`, and the
  track session starts the **reviewer** (each of its up to three tries), never the builder, on `fable`, effort `high`.
- From 70 % on it runs on opus: read the usage from the session's rate-limit events, give the reading to the reviewer, who writes it into `FABLE_OWED.md`. The gate (`reviewer`) wants a
  reading of 70 or more there, or `Reviewed on: fable, high` in the review report. The model is the reviewer's own statement.
- `reviewed` in the gates of TADVS09C, 09D and 10B reads the reviews again of every step that changed `reach/may-read-report.ts` or its handler, and fails when a review was dropped after three tries.
- **A step that a rescue splits off TADVS07** and that touches one of these two files keeps the Fable review, the section "Review" and the checks `reviewer` and `reviewed`.
- The same holds for TADVS09D when it changes one of the two files.

**Time targets.** They are as the spec has them. A miss is recorded as `MISSED` with its cause in `kpi.json`, `KPI_LOG.md`, the step report and the "ready" message; it blocks nothing and is never
called a pass. A cause in this track's code gets one repair.

**This track's own changes**, before and after a merge of `main`: `git diff origin/main...HEAD -- packages tools` (tried in all three states: before, `main` moved but not merged, merged).

## Findings, round 1

Architecture
- A1 applied (a), confirmed at `jobs/workflows-step.ts:250`. TADVS05A: for runs of kind `event` only, the topic's key is asked before each step; the test switches off exactly that key and shows that other kinds go on. That docs/WORKFLOWS.md overstates it for webhook runs goes to the chain session.
- A2 applied. TADVS05B tests what a run can reach: direct imports, chains from step runners and `connectors/call.ts` to the writing functions; TADY's chain is named, TADVS01B checks it.
- A3 applied. `StartTrigger` carries `topic`; `startRun` answers `disabled` when topic or `where` of the body it read no longer fit; a test publishes in between.
- A4 applied. The planted job sleeps 30 to 200 ms between its commits; fewer than 5 kills in there is no measurement.
- A5 applied. The order of answers in TADVS01A is the request path's, with the two `shut` cases.
- A6 applied. The key's case also needs a built access; a case and a test for it.
- A7 applied. `SURFACE`, `client-role.extras.json` and the row `CF-8 (TADVS02B)` are owned by TADVS02B.
- A8 applied. Both exact lists are named in TADVS03 and TADVS06.
- A9 applied. "Not to be granted yet" in the key's description, in RUNBOOK and in `Merge notes:`; TADVS05B removes it.
- A10 applied. All registered types whose key ends in `_ads`, at least five, none with operations.
- A11 applied. The rule for names in DECISIONS, in a test and as `For the chain session:` in TADVS03.

Step design
- B1 applied by the ruling on time targets: `--gate` fails on correctness and invalid measurements only; no BLOCKED for a slow query or a missed time.
- B2 applied, corrected in one point: `replan` commits the paused state also when no brief changed, so nothing is committed by hand.
- B3 applied: above, in TADVS00 and as the first act of TADVS10B.
- B4 applied: a word that the same file has in `origin/main` is not ours. Tested with TADH's key merged.
- B5 applied: a part's `--gate` exits by that part; the combined verdict sets no exit code.
- B6 applied, by the ruling: `proof` hashes `packages/*/src`, the migrations and `tools/kpi/ads-reach*`; `verified` keeps all code.
- B7 applied: `needs` also asks for the event `advertising.limit.near` and the procedure `results`.
- B8 applied: harden.test.ts in TADVS05A, contract.test.ts in TADVS03 and 06.
- B9 applied: contract section 3.
- B10 applied: `cases.ts` and `cases.test.ts` protected with the folder, also in TADVS09A and 09B.
- B11 applied: `reviewer` in TADVS08 and 09D acts when a permission file changed; both files protected in 08 and 09C.
- B12 applied: exact headings, the DECISIONS lines, the UI row, THREAT_MODEL, API and `Places:` are checked.
- B13 applied in another way: `git diff origin/main...HEAD` (C5's form) instead of `git log -p`, which shows every intermediate state and leaves out how a conflict was joined.
- B14 applied: `frozen.mjs --reviewed` in the gate of TADVS00.

Cost
- C1 applied with B1. The 5 minutes are a time target too, by the ruling.
- C2 applied: the sentence stands above and in TADVS07. The start message replaces bringing section 13 into the branch.
- C3 applied: the reading of 70 or more is asked for and tested.
- C4 applied: `reviewed`, which also finds split-off steps and dropped reviews.
- C5 applied, in TADVS00 and TADVS09D.
- C6 applied; KAD20 is out of the gate of TADVS09B. It runs in 09A, 00, 05B and 09D, KAD21-events in 09B and 09C, and in 10B only if product code changed after.
- C7 applied: TADVS04 is part of TADVS03, about 250 changed lines without tests and documents. The number 04 is not used.
- C8 not applied, by the ruling: every free step and the acceptance close with a full run of their own. No other merge: 09A with 09B would pass the size limit (two tools of this kind have 780 and 1,190 lines) and tie a fault proof to an hour of load; 01A stays apart, so that the cases are by another hand.
- C9 applied: contract section 1 and every "Review".
- C10 applied: the Fable reviewer runs two test files.
- C11 applied: the title, and the line about split-off steps.
- C12 applied: one test run per gate; K1 stands for the isolation files, `--only check` for the contract and the frozen files.
- C13 applied: `--part cron`, once, in no gate.
- C14 applied: THREAT_MODEL and API are out of TADVS10A; TADVS10B reads every sentence of 10A against the code.
- C15 applied in another way: K4 1,200 s instead of 900, because the held migrations also install and build the release before; K6 900 s, `accept:run` 300 s.

## Differences from the spec

1. **Input names.** `input.accountId` does not parse: the formula language reads lower-case names only. `WorkflowEventDef.inputs` holds `{ name, member }`: `account_id` ← `accountId`.
2. **A frozen clause changes:** clause 4.2 of `docs/contracts/configuration.md` names the kinds of `run_as_required`. TADVS03 changes the words with their record.
3. **The planted fault `commit_after_start` makes no missing or double run**, because the unique trigger key catches the second start. KAD20 also counts runs that the audit row of their event does not name.
4. **Switching the key off ends a running run only because TADVS05A adds it** (A1). The spec takes it for existing behaviour.
5. **No catalog text for the builder's list:** it holds facts, and no screen draws it.
6. **`ReportRow.platform` is TADS's** (its step TADSS25b); `report.ts` is not edited here.
7. **The switch commands** follow the tool TADS builds (`ads:switch -- events-off --staff … --reason …`). The table is migration 4117 there.
8. **The isolation entry of the new procedure** is in TADVS06: K1 and `pnpm verify` fail for a procedure without one.
9. **The sentence in design part 9 (2.9)** is handed to the chain session: `autobuild/RULES.md` forbids every step to edit `docs/design/**`.
10. **Acceptance** proves `pnpm verify` by the builder's recorded full run; `accept:run --only verify` is stopped at 1,000 s here.
11. **Steps:** 01, 02, 05, 09 and 10 are split to make real work free or to part two risks, 04 is in 03, TADVS00 is added. The expected meters are in TADVS01B, in the words of TADS's tables.
12. **`mayReadReport` has no free part:** about forty lines whose meaning hangs on T09A's context, called by nothing before the report exists. Its table of answers is free, in TADVS01A.

## The feature key of the free half

`advertising.workflows` is this track's own key (design 8.3) and needs no key of TADH: a run asks for `workflows.core` and this key (Q41.2005). TADH adds its keys at the end of the same list; a conflict there
is joined by keeping both. It is on for nobody. `advertising.public` comes with the report, after TADS.

## Open

- Whether this machine carries 100,000 events in time is not tried: queue `automation` takes 4 jobs at once per worker, and about 36 jobs a second are needed over 60 minutes. A miss is reported, not hidden.
- Names of TADS, TADH, TADY and T09A were read on unmerged branches; TADVS01B checks them.
- Track session, after round 1: `kpi:k6` runs with `--gate` in TADVS10B, as the spec names it (every track so far met it with room).
