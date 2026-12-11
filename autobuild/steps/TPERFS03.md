# TPERFS03 · Independent review of the scoped-read change (permissions), by an agent that did not see the work

## Outcome

TPERFS02b changed how `list` finds its page when a role's read condition is a scope over an
indexed `orgUnit` field ("my units", "my units and below"): candidates now come from the record
index. TPERFS02a built the benchmark that proves the speed. `docs/REQUIREMENTS.md` section 12
requires that a change to permissions is reviewed by an agent that did not see the work; you are
that agent. When you are done, no read returns a row or a field it did not return before, no
read loses a row it returned before, and nothing about a hidden field or another tenant shows,
each way closed with a test; or you found no way and the report says what you tried. Judge from
this brief, the diff and the code, not from the step reports.

**Find the work.** `git log --format='%H %s' --grep='^TPERFS02'` lists the commits of TPERFS02a
and TPERFS02b. Read each diff (`git show <sha>`), then the files it touched.

**Answer each item in the report as a line `Item <n>: tried how, result, the test that holds it`.**

1. **Candidates are never too few.** Candidates may come only from a part the whole read rule
   implies: no `via` branch on the rule; the part is the root of `when` or a top-level `and`
   part; `in` or `eq` of one `orgUnit` field of the type against constants, or an `or` of such
   `in` nodes on the same field. Try the shapes that must give none: two roles (a scope `or`
   another condition), a rule with `via`, `not`, a scope nested under `or`, `in` over two
   different fields in one `or`, a field on the right side, `ne`, a field of another type, a
   variable left in the list, a refused condition. Break the rule locally (take candidates from
   a part under `or`), see a test of `packages/records/test/scope-index` fail, and put it back;
   if none fails, add the test (in `packages/records/test/scope-index-review/`).
2. **The id list.** Null and repeated ids, more than 200 ids (the chunks of
   `expandRoleVars`), 10,000 ids, an empty list, an id that is no unit of the tenant, an id of
   another tenant's unit: the candidates and the rows are those of `RECORD_INDEX=off`.
3. **Every row still passes the whole read condition, the filter and row-level security** in the
   page statement itself; the index never decides alone. No statement reads the record table or
   the index table without the tenant, and no id of a candidate leaves the database.
4. **Readiness.** The state row is read in the transaction that runs the statement; a field that
   is not flagged, not ready or being filled gives no candidates; both layouts (`indexTableOf()`)
   and both storage settings; a record changed, cleared or deleted after the index was read.
5. **Hidden fields and messages.** With the unit field hidden from the caller: rows, notices
   (`INDEX_SUGGESTED`), refusals (`FILTER_NOT_INDEXED`, `FILTER_INDEX_FILLING`, `QUERY_TOO_SLOW`)
   and errors never name it or tell that a scope exists; `suggestIndex` and the guard work from
   the filter and the sort only.
6. **Writes and the other readers.** `create`, `update`, `remove` (`holdsOn`), `get`, `getMany`,
   `totals`, `search`, counts, history and related records are unchanged, or changed with the
   same proof.
7. **Condition SQL**, if `compile.ts` or `condition.ts` changed: records.md §4.7 (every literal
   its own parameter, same order, never in the text), `ACCESS_PARAMS_MAX` counted as before,
   null entries, money, `hasAny` and `hasAll` untouched, the three limits of
   `via-bound-plan.test.ts` not raised, and the meaning of `in` the same in `evaluate` and in SQL
   (`expr-cases.json`). The unit ids are bound once, as one array parameter, never as a second
   copy of the read condition's parameters; a read under the largest scope `ACCESS_PARAMS_MAX`
   allows still runs (PostgreSQL takes at most 65,535 parameters).
8. **Statement counts.** A read without such a scope sends the statements it sent before
   (`org-unit-field/statements.test.ts`, `packages/server/test/request-path/access-attributes.test.ts`).
9. **The benchmark is honest** (`tools/perf/k3-scoped.ts`, `tools/kpi/k3.mjs`): the unit field
   really is of type `orgUnit`, flagged and ready with one entry per record that has a value; the
   pages are compared with `RECORD_INDEX=off`; `pass` needs every size of both scopes; K3's own
   definition (`tools/perf/model.ts`, `k3-run.ts`, `seed.ts`, `k3-ready.mjs`) is untouched.
10. **K1 and K2 did not shrink**: the case counts in the K1 and K2 details of
    `autobuild/kpi.json` are not lower than at the plan commit
    (`git show $(git log --reverse --format=%H --grep='^autobuild: plan for erp-final-TPERF' | head -1):autobuild/kpi.json`).
11. **A migration**, if one was added: additive, concurrent, numbered 0260 to 0299 and held by no
    other branch, with the `- TPERFS02b:` line that names rule 1 of `autobuild/CHAIN.md`, no table.
