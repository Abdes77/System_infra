STATUS: DONE

TPERFS02b: scoped `orgUnit` reads find their page through the record index. Candidates now come from the read condition when the whole read rule implies them. A scoped read whose unit field is ready runs a probe with no read condition, then one of two things:
- a lookup capped at the count the probe saw;
- a walk that stops at the page (`streamWalkStatement`).

K3 scoped now meets its target at every size of both scopes: worst list p95 216.3 ms, was 493.7 ms. Reads without such a scope send exactly the statements they sent before. This report is written for TPERFS03, the independent review.

## The change, for the reviewer

Only `packages/records/src/store/index-plan.ts` and `packages/records/src/store/list.ts` changed under `packages/`. Nothing in `compile.ts`, `condition.ts`, `get.ts`, `packages/permissions/src` or the migrations changed.

1. **`scopeStepOf(type, rule)`** (index-plan.ts) is pure and reads no database. It returns `{ field, column: 'v_id', ids }` or null. The rule is given under "Candidates from the read condition" below.
2. **`list`** (list.ts) computes `scope` from `(ctx.policy.types[type.id] ?? ctx.policy.all)?.read` and the full type (hidden fields included).
   - `scope` is never added to `fields` (the state-row read of the filter and sort), to `suggested` or to the guard.
   - Inside the read transaction, one `readyIndexFields` statement reads the state rows of `fields` plus the scope's field.
   - `ready` (filter and sort only) is what `planList` and the guard's `scan(ready, planned)` see, exactly as before.
   - When the scope's state row is ready, `scopedAttempt` runs. Otherwise `attempt` runs, as before.
   - With no `fields` and no `scope`, the early scan return is unchanged.
