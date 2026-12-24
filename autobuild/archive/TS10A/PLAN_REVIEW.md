# Plan review of track TS10A

Round 1, 17 December 2026. Three read-only critics, each told to read `autobuild/PLANNING.md`, the
spec, the design (`docs/design/part-33.md`), the plan and the briefs and to return findings marked
MUST or SHOULD: completeness and architecture, step design, and model, effort and cost. All three
ran on **Opus at high**: `autobuild/CHAIN.md` asks for Fable at high for the completeness critic,
but Fable reviews wait for the owner ("Fable reviews wait for the owner"), so that review is owed
(`autobuild/TS10A_FABLE_OWED.md`, first line). The findings were merged into one list (M = model
and cost, C = completeness and step design); every one was applied.

## Departures from the procedure

- `plan.json` `models` is `["haiku", "sonnet", "opus"]`, not the four tiers of CHAIN.md step 3:
  with `fable` listed, `ab.mjs` `ladder()` and `reviewer()` send attempts 3 and 4, review try 3 and
  rescue retries to Fable, which the owner forbids for now (M1).
- `autobuild/TS10A_FABLE_OWED.md` is the track's list; at closing it moves to
  `autobuild/archive/TS10A/FABLE_OWED.md` with the run, and its lines go to the trunk's
  `autobuild/FABLE_OWED.md` (M7).
- Warning left: "the last step should be kind accept". The documents step TS10AS11 runs after the
  acceptance step TS10AS10 because it records its readings (CHAIN.md, track session step 3).

## Findings and what was done

| Id | Finding | Done |
| --- | --- | --- |
| M1 | `models` without fable | applied: plan.json; departure recorded above |
| M2 | TS10AS04 review on opus high, with a reviewer line | applied: plan.json, TS10AS04 "Reviewer" |
| M3 | owed line for the plan review | applied: TS10A_FABLE_OWED.md |
| M4 | a "Reviewer" section in every reviewed brief; S00 reviewer focus; S00 `why` corrected | applied: TS10AS00 to 09 and 12; S00 `why` (permissions imports only `parseExpr`); S00 stays opus high |
| M5 | split parity and replay off TS10AS06 | applied: new TS10AS12 (opus high, opus high review, owed line) after S06; S07 and S08 depend on S06, S09 also on S12; replay re-checks checksum, statements and names, carries only the requested tenant, tampered-row test |
| M6 | TS10AS09 on opus xhigh; fixes appended to owed lines | applied: plan.json (`xhigh_reason`), TS10AS09 Owns |
| M7 | S11 fills owed commits; check for "filled at closing" | applied: TS10AS11 and its check |
| C1 | the phase on `test` at every verify | applied: TS10AS06 (skip rule, exit rule, test on `test`); S02, S03, S09 tests leave no `ddl_pending` or planned rows |
| C2 | races on `moved` | applied: TS10AS06 (`generated: 'skip'` for `ensureMoved` and the global setup, own `tenantIds`, parity limited, cleanup under the lock with `pg_try_advisory_lock`, no waiting lock beside `create index concurrently`); TS10AS09 uses the helper |
| C3 | the real restart points | applied: TS10AS06 (a), (b), (c) with the "matches" rule, a test each, a forged comment |
| C4 | role per transition; migrator bound by the table | applied: TS10AS03 tables (migrator bound on update, may insert any state for restore and moves) |
| C5 | "Do not change" in every brief | applied: TS10AS01 to 12; render contract pinned, so S06 and S12 keep the render tests protected |
| C6 | delete rules | applied: TS10AS03 (app roles: placements in flagged, cancelled, reverted; columns in requested), TS10AS09 case 4 |
| C7 | pin the renderer contract | applied: TS10AS05 (signatures, `n` from the ledger, names `_c<p>`, `_i<p>`, `_i<p>u`, parity name check, input validation, exported `checkRenderedSql`) |
| C8 | `index_failed` error on both rows | applied: TS10AS06 and its test |
| C9 | two databases; `tablesInDatabase` state set | applied: TS10AS06 two-database test; TS10AS02 exact state set with a test on two `database_id`s |
| C10 | generated tables outside `moved` | applied: exception for parity and replay scratch databases recorded in TS10AS12 (DECISIONS line) and TS10AS11 (HOWTO); TS10AS09 case 7 names `moved` |
| C11 | cold `moved` | applied: TS10AS01 migrates `moved` in the global setup (unprotected there), cold and warm timings |
| C12 | pools closed; no "scratch template not built" | applied: TS10AS06 Done when |
| C13 | restore kinds; swap test; restore gap reported | applied: placements and columns `guard` (TS10AS03, DECISIONS line amended), swap test with a `created` placement; gap in TS10AS11 build report and report line for the chain |
| C14 | part 30 hand-off; TS6A merge points | applied: TS10AS11 open items for TS6D; TS10AS01 and TS10AS06 name TS6A's files |
| C15 | no `movedConn`; tenant helper on the moved platform | applied: TS10AS01 (`withConn`/`urlOf` take an env; `movedTenant()`) |
| C16 | test-time caps and verify totals | applied: 5 s caps on S02, S03, S07; every brief reports the running verify total; S00 before and after |
| C17 | stronger S00 checks | applied: plan.json (import of `evaluator(`, `export function evaluator`, JSON timing under 1,500 ms, `git diff --quiet` on the rest of `packages/records/src`, `evaluator.test.ts`); report states the cause |
| C18 | Done when copies every check | applied: S03 test:split on placements, S06 check:migrations, `--target test`, `index.ts` in Owns |
| C19 | stronger checks; no `HEAD` fallback | applied: S11 HOWTO heading, S08 `**8.4** Generated migrations`, S10 and S11 fail on an empty plan commit |
| C20 | more K1 cases | applied: TS10AS09 cases 6 (`erp_dispatch`, purge on `moved`, note on probe and purge) and 8 (guard query on a scratch database) |

