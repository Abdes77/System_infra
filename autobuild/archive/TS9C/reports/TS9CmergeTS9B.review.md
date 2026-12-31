VERDICT: no must findings

Independent review of the merge commit `bf96a2c45` (first parent `b8f636923`, track TS9C; second parent `b069e2035`, main with TS9B). Done by reading and with git only, on Fable 5.2, by an agent that did not see the work. No test, no database command and no check was run (a full `pnpm verify` was running in the tree). No file was changed but this report.

## Findings

### MUST

None.

### SHOULD

1. **No test pins the export policy on the second build, or on a read that really ran on the copy.** `packages/server/src/reports/export.ts:208` (`return build(exporting.store)`) and `:198` (`exportAccess(copy.db, found.access, actor).store`).
   - A copy store built with the read policy is caught, because the first build always reads through the store of the reporting handle, also when no copy is configured (its reads then run on the database itself): `packages/server/test/reports/export-action.test.ts:123` ("leaves records out of the rows and the figures that are read but not exportable"), `:135`, `:141`, and `packages/server/test/permissions/harden-t12d.test.ts:864-876` would fail.
   - The second build is reached only after the copy says "still being prepared" while a read began on the copy. The only cases that reach it (`export-reporting.test.ts:487-505`, "copy-preparing") run as the admin, whose role has no `export` rule. Concrete failure: someone changes line 208 back to `build(found.store)` (TS9C's own line before the merge); a person who reads every deal and may export only the won ones then gets all deals in the rows and figures whenever the copy is still preparing a field, and every test stays green.
   - No case with an `export` rule has `tx.source === 'reporting'` either (`export-reporting.test.ts`, `isolation/reports-copy.test.ts` and `export.replica.test.ts` name no `actions`).
   - Proposed test, in `packages/server/test/reports/export-reporting.test.ts` inside `describe.each(FORMATS)`. Add the role to the objects of `exportWorkspace([...])`:

     ```ts
     /** Reads every deal; exports the won ones only. */
     const EXPORT_WON_ROLE = newId();
     const exportWonRole = {
       id: EXPORT_WON_ROLE, kind: 'role', key: 'x_report_export_won', rev: 1,
       body: {
         name: { en: 'Exports won' }, grants: {},
         rules: { [DEAL]: {
           read: { allow: true },
           actions: { export: { allow: true, when: {
             v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } },
           } } },
         } },
       },
     } as ConfigObject;

     it.each([
       ['read on the copy', null],
       ['built again on the database itself after the copy says "still being prepared"',
         { by: 'copy', reads: ['list'], how: 'field' }],
     ] as const)(
       'copy-export: a record the person reads but may not export is in no row and no figure, %s',
       async (_what, refuse) => {
         const userId = ws.members.viewer.userId;
         await setUserRoles(ws.db, seedActor, userId, [EXPORT_WON_ROLE]);
         resetLoaderCaches();
         try {
           // Control: they read all three.
           const reader = await accessOf(ws, userId);
           const read = await reader.store.list({ typeId: DEAL, limit: 200 });
           expect(read.rows.map((r) => r.values[NAME])).toEqual(
             expect.arrayContaining([`${MARK} Alpha`, `${MARK} Beta`, `${MARK} Gamma`]),
           );
           withCopy();
           seam.refuse = refuse;
           const text = textOf(await exported(userId, { format, pageId: HIDDEN_PAGE }));
           expect(text).toContain(`${MARK} Beta`);
           expect(text).not.toContain(`${MARK} Alpha`);
           expect(text).not.toContain(`${MARK} Gamma`);
           // The figures: the sum of the two leads (1,234.50 + 555.00) is nowhere.
           expect(text).not.toContain(format === 'pdf' ? '1,789.50' : '1789.5');
           if (refuse) {
             expect(seam.own).toEqual(expect.arrayContaining(['list', 'totals']));
             expect(text).not.toContain(LINE);
           } else {
             expectAllOnCopy();
             expect(text).toContain(LINE);
           }
         } finally {
           await setUserRoles(ws.db, seedActor, userId, [ROLE_IDS.viewer]);
           resetLoaderCaches();
         }
       },
     );
     ```

     The first row fails if line 198 uses the read policy while the read runs on the copy; the second fails if line 208 does. One more case of the same shape belongs in `isolation/reports-copy.test.ts` (K1), which today has no person with an `export` rule.

2. **The reference file of TS9C's tests is still the read store.** `packages/server/test/reports/export-reporting.test.ts:1-4` (header) and `:251-269` (`todays`: `access: person.access, store: person.store`), `packages/server/test/isolation/reports-copy.test.ts:2`. After the merge an export is built under `exportAccess`. The comparisons hold only because no role of these files has an `export` rule; the day one does, `expectTheSame` and `expectOnlyTheLine` compare with the wrong file. `todays` should build with `exportAccess(ws.db, person.access, actor)` (its `store` and its `policy`), and the headers should say "export access".

3. **docs/HOWTO.md still tells a builder to do what the merge removed.** `docs/HOWTO.md:2093-2095` (step 2 of "Make a heavy read use the reporting copy"): "`createRecordStore({ ...storeDeps, db: copy.db })`. Never build the policy or the actor again." That is right for the CSV export, whose `list` names `action: 'export'` (`procedures/csv.ts:239-244`). `totals`, `get`, `getMany`, `labels` and `computed` take no action, so a file with figures built by step 2 holds records the person reads but may not export. The step should add: a file that is an export reads through `exportAccess(copy.db, access, actor)` (as `reports/export.ts`), or names `action: 'export'` on every list and reads nothing else. The same wording is in `docs/design/part-32.md:353-355` ("the person's store") and in docs/ARCHITECTURE.md (already noted for TS9CS12 by the TS9CS05a review).

4. **`autobuild/kpi.json` K1 is main's reading.** `autobuild/kpi.json:6` ("3831 cases") was measured without TS9C's `isolation/reports-copy.test.ts` (4 cases). Correct as a resolution (recorded in docs/DECISIONS.md), but the figure is stale for this tree until `kpi:k1` runs again at closing.

## What was checked

### 1. The resolution in export.ts and build.ts

- `export.ts` as merged, whole file; `git show --cc`; the difference to TS9C's own change is exactly: the copy store is `exportAccess(copy.db, found.access, actor).store` (was `createRecordStore({ ...found.access.storeDeps, db: copy.db })`), the second build is `build(exporting.store)` (was `build(found.store)`), one `actor` object for both, the header comment. `build.ts` as merged is the union of both sides (`dataAsOf` and `titleOfPage`, `pagesAsStored`), nothing else.
- Policy: both stores come from `exportAccess` (`print/access.ts:52-59`): `effectivePolicy(actionPolicy(access.policy, 'export'), schema)`; `actionPolicy` (`packages/permissions/src/policy.ts:584-597`) joins `read` with the `export` rule, keeps `hidden` and `readonly`, and allows no write. Both builds get `access.policy = exporting.policy` (`export.ts:180`), which the loader uses for `canRead`, hidden fields and formula planning (`print/load.ts:548-549, 615, 701`).
- Tenant: the copy handle is `getTenantDb(db.tenantId, undefined, { copy: 'reporting' })`; `recipientAccess` refuses a handle of another tenant. `trackingAsOf` spreads the handle, so `copy` stays (`readsCopy` sees it) and the wrapper is not in `contexts` of tenant-db.ts, so a write through it throws.
- Actor: `{ userId: row.userId, staffId: null, requestId }` for the store on the database and on the copy, the request id being the one `printAccess` got.
- Every record read of `buildPrint` (report root) goes through the `store` given: `get`, `list`, `totals`, `labels`, `evalOnRecords`, the row behind an image (`print/images.ts:79`). All six are wrapped by `noticingRefusal`. Reads outside the store: the output row, `tenant_runtime`, `listPeople`, main's `entityNames(input.db, …)` (ids only from rows and keys the store returned, on the database itself, the handle's tenant checked), images. None reads `access.store` or `storeDeps`.
- Dependencies lost against `storeDeps`: only `actorOrgUnitId`, which only a create reads (`store/write.ts:294`). A job's `storeDeps` has neither the totals memory nor `rollups` (`context.ts:268-292`, `fromRequest` is set by `withAccess` alone), so nothing else differs.
- `reporting-as-of.ts` is TS9C's file unchanged; main's tenant-db.ts still gives `tx.source` and `tx.asOf` on every run of a reporting handle (`tenant-db.ts:1068-1077`), and a run that `hosting.enter` refuses on the copy never calls `fn`, so `began`/`beganOnCopy` stay right.

