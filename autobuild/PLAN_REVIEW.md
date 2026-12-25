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
| S1, C1 the pause comes too late | applied; `emit()` issues the next step in the output of the passing gate, and `replan` refuses then | "The rule of every pause" below |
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

Two notes on C4 and S6. Each review takes about 18 to 25 minutes more. A protected path that does not exist makes git protect nothing at all, silently, so `needs` checks the
paths of the steps its stage opens, after the merge.

## The order since 24 December 2026, and its two holds

| Step | Waits for | Checked by |
| --- | --- | --- |
| T15NS03a | nothing | `paths T15NS03a` |
| T15NS05a | T15K (T15KS06): its head, or `main` once T15K is there | `needs tax` |
| T15NS04, T15NS05 to T15NS09 | T15U (T15US05, T15US07, T15US09) and T15I (T15IS06, T15IS09), which bring T15D | `needs invoices` |
| T15NS10, T15NS11 | `main` merged again | `ready` |

**The rule of every pause.** The gate that closes a step issues the next one in the same output. So the run is paused when the review agent of the step before has finished and its gate has **not** run:
`node autobuild/ab.mjs pause "<what it waits for>"`, then the gate. If the gate fails: `resume`, `next` gives the reviewer's repair; pause again before the next gate. Never `block`: it skips every step
that depends on it. While paused, `next` answers `paused`.

**Now**: the run is paused with T15NS03 done and no step open. After `node autobuild/ab.mjs replan`: `node autobuild/steps/t15n-checks.mjs paths T15NS03a`, commit, `resume`, `next` gives T15NS03a.

## The hold before T15NS05a

Pause at T15NS03a's review: "waits for T15K". Then "The merge" below with T15K's head (`main` instead, once T15K is in `main`; best when it is). Point 6 writes `- T15N needs tax: T15K <commit>` (or `main <commit>`);
`node autobuild/steps/t15n-checks.mjs needs tax` passes. Then "Compare first" of T15NS05a, `replan`, commit, `resume`, `next`.

## The hold before T15NS04

Pause at T15NS05a's review: "waits for T15U and T15I". Best when both are in `main`: then their plans are archived and only `main` is merged. An unfinished branch is merged only when the chain session asks for it;
then T15I's head and T15U's head, both, since neither branch holds the other's last work. Point 6 writes `- T15N needs invoices: T15U <commit>, T15I <commit>` (or `main <commit>`);
`node autobuild/steps/t15n-checks.mjs needs invoices` passes. Then "Compare first" of T15NS04 to T15NS08; the least counts of `k1` in the checks of T15NS05 to T15NS10 are raised to what the merged tree has plus ours
(point 5); `replan`, commit, `resume`, `next`.

## The merge, for both holds

1. `git status`: commit what the pause left (`autobuild/state.json`). Fetch and merge.
2. **The run's own files**: keep ours of `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` and `steps/T15N*`, `steps/t15n-checks.mjs`, `reports/T15N*`. Take in no running plan, state or step brief of the
   other track. `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FABLE_OWED.md` and the other documents: both sides. `autobuild/kpi.json`: `main`'s readings, then measure again (`autobuild/CHAIN.md` rule 5).
   Look at `git diff HEAD -- autobuild/plan.json autobuild/state.json` before committing: it is empty.
3. `pnpm install` (commit the lock file); `pnpm contract:record` with its merge lines. Add up what both sides changed: the counts in `packages/db/test/tenant-tables.test.ts` and of the tenant restore (57 here on 24 December, 60 with
   T15K's three tables), the feature keys (`finance.nexus` stays last, in `features.ts`, the list and title of `packages/api-contract/test/contract.test.ts`, `packages/server/src/testing.ts` and
   `packages/server/test/billing/support.ts`), the entries and number words of `permissions.md` §6.1, §6.2 and `system-importers.test.ts` (nine on every branch on 24 December; T15NS06 adds one). `pnpm db:migrate`, also with `--target test`.