3. **`scopedAttempt`** (list.ts) runs these statements in the list's read transaction:
   1. **`probeStatement`.** One statement counts, up to `lookupMax + 1`, the entries of the filter's lookup (the one `planList` chose) and of the scope. It has no read condition and reads no record. Its parameters are the type, the tenant, the field ids, the values (the scope's ids as **one** `$n::uuid[]`) and the bounds.
   2. **The lookup.** If the step with fewer entries has at most `lookupMax` (the filter's step wins a tie), `lookupStatement(base, step, count)` runs with the probe's count as its most entries. The text is the existing lookup statement. The scope's match is `i.v_id = any($n::uuid[])` after `entriesOf` (tenant, type `$1`, field, `v_id is not null`). The statement probes again in its own snapshot: if it now finds more than the count, it falls through. Rows are never changed by this.
   3. **The walk.** Else, when `planList` chose a walk, `streamWalkStatement` runs at `walkSizes[1]` and counts `walk2`. Its bound and spread check are those of `walkStatement`. It tests the candidates in index order, each with `exists (select 1 from <table> r where r.id = i.record_id and <sort value> = i.<col> and <whole page where: type, deleted_at, filter, keyset, read condition> offset 0)`. It stops at `limit + 1` matches plus ties (`fetch first (n) rows with ties`). The rows then come through `base.rows` (whole filter, read condition, order, `limit + 1`) from the tested ids, with the same rechecks as `walkStatement`.
   4. **The scan.** Else the scan runs, with the fallback reason (`walkTooSpread`, `walkNotFilled`, `walkTooFew`). The guard decides from the filter and the sort only.
4. **Check pass.** `listParts` in its check pass (before the transaction, text never run) no longer builds the read condition. The run pass builds it as before, so the statements are the same.
5. **Exactness of the stream walk.** Every candidate is a whole group up to `plan_b`, from the cursor. The candidates are tested in sort order of the entry value. A tested record must have its own sort value equal to the entry's, and entries are kept in the write's transaction. So every matching record whose value sorts before the last match was tested. All candidates with the last match's value were tested (ties). Records outside the candidates sort after `plan_b`, or have no value and sort last. The final rows statement re-applies everything. If fewer than `limit + 1` rows are found, the read falls back to the scan, as the walk does.

## Done when

- **`pnpm verify` exits 0.** I ran it in the background; the last run (after every change) printed `Test Files 789 passed | 15 skipped (804)`, `Tests 30938 passed | 25 skipped (30963)`, `verify: ok`, `EXIT 0`, and took 16 min 20 s on this machine. An earlier run failed only on a 5-second test timeout in `agreement.test.ts` under load. I split that test and gave the tests with thousands of ids an explicit 30 s timeout; the run above includes that fix.
- **`pnpm test packages/records/test/scope-index`** passes with **42 tests**, none skipped (JSON reporter: `total 42 passed 42 skipped 0`). It also passes on the legacy layout: `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 vitest run packages/records/test/scope-index` gave 42 passed.
- **The listed suites pass.**
  - `pnpm test packages/records/test/org-unit-field packages/records/test/via packages/records/test/index-plan.test.ts packages/records/test/index-plan-choice.test.ts packages/records/test/index-plan-statements.test.ts packages/permissions/test/matrix/scopes.test.ts packages/server/test/request-path/access-attributes.test.ts`: `Test Files 16 passed (16)`, `Tests 3869 passed | 1 skipped (3870)`. The skip was already there; it is not in these files.
  - `pnpm test:legacy`: `Test Files 94 passed (94)`, `Tests 4039 passed | 1 skipped (4040)`, exit 0.
  - `pnpm test:contract packages/records/test/contract packages/permissions/test/contract`: `Test Files 13 passed (13)`, `Tests 1810 passed (1810)`, exit 0.
- **`pnpm kpi:k1 --gate`** printed `K1: 0 leaks (1231 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 100 of 100; tenant jobs covered 20 of 20)`, exit 0.
- **`pnpm kpi:k2 --gate`** printed `K2: 100% (12007 of 12007 matrix cases pass, 0 fail ...)`, exit 0.
- **`node tools/kpi/k3-ready.mjs`** before the K3 runs printed `k3-ready: ready (3004 of 3004 index fields ready, fields status, amount, day)`, exit 0.
- **`K3_STEP=TPERFS02b pnpm kpi:k3 --scoped --gate`** (in the background) printed `K3 scoped: worst list p95 216.3 ms; target met (list p95 + policy build at most 300 ms)`, exit 0. `docs/acceptance/k3-scoped.json` has `step` TPERFS02b, `pass` true and `unitFieldIndexReady` true. List p95 + policy build in ms:

  | Scope | 13 ids | 201 ids | 2,000 ids | 10,000 ids |
  | --- | --- | --- | --- | --- |
  | orgUnits | 84.4 + 0.2 | 71 + 0.2 | 107.4 + 1.3 | 211.9 + 9.5 |
  | orgUnitsBelow | 68.5 + 0 | 66.3 + 0.2 | 106.9 + 1.4 | 216.3 + 8 |

  Every size was answered by walk2 (210 of 210). TPERFS02a measured 286.8 to 493.7 ms for the same sizes.
- **`K3_STEP=TPERFS02b pnpm kpi:k3 --gate`** printed `K3: list p95 60.9 ms, grouped total 634.7 ms ... pages found by walk1 231 ... target met`, exit 0. K3 itself is unchanged: its read condition is `ne` on a choice field, so no candidates and the old statements.
- **`node tools/kpi/k3-ready.mjs`** after: `k3-ready: ready (3004 of 3004 index fields ready ...)`, exit 0.
- **`pnpm exec tsx tools/perf/k3-scoped.ts --explain autobuild/reports/TPERFS02b-explain-after.txt`** exited 0. The file holds the plans after the repair. The comparison is under "Plans before and after" below.
- **The required report lines** are in the section below.

## Required lines

Candidates from the read condition: `scopeStepOf` (index-plan.ts) gives candidates only when all of these hold:
- `RECORD_INDEX` is not `off`;
- the read rule has `allow: true` and a `when`, and has no `via` member at all;
- `parseExpr(when)` succeeds;
- one part qualifies. The parts are the root, or each direct argument of a root `and`; the first part that qualifies counts. A part qualifies when it is one of:
  - `in` whose left side is `{ field }` and whose every right entry is `{ value: <UUID text> }`;
  - `eq` with `{ field }` on one side and `{ value: <UUID text> }` on the other;
  - `or` with at least one argument, where every argument is such an `in` on the same field;
- the field is in the type (hidden fields included), has type `orgUnit`, is flagged `indexed: true`, and its index column is `v_id`;
- `list` uses the candidates only when that field's state row is `ready`, read by `readyIndexFields` in the same read transaction that then runs the probe and the page.

Everything else gives no candidates. That includes `not`, `ne`, a field or variable on the other side, another field type, an `or` holding any other node, nested `or`/`and`, an empty `or`, and a `via` branch.

Condition SQL changed: no. `compile.ts`, `condition.ts` and `packages/permissions/src/vars.ts` are untouched. `via-bound-plan.test.ts` is untouched.

Migration: none.

Changed sensitive files: `packages/records/src/store/index-plan.ts`, `packages/records/src/store/list.ts`.

Test time: each new test file is well under 30 s.
- Standalone on the split layout (vitest JSON reporter, file start to end): `agreement.test.ts` 7.8 s (26 tests), `plan.test.ts` 4.0 s (8 tests), `leak.test.ts` 0.8 s (8 tests).
- On the legacy layout: 5.7 s, 3.3 s and 0.7 s.
- Under the load of a full `pnpm verify`, the first form of `agreement.test.ts` (140 records written one by one) took 25.8 s. I then cut the data to 91 records written in batches of 10 and raised page sizes in the thousands-of-ids cases; standalone time went from 10.3 s to 7.8 s.
- The final `pnpm verify` output lists only failing files, so it gives no per-file time for these.

## Plans before and after (10,000 ids; `TPERFS02a-explain-before.txt` against `TPERFS02b-explain-after.txt`)

Both scopes and both pages have the same shape. Before: 5 statements. After: 4.

| # | Before (TPERFS02a) | After (TPERFS02b) |
| --- | --- | --- |
| 1 | `set_config('jit', ...)` | same |
| 2 | state rows of status, amount, day (3 ids) | state rows of status, amount, day **and the unit field** (4 ids, same statement), `record_index_fields_pkey`, 0.04 ms |
| 3 | status lookup **with the page**: probe Index Only Scan on the `v_text` index, 20,001 entries; planning 14.0 to 15.0 ms (10,009 parameters); execution 10.8 to 11.8 ms; wasted | **probe only**: two InitPlans, both with no read condition. One counts status entries: Index Only Scan on the `v_text` index, `Limit` 20,001, about 6 ms. The other counts scope entries: Index Only Scan on `record_index_v2_p00_..._v_id_record__idx`, `v_id = ANY('{...10,000 ids...}')` from **one** array parameter, 20,001 rows, about 7 ms. 9 parameters; planning 5.5 to 5.9 ms; execution 14.6 to 14.9 ms (one late page 27.9 ms). Both counts exceed `lookupMax`, so no lookup |
| 4 | walk1 at 2,000 with the page: planning 15 to 16.5 ms, execution 23.5 to 30.9 ms; too few rows; wasted | (none: no walk at the first size) |
| 5 | walk2 at 20,000 (see the nodes below): planning 14.5 to 16.9 ms, execution 243 to 258 ms | the stream walk at 20,000 (statement 4 of 4; nodes below): planning 24.7 to 40.4 ms, execution 56.4 to 65.3 ms |

Node by node, walk2 before against the stream walk after (orgUnits, page 1):

- **`plan_head`**: Index Only Scan Backward on the `v_date` index, 20,000 rows, about 6 ms, before and after.
- **`plan_bound`**: Aggregate over `plan_head`, before and after.
- **Candidate count.** Before: `plan_cand`, a materialized Limit over an Index Only Scan, 20,876 rows. After: `plan_count`, an Aggregate over the same Index Only Scan, 20,876 rows, 7.3 ms (488 buffers). The count only feeds the spread check (`plan_cands < 80,001`).
- **The candidate test** (most of the time).
  - Before: HashAggregate of 20,876 candidate ids, then a nested loop of 20,876 primary-key probes into `records_v2_p00`, about 0.010 ms each, 234 ms, 56,114 hit + 27,390 read buffers. Only 254 rows passed.
  - After: `plan_stream`, an Index Only Scan Backward on the `v_date` index with `Filter: (SubPlan 57)`. The SubPlan is a primary-key Index Scan on `records_v2_p00` with the whole page filter and read condition. It ran **5,603 loops** (`Rows Removed by Filter: 5545`, 58 kept), at 0.007 ms each. It stopped at 57 rows (51 + ties): 40.3 ms, 22,536 hit + 3 read buffers.
  - Late page: 4,908 loops, 38.3 ms.
- **Page rows**: HashAggregate of the 57 ids, then a primary-key nested loop with the whole filter and read condition again, then Sort, Limit 51 and the outer row fetch. That is 57 + 51 probes, about 1 ms. Before it was the same nodes over 20,876 ids.
- **Total execution of the page statement**: 255.6 ms before, 62.1 ms after. Total buffers: 56,890 hit + 27,773 read before, 23,923 hit + 3 read after.
- **Planning** is higher on the page statement after (27 ms against 16 ms): the read condition's text now appears twice (in the `exists` test and in the page), still bound once.
- **Planning per list**: about 33 ms against about 47 ms before, because two of the three statements with 10,009 parameters are gone.

## Deviations

- **The walk of a scoped read is a new statement form** (`streamWalkStatement`), not the semi-join TPERFS02a suggested in its item 1. I measured that suggestion on the K3 data:
  - The unit test per candidate needs the entry's `v_id`, and the index table's primary key `(tenant, type, record, field)` does not hold it. Each test is an index probe plus a heap fetch of the index table, 0.010 ms warm (0.6 ms cold), as costly as the record probe it saves.
  - Testing `v_id = any(<10,000 ids>) and record_id = x` on the `v_id` index takes one descent per id.
  - A hash join against the scope's entries reads all 520,611 of them (160 ms or more).
  - So the scope cannot make K3's walk cheaper. K3's scope admits 26 % of the records, and only a smaller share is ever a lookup.
  - What K3 needed was to stop testing candidates at the page. The stream does that: 5,603 record probes instead of 20,876, and no walk at the first size.
  - The new form runs only for scoped reads, so rule 3 holds. Recorded in `docs/DECISIONS.md`.
- **TPERFS02a items 3 and 4, partly.** The read condition still binds one parameter per id (rule 7: compile unchanged). It is now sent in one statement per list instead of three. The check pass no longer builds it.
- **The scoped lookup is capped at the probe's count, not `lookupMax`.** Without the cap the planner expects 20,001 candidates and reads the record part sequentially. A change between the probe and the lookup can only make it fall through; it cannot change rows.
- **The plan test proves the index path by EXPLAIN, not by records read.**
  - The probe and the lookup statement must both name the `v_id` index. They must each read exactly the scope's 20 entries, with 6,000 records out of scope and again with 24,000.
  - At that size the planner rightly reads the record table part sequentially in the lookup's page step. This also happens for today's filter lookups, whose statement is unchanged.
  - Proving a bound on record rows would need a data set far over the 30 s budget.
  - This is the brief's first option ("EXPLAIN of its statement names the `v_id` index").
- **Guard behaviour under a scope.** A guarded list on a large type whose page a scoped lookup or stream walk finds runs no scan. So it gets no `INDEX_SUGGESTED` notice and no `FILTER_NOT_INDEXED`/`FILTER_INDEX_FILLING` refusal, as with a filter lookup today. When it scans, `planned`, `help` and the refusal come from the filter and the sort only. Recorded in `docs/DECISIONS.md`.
- **A scoped read whose field is flagged but not ready** sends one more statement than before: the state row of the scope's field is read with the filter's state rows (one statement in all; before there was none when the filter named no indexed field). Rows and plan are as before. A scope over a field that is not flagged sends exactly the statements of before (tested).
- **`TPERFS02b-explain-after.txt` was post-processed.** The harness clips statement text and plan lines at 2,000 characters, but not the `parameters:` line. The probe's parameter list holds the 10,000-id array, so four lines were 390 kB each and the file was 1.7 MB. After the command wrote the file, I cut those four lines to 2,000 characters with the harness's own marker (`… [N more characters]`). Nothing else was changed; the file is now 175 kB. The brief does not let this step change the harness for this.
- **Null literals.** `parseExpr` refuses a `null` value in an expression of version 1, so `scopeStepOf` takes only UUID texts. Anything else gives no candidates.

## Out of scope, as seen

`totals`, `search`, the counts, `get` and `getMany` were not touched. They still add `access.conditions` as before, so a scoped `totals` evaluates the read condition, with one parameter per id, on every row it scans. Not measured.

## Tests (packages/records/test/scope-index/)

- **`fixture.ts`**: the `orgUnit` test schema with `number`, `date` and `choice` flagged, a one-rule policy, `in` chunked as `expandRoleVars` does, state rows set by the migrator, and every page with and without `RECORD_INDEX=off`.
- **`agreement.test.ts`** (both storage settings): each case compares every page (ids, values, `nextCursor`, notice) with `RECORD_INDEX=off` and checks the counters. The cases are:
  - a scope alone;
  - a scope beside a filter lookup, both ways;
  - walk sorts with cursors: number asc, date desc (ties), two keys;
  - a walk with a sparse filter;
  - 450 and 10,000 ids (lookup and walk);
  - a scope and another condition;
  - two roles (or) and a via branch, which give the plan of before;
  - an empty scope (the checked form);
  - `eq` with a primary unit;
  - a hidden unit field;
  - a field not flagged, and one not ready;
  - unit changed, cleared or deleted between two reads;
  - a second tenant holding the same unit ids;
  - 20,000 ids in 100 chunks (`ACCESS_PARAMS_MAX`).
- **`plan.test.ts`**:
  - qualifying and non-qualifying conditions (16 refusals, `RECORD_INDEX=off` included);
  - the ids bound once as one `uuid[]` and never in the text, with every index subquery bound to tenant, type and field;
  - the parameter counts;
  - reads without such a scope send 2 or 3 statements as before (K3's `ne` condition, a filter lookup, an unflagged scope);
  - the EXPLAIN check described under Deviations.
- **`leak.test.ts`** (both storage settings), with the unit field hidden:
  - no page names it;
  - a guarded scan's notice names only the filter field;
  - the refusals (`FILTER_NOT_INDEXED`, `FILTER_INDEX_FILLING`) name only the filter field;
  - a filter or sort naming it gets the same error as an unknown field.

Skipped: none (no account or key needed; every live check ran).

Use existing code (rule 14): no search. This is the platform's own record store, as the brief says.

UI_DEFERRED: none (no screen built).
