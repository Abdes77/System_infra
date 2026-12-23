# Plan review of track T15N

Round 1, 23 December 2026: three critics who did not write the plan, one lens each (A architecture, S step design, C model, effort and
cost). Every finding was checked against the code. Nothing was declined in whole; two were taken with a correction (A2, C5) and one with a
limit set by the orchestrating session (S7).

## Findings

| Finding | Verdict | What changed |
| --- | --- | --- |
| A1 invoices without a buyer country are left out | applied; `sale.ts` `determineUsSale` rule 2 reads an empty country as the US and the `us` pack asks for none | T15NS04 filters country `US` or empty, bounded by the region codes; a posted case there, a planted one in T15NS09; in "Compare first" |
| A2 a failed entity is lost and nobody told | applied; `run.ts` reports on the last attempt only and `again` completes the job. The number was wrong: `bulk` has 5 attempts (3 is `pdf`) | T15NS06: the cursor keeps the failed ids, the retry runs exactly those, the day ends when none is left or on the last attempt; `TenantBusyError` and aborts pass on; three new tests |
| A3 KN3 stays below the store's guard | applied; `guard.ts`: from 25,000 live records a total stops after 2 s | T15NS07: a case with 100,000 invoices, printed as it is. Too slow: the index or request goes to T15D, which owns `rt_invoice`; no limit moves |
| A4 "not installed" is reported as "hidden" | applied; design lines 822 to 824 | T15NS04 looks at the published schema first: `invoicing_not_installed`; T15NS05 maps it; T15NS06 passes the tenant over |
| A5 does a credit note keep the state? | applied | T15NS04: "Compare first" and a test (CA, move to NY, credit); a failure belongs to T15U |
| A6 `notified_at` without a notice | applied, first option; the pattern is small (`kinds.ts`, `en.json`, `notify` inside the change; `grantHolders` takes the grant as an argument) | T15NS03 leaves it null; T15NS06 adds the kind for holders of `customize`, without amounts, and sets it when a notification was made. The second option stays written there for the case that it grows |
| A7 an older open alert cannot be reached | applied | T15NS03: acknowledging closes older open alerts of that company and region in the same change; test |
| A8 Puerto Rico | applied | T15NS04: country `US` region `PR` counts, country `PR` does not; test, DECISIONS line, runbook |
| S1, C1 the pause comes too late | applied; `emit()` issues the next step in the output of the passing gate, and `replan` refuses then | "The hold before T15NS04" below |
| S2, C1 T15NS10 has no procedure | applied | "The hold before T15NS10" below; T15NS10 runs `ready` first and is BLOCKED when it refuses |
| S3 a third frozen file | applied; `system-importers.test.ts` compares the list literally | T15NS06 names it (list and title only), three `- CONTRACT` lines, three paths for the reviewer; T15NS11 names it |
| S4, C7 K1 against its 240 s | applied, as T14K did | T15NS10: K1 has a check of its own; `k1-time-only` in the helper accepts only a fresh entry stopped on time with no failed test, then `pnpm kpi:k1 --gate` runs to its end with the coverage check. The limit stays |
| S5 KN3 can measure nothing | applied | T15NS07 clears the cursor before each counted or timed run and asserts the totals queries; T15NS06 repeats a run with the cursor kept and cleared |
| S6 repairs against protected paths | applied | the track's own test files are free in every build step, the contract entries from T15NS05 on; each gate note names what is repairable and that the rest is BLOCKED; T15NS10 repairs nothing |
| S7 no way to correct an applied migration | applied with the limit "before the step is committed" | helper `undo1545`: this container's five local databases, that table and its row only; refuses once 1545 is in a commit. See "A wrong migration found by the review" |
| S8 the run's own files in the merge | applied | in both holds below |
| S9, C6 `side_by_side` | applied | removed; the steps run in their order |
| S10 no clock for the job | applied | `runNexusCheck(ctx, { now, maxEntities })`, form `digestRun` |
| S11 the harness does not run continuations | applied | T15NS06 says how a test starts the next slice; the K1 case must end `done` |
| C2 review of T15NS11 at medium | applied | high |
| C3 Fable lines for T15NS04 and T15NS09 | applied | list below and `fable_owed` in the plan |
| C4 dropped full verifies | applied | the reviewer always runs it, and `verified` asks for the reviewer's own run in the review phase; T15NS11 runs it and has the check |
| C5 `wait` pays for the context again | left as it is, by the orchestrating session; the critic could not establish the cache lifetime and says to leave it if it is long | nothing |
| C8 T15NS07 reads too much | applied | line ranges for the two briefs, `-A7` for section 15 |
| C9 orchestrator text, loose ranges | applied | moved here; `currencies.ts` 80 to 127, `HOWTO.md` 174 to 184 |

Two notes on C4 and S6. Each review takes about 18 to 25 minutes more. A protected path that does not exist makes git protect nothing at all, silently, so `needs` checks every
path of the plan after the merge.

## The hold before T15NS04

The gate that closes a step issues the next one in the same output. So:

1. The review agent of T15NS03 has finished and its gate has **not** run: `node autobuild/ab.mjs pause "waits for T15K and T15U"`, then the gate. If the gate fails: `resume`, `next` gives the
   reviewer's repair; pause again before the next gate. Never `block`: it skips every step that depends on it. While paused, `next` answers `paused`.
