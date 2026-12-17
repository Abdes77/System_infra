# Plan review of track T07D

No agent ran on Fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner", 9 December 2026):
the completeness and architecture critic, which the procedure gives to Fable, ran on Opus at high.
`node autobuild/ab.mjs validate` reports 0 errors after both rounds and one warning, answered at
the end.

## Round 1

Three read-only critics in parallel, each on Opus at `high`: completeness and architecture (in
place of Fable), step design, and model, effort and cost. 42 findings, 13 of them MUST; every
finding was applied, none declined. The plan went from 17 to 20 steps.

### Completeness and architecture (C1 to C15)

| Id | Level | Finding | Result |
| --- | --- | --- | --- |
| C1 | MUST | `system-importers.test.ts` pins the allow-list at six entries | T07DS07 also changes that frozen test (expected list, "six" to "seven"), own record line and review; excluded from every step's frozen-diff check; `- T07D plan:` line on the deviation from Q7.75 |
| C2 | MUST | `formula_hash` misses upstream changes | `formulaHash` covers the transitive chain (T07DS01); chain test in T07DS01 and T07DS08 |
| C3 | MUST | Values written outside create and update do not propagate | `clear` delete rule and `fillNumbers` call `computeStored` (T07DS05); job values recompute the record's save fields (T07DS10a); `formula.values.changed` emitted by `writeComputed` and taken by `formula.recompute` (T07DS10b); cross-type cycles are `formula_cycle` (T07DS01) |
| C4 | MUST | The record of a job field is not computed on its own create or repoint | `formula.recompute` recomputes the event's own record (T07DS10b), tested |
| C5 | MUST | The second plan cache key ignores most of the schema | Key is the sha256 of the canonical whole `SchemaView`; three tests |
| C6 | SHOULD | `publish-check.ts` builds policies itself | `effectivePolicy` applied there (T07DS03), test, reviewer list of T07DS15 |
| C7 | SHOULD | permissions.md §4.1, §4.2 and records.md §3.5 contradicted | Sentences appended in T07DS03, T07DS05, T07DS06 with record lines; `create.when` tests |
| C8 | SHOULD | `fieldReady` cache wrong after A-B-A | Generation in the key; A-B-A test |
| C9 | SHOULD | `FieldNotReadyError` mapped in one place | `ValidationError` subclass (defined in `computed.ts`, since `contract.ts` reaches the browser); tests via list, totals, CSV export |
| C10 | SHOULD | Recalc slice can overwrite a concurrent save | Rows read `for update` in the slice's change; interleaving test |
| C11 | SHOULD | `unique` on computed, `indexed` on read fields | `invalid_setting` (T07DS01) |
| C12 | SHOULD | `formulas.check` needs a single-formula mode helper | `formulaMode` exported by T07DS01, used by T07DS12 (checked) |
| C13 | SHOULD | Dot-path targets missed while the index fills | Targets through `tenant.record_links`; test with an unready index |
| C14 | SHOULD | Missing dependencies | T07DS11 on T07DS06, T07DS07; T07DS04 on T07DS03 |
| C15 | SHOULD | Q7.55 as written | 1,000 `createRecordStore` plus `create` test in T07DS05 |

### Step design (S1 to S15)

| Id | Level | Finding | Result |
| --- | --- | --- | --- |
| S1 | MUST | Job tests not run by `test:legacy` | `packages/server/test/background/records-formula-*.test.ts` with both storage settings |
| S2 | MUST | K1 thresholds need steps outside `depends_on` | Thresholds follow each step's own dependency chain |
| S3 | MUST | Time limits first enforced at acceptance | T07DS15 runs the strict acceptance of verify and K1/K2 (verify at most 900 s); 100,000-row case in `formulas.slow.test.ts` with `ERP_SLOW_TESTS=1` |
| S4 | MUST | Pattern parser location | `packages/records/src/model/pattern.ts` (no `@erp/db`); `pnpm bundle:report` in T07DS11 |
| S5 | SHOULD | Dependencies on T07DS02 | Added to T07DS08 and T07DS14 (T07DS10a/b through T07DS08) |
| S7 | SHOULD | Name the loader seam | `systemReader(ctx, tx)`: the store's read functions under `systemPolicy()` on the write's own transaction; no second connection |
| S8 | SHOULD | T07DS10 too big | Split into T07DS10a and T07DS10b, both opus high with an independent opus high review |
| S9 | SHOULD | T07DS15 too big | Speed targets and K4 moved to T07DS14a |
| S10 | SHOULD | No integrate step | T07DS12a after the procedures |
| S11 | SHOULD | KD log checks not step-specific | Grep for the step id in the KPI_LOG row (`KD_STEP`) |
| S13 | SHOULD | Protect T07B's tests and T03's numbering tests | Done (numbering from T07DS05 on) |
| S14 | SHOULD | Each step its own §6.8/§6.9 sentence | T07DS05, T07DS06, T07DS07 each with record line |
| S15 | SHOULD | `meta.ts` path, grant check | Path fixed; contract metas checked at runtime with `tsx` (grant, feature, effect) instead of a grep count, which a shared meta object would defeat |