### 2. Files merged without a conflict

- The automatic merge was recomputed (`git merge-tree --write-tree`, in a scratch object directory): the commit differs from it only in the six conflicted files. No other file was edited by hand.
- `procedures/csv.ts`: union of TS9C (helpers moved to `reporting-as-of.ts`) and main (`action: 'export'` on both `list` calls, `entityCodes`, imports). The imports TS9C removed (`FieldNotReadyError`, `QueryLimitError`) are used nowhere else in the file. The copy store is `{ ...storeDeps, db: copy.db }` and its only read is `list` with `action: 'export'`; `entityCodes` and `fileNames` read through the same tracked handle, ids from rows the store returned.
- `context.ts` (main only): a request's `storeDeps` may now hold `rollups: true` and `explainTotals`, and the totals memory. On a reporting handle none is used: `store/index.ts:56-60` (`deps.rollups === true && !readsCopy(ctx)`), `store/totals.ts:299-301` (no memory when `readsCopy`), `store/computed.ts:148-157, 189, 243, 282` (no kept readiness, states read in the transaction that reads the rows). `totalsWithRollups` has one caller (`store/index.ts:59`). So a CSV export of a tenant with `totals.rollups` on the copy never gets a stored figure, and a preview's `explainTotals` gives no advice there.
- `store/list.ts` with main's `actionAccess`: the narrowed access keeps its conditions through `withReadiness` and `accessIn` (both spread the access), also on a reporting handle. `store/actions.ts` keeps nothing between calls.
- main added no process-wide cache of record data to `packages/records/src/store` (only `tagsCache`, keyed by the schema's plans).
- `packages/db/src/reporting.ts`: unchanged by both sides. `tenant-db.ts`: main only; `getTenantDb(..., { copy })`, `copyRouteOf`, the single rerun and the refusal of writes read as before for TS9C's callers.
- `packages/print`: TS9C changed `report/*`, main `format.ts`; no shared line. "Figures as of" needs `computedAt`, which only stored totals set (`store/rollup/store-totals.ts:100-103`), so an export job's file has none until TS9CS05b.
- `print/locales/en.json`: both keys of both sides, valid JSON. `tools/db/replica.mjs`, `packages/db/test/reporting.replica.test.ts`: union; main's new case uses `caughtUp`, now imported from `replica-support.ts`.

### 3. Lost lines

- `git diff --name-status bf96a2c45^2 bf96a2c45`: only A and M, no deletion. For every file TS9C alone changed, the merged content is TS9C's. For `build.ts`, `csv.ts`, `en.json`, `HOWTO.md`, `as-person.test.ts` the lines the merge adds to main are exactly TS9C's own change.
- Conflicted documents, lines against main: `autobuild/FABLE_OWED.md` 565 to 577 (TS9C's 12), `autobuild/FINDINGS.md` 459 to 460 (TS9C's 1), `docs/DECISIONS.md` 11210 to 11218 (TS9C's 7 and the merge's own line); no line of main removed in any of the three. `autobuild/kpi.json`: main's K1 reading kept, TS9C's older one dropped (finding 4).
- `test/`, `docs/contracts/`, `tools/checks/`, `vitest.config.ts`, `package.json`, `.github/`: identical to main; TS9C had changed none of them. The frozen manifest and the suites are therefore main's. `node tools/checks/frozen.mjs` was not run.

### 4. Tests

See finding 1: the copy store with the read policy fails `export-action.test.ts:123, 135, 141` and `harden-t12d.test.ts:864-876`; the second build with the read policy fails nothing, and the test to add is given there.

## Not done

Nothing was run: no `pnpm verify`, typecheck, lint, check, test or KPI command. That the merged tree compiles and that TS9C's suites pass against main's code is for the `pnpm verify` running beside this review to show.
