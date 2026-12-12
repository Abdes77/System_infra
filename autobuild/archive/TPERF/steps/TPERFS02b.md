# TPERFS02b · Scoped orgUnit reads are served through the record index

## Outcome

A list read by a role "my units" (`user.orgUnits`) or "my units and below"
(`user.orgUnitsBelow`) over an indexed, ready `orgUnit` field finds its page through the record
index, and meets the target at 10,000 units: `pnpm kpi:k3 --scoped --gate` passes (list p95 at
most 300 ms for both scopes at 13, 201, 2,000 and 10,000 unit ids over 2,000,000 records).
Every read returns exactly the rows and fields it returned before: the change is in how the page
is found, never in who may see what (QPERF.2 of `autobuild/SPEC.md`). Design part 12, section
2.6, promised this ("a scope over an indexed unit field is served by the index"); today the plan
of `list` reads only the query's filter, never the read condition.

This is a change to permission-scoped reads. TPERFS03, the next step, is its independent review
by an agent that did not see your work (`docs/REQUIREMENTS.md` section 12): write the report for
that reader.

**Start from the facts of TPERFS02a**: `autobuild/reports/TPERFS02a.md` ("Where the time goes",
"For TPERFS02b") and `autobuild/reports/TPERFS02a-explain-before.txt`. Read from the code, not
measured: after `expandRoleVars` a scope of more than 200 ids is an `or` of `in` nodes of at most
200 ids on the same field; each compiles to `field = any((select array[$a, …])::uuid[])`, which
PostgreSQL tests entry by entry for every row; the benchmark's scope admits about a quarter of
the records, more than a lookup takes (`lookupMax` 20,000), so its page is found by the walk
along the sort field, and every walked row is tested against the whole id list.

**The rules of the repair** (each is checked by TPERFS03):

1. Index entries only supply candidate ids. Every row still comes from the record table through
   the whole filter, the whole read condition (`access.conditions`), row-level security and the
   whole sort order. No part of the read condition is left out of the page statement.
2. Candidates taken from the read condition must hold every row the read rule admits. A part
   qualifies only when the whole rule implies it: the rule has no `via` branch, and the part is
   the root of its `when` or a top-level `and` part of it; it is `in` or `eq` of one `orgUnit`
   field of the type against constants only, or an `or` whose every argument is such an `in` on
   the same field (the chunks of design 2.7); the field is flagged `indexed`, the index keeps its
   type, and its state row is ready, read in the transaction that runs the statement. Anything
   else (an `or` with another role's condition, `not`, a field on the right, another field type)
   gives no candidates and is answered as today.
3. Only `orgUnit` fields. K3's own read condition (`ne` on a choice field) and every read without
   such a scope send exactly the statements they send today (the statement counts of
   `packages/records/test/org-unit-field/statements.test.ts` and
   `packages/server/test/request-path/access-attributes.test.ts` hold unchanged).
4. The ids reach the index part as values, never as SQL text, and every index subquery is bound
   to the tenant, the type and the field, as `entriesOf` does. The ids are bound **once**: the
   index part takes them as one array parameter (`$n::uuid[]`), never as a second copy of the
   read condition's parameters (a read condition may already bind `ACCESS_PARAMS_MAX`, 20,000,
   parameters, and PostgreSQL takes at most 65,535). An agreement test reads under the largest
   scope `ACCESS_PARAMS_MAX` allows.
5. Nothing about the read condition shows: no notice (`INDEX_SUGGESTED`) or refusal
   (`FILTER_NOT_INDEXED`, `FILTER_INDEX_FILLING`) names a field because the read condition names
   it; the guard and `suggestIndex` keep working from the filter and the sort only. A unit field
   hidden from the caller may serve as the candidate source, and stays hidden in every answer.
6. `RECORD_INDEX=off`, a field that is not flagged or not ready, both record layouts
   (`indexTableOf()`) and both storage settings behave as the rules above say; every call still
   counts exactly one of `lookup`, `walk1`, `walk2`, `scan`.
7. How a condition is compiled (`packages/records/src/sql/compile.ts`,
   `packages/records/src/store/condition.ts`) changes only if the plans show the target cannot be
   met otherwise. Then: records.md §4.7 holds (every literal its own parameter, in the same order,
   never in the text), `ACCESS_PARAMS_MAX` counts as before, the three limits of
   `packages/records/test/via/via-bound-plan.test.ts` are not raised (only its two assertions on
   the text `= any((select array[` may follow a new form), and the report has a line
   `Condition SQL changed:` that says what and why. `packages/permissions/src/vars.ts` is not changed.
8. No migration is expected (both index tables have `(tenant_id, type_id, field_id, v_id,
   record_id) where v_id is not null`). If the plans prove an index is missing: an additive
   migration `0260_…sql` in `packages/db/migrations/tenant/`, `create index concurrently` with
   `-- erp:no-transaction` on the first line, `pnpm db:migrate` and `pnpm check:migrations` pass,
   no new table (one would also have to be classified in the `TENANT_TABLES` manifest of
   `docs/design/part-38.md`), no online step. The number lies in part 2's block, against rule 1
   of `autobuild/CHAIN.md` ("Rules that keep parallel tracks from colliding"): this track is part
   0, but a file that needs the index tables of 0111 and 0252 must run after them. So first make
   sure that neither `main` nor a running track's branch holds it (read only; it changes no
   branch of yours):
   `for b in main $(node -e "console.log(require('./autobuild/tracks.json').tracks.filter((t)=>t.state==='running'&&t.branch).map((t)=>t.branch).join(' '))"); do git fetch -q origin $b 2>/dev/null && git ls-tree -r --name-only origin/$b -- packages/db/migrations | grep -E '/02(5[6-9]|[6-9][0-9])_'; done`
   (take the next number from 0260 to 0299 that no line names), and write a `- TPERFS02b:` line
   in `docs/DECISIONS.md` that names CHAIN rule 1, the number and why.

