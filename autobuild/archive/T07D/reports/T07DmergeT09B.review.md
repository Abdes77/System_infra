# Review: T07D merge of main (T09B, views), merge commit 5185be20

Independent review (docs/REQUIREMENTS.md section 12) by a separate Opus session that did not see
the work (18 December 2026). Parents: 2995a9f9 (track T07D: computed fields, formulas, rules,
defaults, number patterns, `effectivePolicy` hiding) and d7e5fb28 (main with track T09B: views).
The merged tree was read and run; nothing was changed in the working tree apart from this report.

## Verdict

**Approved. No MUST findings and nothing to fix.** No user can be given, through a view or a view
query, a field hidden from them, including a computed field over a hidden input or a number field
whose `autoNumber` names a hidden field. Both feature rules (`views.core` and `records.formulas`)
are applied in `featureIssue`. Neither side lost logic in the conflicts. The merged contract has
both sides' text, and the merge record line is correct.

## What was checked

### 1. Permissions: views and the store

- **`config.resolved`** (`packages/config/src/resolve.ts`): `resolveViews` keeps a view only when
  every field `viewFieldRefs` lists for it is a system field or one of the resolved `fields` of
  its type. Those `recordTypes` are built from `policy = effectivePolicy(built, schema)` whenever
  `hasFormulas(objects)` is true. That covers sort, columns, `groupBy`, `thenBy`, the fields of
  measures and the filter's operands.
  - **The `hasFormulas` shortcut is complete:** it triggers on everything
    `effectivePolicy`/`classify.ts` hides (`computed`, and `autoNumber.dateFieldId` and
    `perFieldId`). A stack without these gets the same policy either way.
  - **Filter operands of another type:** they are not in the view type's `shown` set, so such a
    view is dropped.
- **Every path that hands out views goes through `resolveConfig`:** the request path and its
  cache (`loader.ts` `resolvedFor`, keyed by features and held roles), the `pages`/`full`
  previews, preview as roles (`loadAccess` with `asRoles`), the staff context (empty stack) and
  the device boot (`AppRuntime` passes `config.views`). T09B added no server-side view path: its
  server diff is `builder.ts`, `testing.ts`, the api-contract config schema and
  `tenant-config.ts` only, and it did not touch `packages/records`.
- **The store path:**
  - **Expansion:** a view query is expanded in the browser (`packages/runtime/src/data/views.ts`)
    into an ordinary `records.list` or `records.totals` query: type, filter, sort, `groupBy` and
    measures.
  - **Policy:** `createRecordStore` applies `effectivePolicy(deps.policy, deps.schema)`
    (`packages/records/src/store/index.ts:20`). So filter, sort, grouping and measures over a
    hidden or computed-over-hidden field resolve as `unknown_field` in `list.ts` and `totals.ts`
    (through `readAccess` and `withReadiness`).
  - **Forged queries:** a query that names such a field, even one built by hand without a view,
    learns nothing.
  - **Existing coverage:** `packages/permissions/test/matrix/part-07d.test.ts` (filter, sort,
    totals and `groupBy` on a computed field over a hidden input) and the isolation and offline
    suites.

### 2. Feature gates (`packages/server/src/procedures/builder.ts`)

- **Order:** `featureIssue` judges every operation, in order, by theme, workflow, view
  (`!on(VIEWS_FEATURE) && touches(op, 'view')`) and then `formulaOff(op)`. It then runs the
  role_apps and access.rules `changes`.
- **Helpers:** main's shared `touches(op, kind)` helper replaced `touchesTheme` and
  `touchesWorkflow`. `isWorkflow` is still used by `workflowAllowed`. T07D's `liveObjects`,
  `patchedBody` and `addsFormula` are intact.
- **Caller:** `featureIssue` is called once, from `draftApply` (staff go through it via
  `tenantConfig.draftApply`).
- **Comment:** it holds both paragraphs and counts six rules, which is correct.

### 3. Lost behaviour

For every non-test file, I compared the changed lines of each side (merge base c6e12610 to the
parent) with the merge's changes against the other parent. Only the conflicted files differ:
`resolve.ts`, `RuntimeDataProvider.tsx`, `builder.ts`, `contract.test.ts` and
`contract-frozen.json`. Each was read:

- **`hooks.ts`:** `BlockRuntime` has `views?` and `formulas?`. `useRecords` and `useTotals` take
  view queries. `useView`, `useFormulaPlans` and `useComputed` are present.
- **`RuntimeDataProvider.tsx`:** `formulasAccess` keeps its own memo deps. The runtime memo
  depends on `views` and `formulasAccess`. The header names both.
