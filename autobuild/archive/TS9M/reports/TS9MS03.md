STATUS: DONE

# TS9MS03 · Scope fields and the plan (scopeFieldsOf, planRollups)

Built `packages/records/src/rollup/plan.ts` (`scopeFieldsOf`, `planRollups`, types `PlanInput`,
`PlanResult`), exported from `packages/records/src/rollup/index.ts`, and tested in
`packages/records/test/rollup/plan.test.ts` (36 cases). Four lines added at the end of `docs/DECISIONS.md`.
`types.ts` is unchanged: `PlanRole`, `TotalsShape`, `ExistingRollup` and `PlannedRollup` already
existed.

## Done when

- `pg_ctlcluster 16 main start` ran first: `Cluster is already running.`
- `pnpm verify` exits 0: run in full (about 12 minutes on this machine) →
  `Test Files 894 passed | 17 skipped (911)`, `Tests 32795 passed | 30 skipped`,
  `verify: ok in 738.7 s`, `EXIT=0`.
- `pnpm test packages/records/test/rollup` passes, TS9MS01's and TS9MS02's tests unchanged →
  `Test Files 6 passed (6)`, `Tests 381 passed (381)` (plan.test.ts: 36 passed;
  `MATCH: 1791 plans, 42984 pairs, 0 differences`). No file of TS9MS01, TS9MS08 or TS9MS02 was
  edited (`constraints.ts`, `constants.ts`, `match.ts`, `gen.ts` and their tests untouched).
- The browser bundle command of TS9MS01's brief
  (`node -e "require('esbuild').buildSync({entryPoints:['packages/records/src/rollup/index.ts'],bundle:true,platform:'browser',format:'esm',write:false,logLevel:'error'})"`)
  → `bundle=0`.
- `scopeFieldsOf` never returns fields for a rule with `via`, `allow` not true, or a `when` that
  `toConstraints` does not reduce: cases in `plan.test.ts` › `scopeFieldsOf` ("a rule that reads
  nothing is unmappable", "a rule with via is unmappable, with or without when", "an unexpanded
  role variable …", "a page or vars variable …", "a when that toConstraints does not reduce …",
  "a malformed allow is never true", "a set on id or on a field that is not groupable …"); all pass.

Also checked: `pnpm exec biome check packages/records/src/rollup packages/records/test/rollup`
(no issue), `pnpm --filter @erp/records typecheck` (clean).

## What the tests cover (one case per step of design 2.17)

- Step 1: unplannable shapes, unknown type, 5 dims, 11 measures, a non-date or unknown date field
  skipped; a shape at the limits (4 dims, 10 measures) planned, repeated ids counted once.
- Step 2 (`scopeFieldsOf`): absent / `allow: false` / via (three forms) / own records (`ownerId`)
  / unexpanded `user.orgUnits` and `user.primaryOrgUnit` / expanded `in orgUnit [placeholder]`
  (gives `orgUnit`) / set on `id`, on `dateTime`, on `createdAt` / `page.x`, `vars.y` / range rule
  (gives `[]`, sets beside it kept) / sorted ids / `not`, `ne`, `contains`, `or` of two fields,
  field vs field, unknown field, malformed expressions.
- Step 3: merge order (dims count, then JSON, differs from input order), joining under 4 dims,
  under 10 measures (apart and together), types and date fields kept apart.
- Step 4: scope dims by number of roles then id, room-limited; unmappable roles ignored; scope
  field already a dim counted once; roles of another type ignored.
- Step 5: 8 per type with ranking and the JSON tie rule; identical shapes counted per occurrence;
  24 per tenant across four types (8/8/8/0); two groups ending with one hash give one definition.
- Step 6: grain `day` (date), `hour` (dateTime, `createdAt`, `updatedAt`), `none`; sorted dims and
  measures with the hash of the sorted definition.
- Step 7: keep (live, building, staff), create over `failed` and `disabled/unused`, never over
  `disabled/no_saving` or `disabled/staff`, unneeded only for `plan` rollups in building/live
  (staff never), stale stored hash → unneeded and recreated; keep and unneeded sorted.
- Determinism: 161 shapes, 12 roles, 4 types and generated existing rollups shuffled 60 times
  (fixed seeds, dims and measures inside shapes shuffled too) → deep-equal output; no two
  created definitions share a hash or an active rollup's hash; every `defHash` equals
  `defHash(def, type)`; the input is not changed.

## For the reviewer (section 12)

This step changes code that decides who may get a stored answer; the independent section-12
review the brief asks for has not been done by me (I built the work). Points to examine:
`scopeFieldsOf` returns fields only for `allow === true`, no `via`, and a `when` that
`parseExpr` accepts and `toConstraints` reduces with only sets on groupable non-`id` fields;
`planRollups` only chooses definitions to store, every answer still passes `matchRollup` with the
caller's own read condition; `source: 'staff'` rollups are never in `unneeded`; output is
independent of input order.

Deviations:
- A definition whose hash an existing `disabled` rollup has with reason `no_saving` or `staff` is
  removed before the limits of step 5 rather than after (the brief lists the diff after the
  limits), so the slot goes to the next definition instead of staying empty. Recorded in
  `docs/DECISIONS.md`.
- Step 1 also skips a shape whose date field is not a `date`/`dateTime` field of the type (no
  grain exists for it; the table's date check would refuse it) and counts repeated ids in a shape
  once; duplicate type ids take the first in canonical order (for order independence). Recorded.
- The step-5 merge of two groups with one `defHash` cannot be reached once dims and measures are
  sorted and unique (two groups of one type and date field that end equal would have been joined
  in step 3, since every set involved fits within the limits). The merge is kept as a guard; the
  test "two groups that end with one hash give one definition" shows a shape plus scope dims ending
  at the definition of another shape gives one definition counting both, and the determinism suite
  asserts hash uniqueness on generated input. Recorded.
- `scopeFieldsOf` runs `parseExpr` on `when` before `toConstraints`, so a raw role variable or a
  malformed condition is refused as the brief describes (`toConstraints` itself calls only
  `checkExpr`).

Skipped: none (no live check in this step).

Existing code (rules 14 and 15): platform-specific code, no search. Reused `toConstraints`,
`fieldTypeIn`, `defHash`, the TS9MS01 constants, `parseExpr`, `FIELD_TYPES` and `canonicalJson` of
`@erp/workflow`; no second reduction, hash or canonical form written.

UI deferred: none (no screen in this step).