### Model, effort and cost (M1 to M12)

| Id | Level | Finding | Result |
| --- | --- | --- | --- |
| M1 | MUST | T07DS06 review | opus high, independent review (permissions) |
| M2 | MUST | T07DS11 | builder and review opus high |
| M3 | SHOULD | T07DS14 review | opus high |
| M4 | SHOULD | T07DS16 | sonnet medium, no review |
| M5 | SHOULD | No cost without formulas; e2e seconds | Test in T07DS14a; T07DS16 reports e2e seconds |
| M6 | SHOULD | Verify under about 900 s | Check in T07DS15 |
| M7 | SHOULD | T07DS13 | sonnet high, opus medium review |
| M10 | SHOULD | T07DS17 | `skip_verify`, `pnpm check` and the contract table test |
| M11 | SHOULD | Timeouts | `test:legacy`, `kpi:k1`, `kpi:k2` 600 s; targeted tests about 900 s |
| M12 | SHOULD | `max_attempts` | 3 |

## Round 2 (final)

One read-only critic on Opus at `high`. 7 findings, 1 MUST; all applied.

| Id | Level | Finding | Result |
| --- | --- | --- | --- |
| 1 | MUST | T07DS15 depended on T07DS13 and T07DS14a, which it does not need; a missed KD target was "reported, not hidden" while its check fails | T07DS13 and T07DS14a moved from T07DS15's to T07DS16's `depends_on`; T07DS14a: a target still missed after one repair means both readings and `STATUS: BLOCKED` |
| 2 | SHOULD | T07DS15 should enforce `test:legacy`'s limit and be able to shrink earlier tests' data | `pnpm accept:run --only verify,test:legacy,kpi:k1,kpi:k2 --strict`; the test files of T07DS01 to T07DS14a are unprotected there (T07B's and frozen ones stay protected), only data sizes and fixtures may change; reviewer checks no assertion was removed or loosened |
| 3 | SHOULD | T07DS12a report check too strict | `grep -qE '^(#+ *)?Plan changes needed:?'`, stated in the brief |
| 4 | SHOULD | `test:legacy` in T07DS14 and T07DS14a | Added (600 s) |
| 5 | SHOULD | "No cost without formulas" not measurable as written | No statement on the three new tables, no `plansOf` or parse call, and per-operation statement counts for get/list/create/update equal to the counts measured at the plan commit in a `git worktree`, cited in the test and the report |
| 6 | SHOULD | T07DS14a review | opus high; reviewer checks cache keys cannot answer another tenant or schema and no query lost its tenant scope (no FABLE_OWED line: the outline never gave it to Fable) |
| 7 | SHOULD | Stale step reference | T07DS08 names T07DS14a for KD2 |

## Warning answered

- "The last step should be kind accept": T07DS17 keeps kind `docs` as the spec's step outline gives
  it; T07DS16 is the acceptance step and every KPI is measured there.

## Plan as reviewed

20 steps: T07DS01 to T07DS09, T07DS10a, T07DS10b, T07DS11, T07DS12, T07DS12a, T07DS13, T07DS14,
T07DS14a, T07DS15, T07DS16, T07DS17. Builders: opus high 15, opus medium 2 (T07DS06, T07DS14),
sonnet high 1 (T07DS13), sonnet medium 2 (T07DS16, T07DS17). `models` lists haiku, sonnet and opus
only, so no retry or rescue reaches Fable; the eight reviews the outline gave to Fable run on Opus
at high and are listed in `autobuild/FABLE_OWED.md`.