- **`stack.ts`:** `stackIssues` runs T07D's formula and schema rules and T09B's `viewRules`.
  `conditionRefused` is shared by role conditions and view filters.
- **`resolve.ts`:** the `hasFormulas` shortcut means a stack without formulas never calls
  `toSchemaView` or `plansOf`. `resolveViews` is called against the effective `recordTypes`.
- **`testing.ts`:** excludes both `records.formulas` and `views.core`.
- **`api-contract`:** the schemas hold the view body, `resolvedViewSchema` and `views`, beside
  T07D's formula members.

### 4. `docs/contracts/configuration.md` and the merge record

- **Both sides intact:** the sorted changed-line sets of each side match the merge exactly. T07D
  changed §2.2, §2.3, §3.6, §4.2, §5.5 and §5.8; T09B changed §1.2, §2.11, §4.1 to §4.3, §5.11 and
  §7.3. Nothing was deleted.
- **Record line hashes:** the line `CONTRACT 2026-12-18 ... sha256: 435e7a0f... | merge of:
  6e60c476..., 3c567d84...` is correct:
  - 435e7a0f is the merged file;
  - 6e60c476 is the T07D parent's file;
  - 3c567d84 is main's file.
- **`frozen.mjs --reviewed`:** `node tools/checks/frozen.mjs --reviewed` exits 0.
- **DECISIONS.md:** both sides' lines are present. The merge added only the CONTRACT line and four
  `T07D merge of main (18 December 2026, T09B)` lines.

### 5. `packages/config/test/views-computed.test.ts`

- **Values:** it passes 9 of 9. It checks the view ids given to the clerk, that no hidden field
  id or computed or number field id appears anywhere in the clerk's resolved configuration, and
  that the administrator gets every view. It also checks that the role alone hides only price,
  date and region, so the guarantee comes from `effectivePolicy`.
- **Mutation:** with `resolve.ts` changed to `const policy = built;`, 7 of 9 fail. These are the
  six over-hidden cases (sort, column, filter, measure, grouping by a dated number, column and sort
  by a per-region number) and the "only the visible view" case. The file was then restored.
- **Nothing weakened:** no existing test or check was weakened in the merge.

### 6. The noted gap (read-mode computed fields in a view)

A view naming a field computed on read passes the §4.2 view checks. `withReadiness`
(`packages/records/src/store/computed.ts:239`) throws `unknown_field` for any id in
`readiness.read` before resolving it, so a list or totals query by that view fails. Nothing leaks:

- **Never given over hidden inputs:** a read-mode field over a hidden input is hidden by
  `effectivePolicy`, so a view naming it is never given.
- **No oracle:** a read-mode field over visible inputs reveals nothing. Its refusal is the same
  `unknown_field` a hidden field gets, so it cannot tell the two apart.

This is a usability gap only, as recorded in DECISIONS.

## Findings

- **MUST:** none.
- **SHOULD (not a leak; already recorded as noted):** a later reviewed step can add a builder
  check (a new `invalid_view` message, a change of configuration.md §4.2). It would refuse a view
  whose filter, sort, grouping or measures name a `read`-mode computed field, so the builder
  catches it rather than the block failing at use.

## Fixes

None. No code or test changed, so no DECISIONS line was added.

## Commands (exit codes)

| Command | Exit | Result |
| --- | --- | --- |
| `pg_ctlcluster 16 main start` | 0 | already running |
| `pnpm db:setup` | 0 | |
| `pnpm --filter @erp/config exec vitest run test/views-computed.test.ts` | 0 | 9 passed |
| the same, with `resolve.ts` mutated to `policy = built` (restored afterwards) | 1 | 7 of 9 failed, as expected |
| `pnpm --filter @erp/config exec vitest run` | 0 | 34 files, 1,163 tests |
| `pnpm exec vitest run` on 11 files[^suites] | 0 | 114 tests |
| `pnpm exec vitest run packages/blocks packages/runtime packages/permissions/test/matrix packages/api-contract` | 0 | 78 files, 5,638 tests |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 52 frozen files match and are reviewed |
| `pnpm typecheck` | 0 | |
| `pnpm lint` | 0 | |
| `pnpm check` | 0 | |
| `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` | 0 | 1,596 deleted |
| `pnpm verify` | 0 | 742.3 s; 951 files, 33,869 tests passed, 30 skipped |

[^suites]: Server: `builder-views`, `builder-formulas`, `config-views`, `preview-views`,
    `formulas-with-features`, `builder` and `number-pattern-access`. Server-admin:
    `views-staff`. Runtime: `views-provider`, `views` and `formulas`.

`pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` were not run: no code changed, so the task does not
call for them.