2. Wait until T15K and T15U are closed, best when they are in `main`: then their plans are archived and only `main` is merged. An unfinished branch is merged only when the chain session asks for it.
3. `git status`: commit what the pause left (`autobuild/state.json`). Fetch and merge.
4. **The run's own files**: keep ours of `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` and `steps/T15N*`, `steps/t15n-checks.mjs`, `reports/T15N*`. Take in no running plan, state or step brief of the
   other track. `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FABLE_OWED.md` and the other documents: both sides. `autobuild/kpi.json`: `main`'s readings, then measure again (`autobuild/CHAIN.md` rule 5).
   Look at `git diff HEAD -- autobuild/plan.json autobuild/state.json` before committing: it is empty.
5. `pnpm install` (commit the lock file); `pnpm contract:record` with its merge lines. Add up what both sides changed: the counts in `packages/db/test/tenant-tables.test.ts`, the key list of
   `packages/api-contract/test/contract.test.ts`, the entries and number words of `permissions.md` §6.1, §6.2 and `system-importers.test.ts`. `pnpm db:migrate`, also with `--target test`.
6. Full `pnpm verify`; what fails is repaired by a builder; an independent review of the merge; commit.
7. `pnpm kpi:k1 --gate`, read its seconds. Near 240 s: tell the chain session at once. No limit moves.
8. Write `- T15N needs: T15K <commit>, T15U <commit>` (or `main <commit>`) into the T15N section of `docs/DECISIONS.md`; `node autobuild/steps/t15n-checks.mjs needs` passes.
9. Go through "Compare first" of T15NS04 to T15NS08; correct names in the briefs and the plan; `node autobuild/ab.mjs replan`; commit; `resume`; `next`.

**Parked on 23 December 2026** at 3 of 11 steps, at the chain session's request; both reminders of the session are switched off, not deleted. It goes on when the chain session writes "T15N, go on"
(T15IS09 and T15US09 on their branches; T15US05 and T15US07 come before T15US09). Then, on top of the list above:

- `pg_ctlcluster 16 main start`; switch the hourly check-in `trig_0192F6q7dPopAbXE1zEFTNZP` on again.
- Merge T15U's head when T15U is not in `main` yet (the first message of this track asks for that; it goes before point 2). Its plan numbers the steps differently from its spec, which T15NS04 quotes:
  columns T15US05, posting T15US07, credit notes T15US09.
- `tools/kpi/test/kpi.test.ts` "runSuite" can time out in its 10 s hook. The chain session names the repair: commit 43b7ef9c69dd107545e998d27e6c803ab162d694 on `claude/final-build-tvsp2-b-a`, unless `main` has it.
  Read it before taking it: it should touch that test and one new config only.
- T15U was asked on 23 December whether a credit note copies `buyer_region` and the other ship-to fields, and told that an empty `buyer_country` counts as US here. Look for its answer in its code.
- Before a full verify, with no test running: `vacuumdb --full --analyze -d erp_test`.

## The hold before T15NS10

1. The review agent of T15NS09 has finished and its gate has not run: `node autobuild/ab.mjs pause "waits for the merge of main"`, then the gate; a failing gate as above.
2. Steps 3 to 7 above with `main`, the run's own files included. Repairs by a builder, the merge reviewed by an agent that did not see the work.
3. Write `- T15N merge: main <commit>` into the T15N section; `node autobuild/steps/t15n-checks.mjs ready` passes; commit; `resume`; `next`.

## A wrong migration found by the review

The gate commits the build before the review starts, so `undo1545` is closed by then and `docs/HOWTO.md` forbids editing an applied migration. The reviewer of T15NS01 changes nothing there and writes
`Migration 1545: must change: <what>`. The orchestrator reads that line **before** it runs the gate of that review; no check stops there. When it says "must change":
the 1545 file stays as it is (`docs/HOWTO.md`: never edit a migration that was applied) and the correction goes into a second, additive migration, the next number of part 15 no other track
names, built by an agent on opus before the review's gate runs and reviewed with the step. (Settled by the orchestrator, 23 December 2026.)

## At closing

The orchestrator adds to `autobuild/FABLE_OWED.md` the reviews of T15NS01, T15NS03, T15NS04, T15NS05, T15NS06, T15NS08 and T15NS09 (tenant isolation and permissions, run on opus at high), proposed as **one** Fable
reading of the finished track's code with all seven steps named.

## Validate

`node autobuild/ab.mjs validate`: valid, 0 errors, one warning.

- "the last step should be kind accept": the documents (T15NS11) come after the acceptance (T15NS10) because the build report quotes its readings; T15NS11 may change only text, so the acceptance speaks for the code that ships.

## The helper, tried

On this checkout: `beside` (typecheck, lint, check and 695 tests), `needs`, `ready`, `k1`, `k4`, `docs` refusing. In a scratch clone with a stand-in for `pnpm`: `verify`, `wait`, `verified` in the build phase, in the review
phase without and with the reviewer's own run; `k1-time-only` on time, on time with a failed test, failed, and without a fresh entry; `undo1545` refusing after a commit. `undo1545` itself ran on a scratch
database and touched only its table and row. Not run: `k1own`, `e2e`, a full verify of this plan's steps, any KPI. The hold's order (pause, gate, `next`) was tried by the step critic in a toy repository.
