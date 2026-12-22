# TS9MS03 review: scope fields and the plan (scopeFieldsOf, planRollups)

This is the independent section-12 review (`docs/REQUIREMENTS.md` section 12) that the brief asks for. I did not build this step.

## Problems found

1. **Low (test honesty, comment only).** In `packages/records/test/rollup/plan.test.ts`, the comment of the case "two groups that end with one hash give one definition" says that two groups end on one hash. In fact the second shape already joins the first group in step 3. I worked through the builder's DECISIONS claim and it holds: a later group starts only when its first shape does not fit the earlier group. Both groups only grow, so if their final definitions were equal, that final set would hold the union that did not fit, which breaks the 4-dim and 10-measure limits. Adding scope dims later does not change this. So the step-5 merge cannot be reached and stays only as a guard. **Change:** I corrected the comment to say so. The assertions are unchanged.

No correctness or security problems found.

## Section-12 examination (design 5.2)

- **Cannot widen a scope.** `scopeFieldsOf` and `planRollups` produce only the definitions to store: dims, measures, date field and grain. Neither one is read by the answer path. Every answer still goes through `matchRollup` with the caller's own read condition. A wrong plan can only make the live path answer, or give advice `scope`. It never admits a record.
- **`scopeFieldsOf` gives fields only for a mappable rule:**
  - `allow !== true` (absent, `false`, a non-boolean such as the string `'true'`) gives `'unmappable'`.
  - Any `via` key with a value other than `undefined` gives `'unmappable'`. That covers `null` and `[]`, which permissions.md §1.3 also treats as malformed (the role gets nothing).
  - `when` goes through `parseExpr`, so a raw role variable or a malformed or null `when` gives `'unmappable'`. Only `ExprError` is caught; any other error is rethrown.
  - `toConstraints` returns null, or there is a set on `id` or on a non-`groupable` type (for example `dateTime`, `createdAt`): `'unmappable'`.
  - Range fields are left out.
  - The placeholders match §1.5: `user.id`, a whole-hour `now`, `today` as its UTC date, no `page` or `vars`.
- **Staff rollups are never unneeded.** `unneeded` only takes `source === 'plan'` rollups in `building` or `live`. Staff rollups appear only in `keep`, when their hash is planned.
- **Order independence:**
  - Types are de-duplicated by canonical order.
  - Shapes are sorted by number of dims, then by `canonicalJson`.
  - Scope fields are sorted by count, then by id.
  - Candidates are ranked by shape count, then by the `canonicalJson` of the definition.
  - `keep` and `unneeded` are sorted.
  - The determinism suite shuffles 60 times, dims and measures inside each shape included.
- **Step 7 against the unique index on active `def_hash` (design 3.1).** The plan never puts in `create` a hash that an active rollup has. It does create again over `failed` and `disabled/unused`. It never does over `disabled` with reason `no_saving` or `staff`. Taking those definitions out before the limits of step 5 is recorded in DECISIONS.
- **Scope.** Reuse is as the brief asks: `toConstraints`, `fieldTypeIn`, `defHash`, `canonicalJson`, `FIELD_TYPES`, the constants. There is no second reduction, hash or canonical form. `types.ts`, `constraints.ts`, `constants.ts` and `match.ts` are unchanged, and so are the TS9MS01/02/08 tests and `gen.ts`. No frozen contract file changed (`packages/*/test/contract/**` and `docs/contracts/**` are untouched). Nothing was copied, so `THIRD_PARTY.md` needs no row. The DECISIONS lines are appended at the end.
- **Tests.** Every case the brief lists is there and asserts real outcomes.

## Commands run

- `pg_ctlcluster 16 main start`: the cluster was already running.
- `pnpm test packages/records/test/rollup`: 6 files and 381 tests passed (`MATCH: … 0 differences`).
- The esbuild browser bundle command of TS9MS01's brief: exit 0.
- `pnpm verify` after the change, run in full: 894 files and 32795 tests passed (17 files and 30 tests skipped), `verify: ok in 822.9 s`, exit 0.