4. Rebuild the test database (below), full `pnpm verify`; what fails is repaired by a builder; an independent review of the merge; commit.
5. `pnpm kpi:k1 --gate`, read its seconds, tables and procedures. Near 240 s: tell the chain session at once. No limit moves. Expected after T15K and T15NS05a: 127 tables, 303 procedures.
6. The line of the hold goes into the T15N section of `docs/DECISIONS.md`; the helper's `needs` for that stage passes. It also asks git for every protected path of the steps it opens.
7. Correct names in the briefs and the plan; `node autobuild/ab.mjs replan`; commit; `resume`; `next`.

**The test database before every full verify**, by the builder, the reviewer and the orchestrator, with nothing else running:

`pg_ctlcluster 16 main start; su postgres -c 'dropdb --if-exists erp_test' && pnpm db:setup && pnpm db:migrate --target test`

It touches only this container's `erp_test`; never with a hosted database variable set. Without `--force` it refuses while a connection is open: end your own process that holds it.

**Parked on 23 December 2026** at 3 of 11 steps, at the chain session's request; both reminders of the session are switched off, not deleted. With the split of 24 December the two new steps can go on before T15IS09 and T15US09.
When it goes on, on top of the lists above:

- `pg_ctlcluster 16 main start`; switch the hourly check-in `trig_0192F6q7dPopAbXE1zEFTNZP` on again.
- T15U's plan numbers the steps differently from its spec: columns T15US05, posting T15US07, credit notes T15US09.
- T15U was asked on 23 December whether a credit note copies `buyer_region` and the other ship-to fields, and told that an empty `buyer_country` counts as US here. Look for its answer in its code.

## The hold before T15NS10

1. The review agent of T15NS09 has finished and its gate has not run: `node autobuild/ab.mjs pause "waits for the merge of main"`, then the gate; a failing gate as above.
2. Points 1 to 5 of "The merge" with `main`, the run's own files included. Repairs by a builder, the merge reviewed by an agent that did not see the work.
3. Write `- T15N merge: main <commit>` into the T15N section; `node autobuild/steps/t15n-checks.mjs ready` passes; commit; `resume`; `next`.

**Parked again on 24 December 2026** at 4 of 13 steps (T15NS03a closed), at the chain session's request. T15K is **not** merged from its branch: T15NS05a waits until T15K is in `main`, then "The merge, for both holds" with `main` only.
The run is paused in `state.json`; the hourly check-in is off. A merge of T15K's branch head was begun and dropped; nothing of it is in this branch.

## A wrong migration found by the review

The gate commits the build before the review starts, so `undo1545` is closed by then and `docs/HOWTO.md` forbids editing an applied migration. The reviewer of T15NS01 changes nothing there and writes
`Migration 1545: must change: <what>`. The orchestrator reads that line **before** it runs the gate of that review; no check stops there. When it says "must change":
the 1545 file stays as it is (`docs/HOWTO.md`: never edit a migration that was applied) and the correction goes into a second, additive migration, the next number of part 15 no other track
names, built by an agent on opus before the review's gate runs and reviewed with the step. (Settled by the orchestrator, 23 December 2026.)

## At closing

The orchestrator adds to `autobuild/FABLE_OWED.md` the reviews of T15NS01, T15NS03, T15NS03a, T15NS05a, T15NS04, T15NS05, T15NS06, T15NS08 and T15NS09 (tenant isolation and permissions, run on opus at high), proposed as **one** Fable
reading of the finished track's code with all nine steps named.

## Validate

`node autobuild/ab.mjs validate`: valid, 0 errors, one warning.

- "the last step should be kind accept": the documents (T15NS11) come after the acceptance (T15NS10) because the build report quotes its readings; T15NS11 may change only text, so the acceptance speaks for the code that ships.

## The helper, tried

On this checkout: `beside` (typecheck, lint, check and 695 tests), `needs`, `ready`, `k1`, `k4`, `docs` refusing. In a scratch clone with a stand-in for `pnpm`: `verify`, `wait`, `verified` in the build phase, in the review
phase without and with the reviewer's own run; `k1-time-only` on time, on time with a failed test, failed, and without a fresh entry; `undo1545` refusing after a commit. `undo1545` itself ran on a scratch
database and touched only its table and row. Not run: `k1own`, `e2e`, a full verify of this plan's steps, any KPI. The hold's order (pause, gate, `next`) was tried by the step critic in a toy repository.

