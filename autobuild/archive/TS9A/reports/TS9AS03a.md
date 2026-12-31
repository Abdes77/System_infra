STATUS: DONE

TS9AS03a is the rescue replacement of TS9AS03. I re-applied `autobuild/failed/TS9AS03.patch` with
`git apply --index` (it applied cleanly), then ran `git reset -q`. I checked the work against the
brief and found nothing to change. `autobuild/reports/TS9AS03.md` is left as it was.

## Done when

- `pnpm verify` exits 0 within 1000 s. I first ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`
  (it deleted 228 tenants, 0 failed). Then `pnpm verify` gave `Test Files 944 passed | 17 skipped (961)`,
  `Tests 33821 passed | 30 skipped`, `verify: pnpm test ok in 832.3 s`, `verify: ok in 832.4 s`, exit 0.
- `pnpm test packages/server/test/csv` passes: `Test Files 7 passed (7)`, `Tests 47 passed (47)`.
  This covers the 6 existing files, all unchanged, and the new `csv-reporting.test.ts`. The plan's
  `git diff --quiet HEAD -- <the six existing csv test files>` exits 0.
- `csv.ts` builds the export's store on `getTenantDb(..., { copy: 'reporting' })`, and the import still
  uses the request's store. Line 236 has `getTenantDb(own.tenantId, undefined, { copy: 'reporting' })`
  and line 238 has `createRecordStore({ ...storeDeps, db })`. Nothing after `importCsv:` (line 283)
  mentions the copy. I ran the plan's check, taken verbatim from `autobuild/plan.json` and run through
  a shell: exit 0.
- The `asOf` member is in the contract and optional: `exportCsv`'s output has `asOf: z.string().optional()`
  in `packages/api-contract/src/contract/records.ts`. This is covered by the same plan check, exit 0.
- The DECISIONS lines are present. The plan's check with the corrected quoting, run verbatim from
  `plan.json`, exits 0.
- The report has the UI_DEFERRED line (below).

## What was built (carried over from TS9AS03)

- `packages/server/src/procedures/csv.ts` (export only): the export builds a second store with
  `createRecordStore({ ...storeDeps, db })` on the reporting handle. The handle is wrapped by
  `trackingAsOf`, a `TenantDb` whose `read` keeps the earliest `tx.asOf` it sees. `fileNames` reads
  through the same wrapped handle. The output gains `asOf`. Paging, columns and `cellOf` are unchanged,
  and the import is unchanged.
- `packages/server/src/context.ts` and `middleware/context.ts`: `accessFor` builds the store's deps
  once as `storeDeps` (schema, policy, actor, actorOrgUnitId). The context exposes them as an optional
  `storeDeps` member.
- `packages/api-contract/src/contract/records.ts`: `asOf: z.string().optional()`.
- `packages/server/test/csv/csv-reporting.test.ts` (new, 7 cases):
  - the export through the copy is byte-for-byte the same, for the owner and for a member with a hidden
    field and a read condition;
  - `pg_stat_activity` shows the run's application name;
  - `asOf` is an ISO instant and not after the call;
  - when the probe's answer changes between pages, `asOf` is the earliest;
  - when the probe answers `lag` or `error`, the file is the same and `asOf` is present;
  - `importCsv` with the stand-in set creates and audits the rows.
- `docs/DECISIONS.md` gained the two lines the brief gives, plus one line on `storeDeps`, all made by
  TS9AS03.

Existing code searched and used (rules 14 and 15): this work is platform-specific (the record store
and the tenant handle), so I did not search for packages. I reused `createRecordStore`, the reporting
handle of `getTenantDb`, and the test seams of `@erp/db/testing`. The test helpers `crmWorkspace`,
`answer`, `DEAL` and `grantFeatures` are imported, not copied.

UI_DEFERRED line for the trunk's `autobuild/UI_DEFERRED.md`:
TS9A, TS9AS03: the CSV export dialog may show 'Data as of <asOf>' from `records.exportCsv`'s `asOf`

Deviations:
- The request store's deps are exposed as an optional context member, `storeDeps`, built in
  `accessFor` (recorded in `docs/DECISIONS.md`). It is optional so that contexts built elsewhere (staff,
  jobs, tests) need no change. The export throws a plain error if it is missing, which cannot happen
  for a tenant procedure.
- `asOf` falls back to the call's start time when no transaction reported a `tx.asOf`.

Skipped: none. The test database under its own application name stands in for the copy, so no live
account is needed.

Review owed: the independent review (section 12: records read on the copy under the caller's policy),
opus at high, and the Fable second look (`autobuild/FABLE_OWED.md`).
