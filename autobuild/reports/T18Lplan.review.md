# Review of the orchestrator's own changes in track T18L

Everything below is uncommitted in the worktree of the review.

**Before you take it over:** the id of a code tree is made differently now. A whole run started with the old script (its record holds the old id) is stale for the new one. Take the script over between two steps, after the step whose run is under way is closed. `plan.json` changed too: `replan` after it.

## Findings

### 1. The check script `t18l-checks.mjs`

1. **Serious, repaired: a green run of GitHub on other code was accepted.** GitHub tests a pull request as the merge of its head into `main`, and hangs the result on the head commit. When `main` had moved on, `verified` said yes to code nobody had tested alone. Shown on a real run of another track: commit ff09caad0 was tested merged into 287ac68c8, which it does not hold. The script now reads both sides from the log of the job `static` and accepts only when that `main` is inside the commit. Consequence: merge `main` right before the push, or run locally.
2. **Serious, repaired: documents and `autobuild/` files that tests read were left out of the code tree.** `docs/contracts/tenancy.md`, `HOWTO.md`, `RUNBOOK.md`, `HUMAN_TODO.md`, `ARCHITECTURE.md`, `autobuild/ab.mjs`, `coord.mjs`, `specs`, `handoff` and `archive` could change after the run and the answer stayed yes. They count now. Left out: plan, briefs, reports and state of `autobuild/`; `docs/DECISIONS.md` (only `pnpm check` reads it, which `beside` runs again in the gate of each step, `frozen:reviewed` in that of T18LS25); `docs/KPI_LOG.md`, `docs/acceptance`.
3. **Medium, repaired: only the 15 known jobs were looked at.** A red job with a new name was not seen. Now every job of the newest `ci.yml` run on the commit must be `success`; only `migrate` and `deploy` may be skipped. The 15 names agree with `ci.yml` (static, 8 tests, verify, 3 browser, second-factor, e2e).
4. **Medium, repaired: repeated jobs were invisible.** Failed jobs could be repeated until green. One repeat counts (`autobuild/COORDINATION.md`, lane rule 4) and the answer names the jobs that were red first; a second repeat is refused. Decision for the orchestrator: a local run with one chance red is never counted as green, so GitHub's way is milder here. To forbid it, change `run_attempt > 2` to `> 1`.
5. **Small, repaired:** a review report with a line `STATUS: BLOCKED` did not stop the step; it does now.
6. **Small, repaired:** the lock ignored every test run when its own network namespace could not be read; now it then counts them all.
7. **Open, not in this script:** three failed review attempts make `ab.mjs` close the step as built, without the gate and so without the whole run. `NEEDS.md` point 4 says to pause and run by hand; nothing enforces it.
8. **Open, small:** ignoring runs in another namespace is right for the database (the tests use `localhost`), but such a run with a `/tmp` of its own does not see the lock, so two whole suites can share the machine's memory.

No test file was added for the script: it lives in `autobuild/steps`, which has none, and a file under `tools/` would have made the run under way stale. The trials are listed below.

### 2. The two joins

T18LS11 into T18LS10 and T18LS23 into T18LS18, compared line by line, briefs and plan: no check, test, "Done when" item, KPI (KL1, KL3, KL4) or covered requirement is lost, and every step that named the old ones in `depends_on` names the new ones. The review of the load tests is stricter now (`permissions/isolation: yes`).

- **Small, repaired:** T18LS23 protected all of `packages`; the joined step left the existing tests in `packages/server/test/ledger` open. Added `packages/server/test/ledger/[!u]*`: only files starting with `u` (`upgrade.test.ts`) stay free.
- Right as it is: T18LS10 no longer protects `docs/contracts/permissions.md` and `tools/contract-frozen.json`, because its part 1 may correct section 6.1, as before the join.

### 3. T18LS26 (found on the way, older than the change)

**Medium, repaired.** It rewrites four documents after the last whole run, and its gate did not run the tests that read them. Six files were added to its `beside` command, in plan and brief.

### 4. `harden-bill.test.ts`

As strict as before (the same expectations, none removed), and it proves its title better: all three calls are now surely in flight. **Small, repaired:** if one call were refused early, the other two waited until the time limit of the test and the failure said nothing. A call that ends now lets the others go.

### 5. `field-options.test.ts` (uncommitted in the main tree)

No changes needed. Only the journal entry's number pattern was added; id and all four values equal `templates/crm/objects/ledger_entry.json`; the comparison is still `toEqual` on the whole map of every document, so any other pattern stays red.

## What was changed

`autobuild/steps/t18l-checks.mjs`, `autobuild/steps/NEEDS.md` (points 6 and 7), `autobuild/steps/T18LS26.md`, `autobuild/plan.json`, `docs/DECISIONS.md` (two lines), `packages/server/test/voice/harden-bill.test.ts`. No frozen contract file.

The other briefs still say "outside `autobuild/` and `docs/`"; `NEEDS.md` point 6 says what is meant.

## What I ran

- `node --check` on the script; `biome check` on `harden-bill.test.ts`; `ab.mjs validate` (no errors); `tools/checks/frozen.mjs`.
- `harden-bill.test.ts`: 13 passed. With a month of 0 seconds planted: the case is red at once with `[402, 402, 402]`, not stuck; taken out again.
- `key-limits`, `workflow`, `notes` and `meter-runbook` tests: 89 passed. Not run: the other two files added to T18LS26 (`rules`, `logged`).
- `verified` against real commits of other tracks, in a scratch clone: yes for four green at the first attempt and two after one repeat (named); no for two red ones and for the merge with a newer `main`.
- `verified` with changed files: no for a change in `docs/contracts`, `HOWTO.md`, `ab.mjs`, a new file in `specs` or in `packages`; yes for `DECISIONS.md` and `KPI_LOG.md`.
- `verified` with altered answers of GitHub: no for a job skipped, cancelled, neutral, missing, renamed or additional and red, for more than 100 jobs, a third attempt, a manual start, no run; also for a commit that is not on the branch.
- `verified` with made-up local records: yes only for exit 0, the same tree and its line in the report; no for a missing line, changed code, exit 1, the log of another run, a change during the run, a record of another step. "Due after the review" only for this very step in its build phase with a review planned; strict without a review, for another step, in review and in rescue.
- Not run: a whole verify, typecheck, lint, `pnpm check`.

## What I read

The script and its diff; `ci.yml`; the plan's diff; the old and new briefs of T18LS10, 11, 18 and 23, that of T18LS26, the diffs of T18LS08b and T18LS25, `NEEDS.md`; the gate, review and protect parts of `ab.mjs`; order 1031 and the lane rule on repeated jobs; `tools/verify.mjs`; the tests and checks that name `docs/` or `autobuild/`; `harden-bill.test.ts` and `transcribe.ts`; the changed part of `field-options.test.ts` and `ledger_entry.json`.