On 24 December 2026, on this checkout: `paths T15NS03a` passes; `needs tax`, `needs invoices`, `ready`, `docs`, `k1`, `verified` refuse with their reasons. In a scratch clone with T15K's branch merged: `needs tax` passes, `replan` accepts
the plan. Not run: the changed `k1own` and every command that needs a database.

## 24 December 2026: two steps split out, and what `main` changed

After the merge of `main` d156b873f, corrected without a run of any test.

- **T15NS03a** (from T15NS06, and the key from T15NS05): the kind, its texts, the recipients and `notified_at`. `NotificationKindDef.feature` is a `FeatureKey`, so a kind cannot name a missing key: `finance.nexus` moves here with its lists.
- **T15NS05a** (from T15NS05 and T15NS08): `finance.nexus.acknowledge` with its isolation input, K1 case and the K2 row, which belongs in T15K's `matrix/part-15.test.ts`. New here: without `customize` the audit log shows the rows of alerts with
  the detail `{}` (`MONEY_SHOWN`), as T15K does for registrations; before, `manageMembers` alone would have shown company and state.
- T15NS05 keeps `finance.nexus.list`, T15NS06 the job, T15NS08 the K2 cases 2 to 5. Requirements and KPIs stay covered (`spec_steps`). Both new steps: opus high, review opus high, line for Fable.
- **Protect lists**: `src/invoicing` and `finance/registrations.ts` were named by steps that would start without them, which switches the protection off. T15NS03a names neither; T15NS05a names T15K's files, not `src/invoicing`; the later steps name
  both. T15I brings more test files (`packages/db/test/documents`, `isolation/part-15-invoicing.test.ts`, `matrix/part-15-invoicing.test.ts`, `packages/db/test/invoicing-settings-table.test.ts`): add them in the hold before T15NS04. New files of `main` are in the lists.
- **From `main`**: `k1own` uses K1's own configuration; T15NS08 runs `pnpm kpi:k1:selftest --whole` for our new isolation file and adds a list entry only when that run names it (none is due after T15NS01); floating promises are named in every
  brief; no limit key and no connection use is added, so those lists get no entry; line numbers became headings; the repair of `tools/kpi/test/kpi.test.ts` is in `main`. The screen is track TUI11's: no step builds one and no row is added.
- The test database is rebuilt before every full verify. No limit was raised and no check left out.

## 25 December 2026: chain F's take-over, and what the merged code contradicts in the later briefs

Main 27f5462cf and d6a2ca746 are merged. T15NS05a's brief and plan entry were compared with that tree and corrected (names, K1 at least 138 tables and 324 procedures, the path line of
`packages/server/test/finance/procedures.test.ts`). Not edited yet, to correct in the hold before T15NS04, on top of its "Compare first":

- T15NS05, 06, 08, 09, 10 and the plan's KPI K1: the least counts 127/304 are stale; at least 138/325 before T15U and T15I.
- T15NS04: the design on `invoicing_not_installed` is at line 843 of `part-15.md`. `ForbiddenError` takes only a message: `totals_hidden` needs an error or member of its own.
- T15NS04, 06: a total with `fresh: true` may come from stored totals (TS9B), only while no change waits; the briefs know the 60 s memory alone.
- T15NS04, 07: `registrationsOn(db, entityId, day)` calls `requirePack` again: count those statements.
- T15NS05: `NOT_FOUND` declares no `data` in `packages/api-contract/src/errors.ts`, so `data.reason` does not fit unless T15I adds it. The world's entity of T15K's isolation inputs is in SE and locked to its pack:
  the list needs an entity of its own with the `us` pack. `T15KS06.md` is in `autobuild/archive/T15K/steps/`. The paths under `finance.nexus` become exactly two.
- T15NS06: `docs/HOWTO.md` asks each schedule whether it may wait (`mayWait`); the check depends on the calendar, so it may not.
- T15NS08: design R7 is at line 1485 of `part-15.md`. K1 reads mostly 340 to 390 s in `docs/KPI_LOG.md`, over the 240 s the briefs speak of.