**Tests** (new files under `packages/records/test/scope-index/`, on both storage settings; the
existing tests named under "Do not change" stay as they are):

- Agreement: for each case the pages (every page, ids in order, fields) equal the same `list`
  with `RECORD_INDEX=off`: a scope alone; with a filter lookup on another indexed field; with a
  walk sort and cursors; more than 200 ids and 10,000 ids (padded with ids no record holds); a
  scope `and` another condition; two roles (scope `or` another role's condition); a role with a
  `via` branch beside the scope; an empty scope; `eq` with `user.primaryOrgUnit`; the unit field
  hidden; not flagged; not ready; a record whose unit is changed, cleared or deleted between two
  reads; a second tenant holding records with the same unit ids.
- The plan: a scoped read over a ready field counts `lookup` or a walk, not `scan`, where rule 2
  holds, and `scan` (or today's plan) where it does not; `EXPLAIN` of its statement names the
  `v_id` index of the index table, or the test bounds the rows read (a tenant with many records
  out of scope and few in scope reads a number of rows that does not grow with the records out
  of scope; size that data set to the time budget below).
- Leak: with the unit field hidden, no result, notice or error names it.
- **Time budget.** `pnpm verify` runs every test and is near its limit: each new test file adds at
  most 30 seconds to `pnpm test` (read the durations in the vitest output); write them into the
  report line `Test time:`.

Builder rule 14 of `autobuild/RULES.md`: this is the platform's own record store; no search.

## Read

- `autobuild/SPEC.md` (QPERF.2, QPERF.5); `docs/design/part-12.md` 2.6, 2.7, 2.9, 2.10;
  `docs/design/part-01.md` §2.3 (fork 5); `docs/contracts/records.md` §4.7 and the first §6.13
  (the guard on large lists), `docs/contracts/permissions.md` §3.2 to §3.5 (read only)
- `autobuild/reports/TPERFS02a.md`, `autobuild/reports/TPERFS02a-explain-before.txt`
- `packages/records/src/store/index-plan.ts`, `list.ts`, `get.ts` (`readAccessOrNull`),
  `condition.ts`, `index-entries.ts`, `guard.ts`; `packages/records/src/sql/compile.ts`
- `packages/permissions/src/vars.ts` (`expandRoleVars`), `policy.ts` (how `when` and `via` combine)
- `packages/records/test/index-plan.test.ts` and `org-unit-field/index.test.ts` (the test style)

## Owns

- `packages/records/src/store/**` and `packages/records/src/sql/compile.ts` (rule 7);
  `packages/records/test/scope-index/**`; `packages/records/test/via/via-bound-plan.test.ts`
  (rule 7 only); `packages/db/migrations/tenant/0260_*.sql` (rule 8 only)
- `tools/perf/k3-scoped.ts` and its test only where the harness must follow a renamed export
- `docs/acceptance/k3-scoped.json`, `docs/KPI_LOG.md`, `autobuild/kpi.json` (written by the commands)
- `autobuild/reports/TPERFS02b.md`, `autobuild/reports/TPERFS02b-explain-after.txt`;
  `docs/DECISIONS.md`: lines `- TPERFS02b: …` at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files; the
  tests that say what a scope means (`packages/permissions/test/matrix`,
  `packages/permissions/test/vars.test.ts`, `packages/permissions/test/harden-scopes.test.ts`,
  `packages/records/test/org-unit-field`, every file of `packages/records/test/via` except
  `via-bound-plan.test.ts` (rule 7), `packages/records/test/index-plan.test.ts`,
  `index-plan-choice.test.ts`, `index-plan-statements.test.ts`,
  `packages/server/test/request-path/access-attributes.test.ts`); `packages/permissions/src`; the
  K3 definition; `apps/`, `e2e/`, `templates/`. If a protected file contradicts the rules above, report
  `STATUS: BLOCKED` and say exactly where.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/records/test/scope-index` passes with at least 16 tests, none skipped (the
  gate counts them); `pnpm test packages/records/test/org-unit-field packages/records/test/via packages/records/test/index-plan.test.ts packages/records/test/index-plan-choice.test.ts packages/records/test/index-plan-statements.test.ts packages/permissions/test/matrix/scopes.test.ts packages/server/test/request-path/access-attributes.test.ts`,
  `pnpm test:legacy` and `pnpm test:contract packages/records/test/contract packages/permissions/test/contract`
  pass.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0.
- `K3_STEP=TPERFS02b pnpm kpi:k3 --scoped --gate` exits 0 (run it in the background and wait).
- `K3_STEP=TPERFS02b pnpm kpi:k3 --gate` exits 0, with `node tools/kpi/k3-ready.mjs` exit 0
  before and after: K3 itself still meets its target.
- `autobuild/reports/TPERFS02b-explain-after.txt` holds the plans after the repair
  (`pnpm exec tsx tools/perf/k3-scoped.ts --explain autobuild/reports/TPERFS02b-explain-after.txt`,
  plans only, no timed runs), and the report compares them with the plans before, node by node.
- The report has the lines `Candidates from the read condition:` (the exact rule the code
  applies), `Condition SQL changed:` (what, or `no`), `Migration:` (the file, or `none`) and
  `Changed sensitive files:` (every changed file under `packages/records/src`), and `Test time:`
  (each new test file at most 30 s).

## Out of scope

- `totals`, `search`, counts and single reads under a scope (not measured by QPERF.2): leave them
  as they are and say in the report what you saw. Role variables other than the two scopes.
- Any screen (builder rule 16), any browser test, documents (TPERFS07), the review (TPERFS03).