Result: `node autobuild/ab.mjs validate` reports valid, 13 steps, 0 errors, 1 warning (above).

## After the review: one step added (18 December 2026)

TS10AS13, a third test repair by cause (`tools/tenant-restore/test/cli.test.ts`, "capture needs the fake source", `source_failed` under load), asked by the chain session on 18 December 2026 (FINDINGS 2026-12-18). Added by replan after TS10AS05, before TS10AS06; opus at high, reviewed on opus at high.

## Main merged and one step added (18 December 2026)

`main` (6f44455e, with T07D) was merged into the track before TS10AS12 resumed (merge commit ed658231; verify 848.8 s). TS10AS15 added by replan: the chain session assigned a MUST permissions repair (`config.resolved` pages can name hidden field ids; FINDINGS 2026-12-18, found in T07D review): opus at high, independent review on opus at high, Fable second look owed; TS10AS10 depends on it.

TS10AS16 added by replan (18 December 2026): the chain session asked for a MUST check that a tenant-scoped drain never claims or runs another tenant's job (runJobsUntilIdle, a test helper, can return other tenants' jobs); opus at high, independent review on opus at high, Fable owed; TS10AS10 depends on it.

## Main merged again, two Fable reviews, two repair steps (22 December 2026)

`main` 6befe96f merged as 416ce601 (`autobuild/reports/TS10A-merge.md`). Two independent reviews on Fable
at high, allowed again by order 14 of the board (COORDINATION.md section 13; the account's Fable meter
stood at 0.12): `TS10Adb.review.md` NOT APPROVED with one MUST, `TS10Amerge.review.md` approved with five
SHOULDs. They also settle the Fable reviews this track owed. Replan: TS10AS17 and TS10AS18 repair the
findings, each checked again by the same Fable reviewer outside the tool's loop; TS10AS10 and TS10AS11
get gates as `CHAIN_C.md` difference 8, because `pnpm verify` takes 1,666 s here since the merge.

TS10AS19 added by replan (23 December 2026): the second look approved the database part (no MUST) and named two SHOULDs the repairs had opened (N1, N2).

The Fable review of TS10AS20 (`TS10Apages.review.md`, 23 December 2026) approved it: no MUST, one SHOULD (a wording in FINDINGS TS10A-F5, corrected) and two NITs that need no change.