12. Anything else the diff opens.

**Repair** each real problem with a test that fails before your fix; new tests go into
`packages/records/test/scope-index-review/` (the folder `scope-index` of TPERFS02b is protected,
so its tests stay as they are). Keep every passing test as it is. If a repair would need a frozen
contract file, a protected test or `packages/permissions/src`, do not change it: write it as a
high finding with what should change. **A high finding you did not repair means
`STATUS: BLOCKED`**: the track must not finish with it open.

**The `Findings:` line** holds one entry per finding, each ending with a tag of its severity and
state: `[high fixed]`, `[high open]`, `[medium fixed]`, `[medium open]`, `[low fixed]` or
`[low open]` (for example `Findings: a scope under or gave candidates, scope-index-review/or.test.ts,
fixed in index-plan.ts [high fixed]; …`), or exactly `Findings: none`. TPERFS06 reads the tags.

Builder rule 14 of `autobuild/RULES.md` does not come into play (platform-specific code).

## Read

- `autobuild/steps/TPERFS02b.md` (its rules 1 to 8), `autobuild/steps/TPERFS02a.md`,
  `autobuild/SPEC.md` (QPERF.2); the diffs of the TPERFS02 commits
- `docs/design/part-12.md` 2.6, 2.7, 2.9, 2.10 and 5.4 (the T12C lines);
  `docs/contracts/permissions.md` §3, `docs/contracts/records.md` §4.7 (read only)
- `packages/records/src/store/index-plan.ts`, `list.ts`, `get.ts`, `condition.ts`;
  `packages/permissions/src/vars.ts`
- Read `autobuild/reports/TPERFS02a.md` and `TPERFS02b.md` only at the end, after your own
  findings, to compare.

## Owns

- The files TPERFS02a and TPERFS02b changed, for repairs only (their tests stay as they are);
  new test files under `packages/records/test/scope-index-review/` and
  `packages/server/test/isolation/`
- `docs/DECISIONS.md`: lines `- TPERFS03: …` at the end, one per repair
- `autobuild/reports/TPERFS03.md`: the lines `Item 1:` to `Item 12:`, a line starting
  `Findings:` (one entry per finding: what, severity high, medium or low, the test, the fix or
  why none) and a line starting `Changed sensitive files:` (every file you changed under
  `packages/records/src`, or `none`). Your own repairs are reviewed after you by a second
  reviewer, which reads that line.

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json` (frozen contract files, the
  tests that say what a scope means and TPERFS02b's `packages/records/test/scope-index`,
  `packages/permissions/src`, the K3 definition, `apps/`, `e2e/`, `templates/`).

## Interfaces

- Consumes: `pnpm kpi:k3 --scoped --gate` and `docs/acceptance/k3-scoped.json` (TPERFS02a).
- Provides: `autobuild/reports/TPERFS03.md` for TPERFS06, TPERFS07 and the chain session. The
  owner's rule of 9 December 2026 puts this review on Opus; TPERFS07 writes the line for the
  later Fable look into `autobuild/FABLE_OWED.md`.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/records/test/scope-index packages/records/test/org-unit-field packages/records/test/via packages/records/test/index-plan.test.ts packages/records/test/index-plan-choice.test.ts packages/records/test/index-plan-statements.test.ts packages/permissions/test/matrix/scopes.test.ts packages/permissions/test/harden-scopes.test.ts packages/server/test/request-path/access-attributes.test.ts`
  passes (the filter `scope-index` takes `scope-index-review` too; at least 16 tests of
  `scope-index`, none skipped), the protected files unchanged; `pnpm test:legacy` and
  `pnpm test:contract packages/records/test/contract packages/permissions/test/contract` pass.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0.
- `K3_STEP=TPERFS03 pnpm kpi:k3 --scoped --gate` exits 0, and `K3_STEP=TPERFS03 pnpm kpi:k3 --gate`
  exits 0 with `node tools/kpi/k3-ready.mjs` exit 0 before and after (each in the background;
  wait for it). The gate runs these again only when files under `packages`, `tools` or `apps`
  changed since the last commit.
- The report has `Item 1:` to `Item 12:`, `Findings:` (tagged as above, no `[high open]`) and
  `Changed sensitive files:`.
- Each repair has a test that failed before it and a `- TPERFS03:` line; `node tools/checks/frozen.mjs` exits 0.

## For the reviewer of this step

You judge only this step's own repairs (`git diff HEAD~1 -- packages tools`) and whether the line
`Changed sensitive files:` names every changed file under `packages/records/src`; the
scoped-read change itself was judged here. Write into `autobuild/reports/TPERFS03.review.md` a
line `Findings:` tagged exactly as above (or `Findings: none`).

## Out of scope

- Refactors for taste, new features, speed work beyond keeping the benchmark passing, any screen
  (builder rule 16), documents (TPERFS07).
