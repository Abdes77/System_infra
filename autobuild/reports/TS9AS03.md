STATUS: BLOCKED

The step's work is complete and every "Done when" item of the brief holds (proof below). The step is
BLOCKED only because one check in `autobuild/plan.json` (step TS9AS03, frozen; I may not edit it) has
a shell-quoting defect and can never pass, whatever the repository holds.

## The defective check

```
bash -c 'grep -qF "TS9AS03: reuse existing record store" docs/DECISIONS.md || { ...; exit 1; }; grep -qF "TS9AS03: the export's asOf is the earliest tx.asOf" docs/DECISIONS.md || { echo "...: TS9AS03: the export's asOf is the earliest tx.asOf"; exit 1; }'
```

The apostrophe in `export's` closes the single-quoted `bash -c '...'` argument early. The script bash
receives ends inside an open `"`, so bash stops with exit 2:
`asOf: -c: line 1: unexpected EOF while looking for matching '"'`. This is a syntax error, so the
result does not depend on the files. Run from `/tmp`, where there is no `docs/DECISIONS.md` at all,
it gives the same exit 2 and the same message. I extracted the command verbatim from `plan.json` with
node and ran it through `spawnSync(cmd, { shell: true })`.

Fix for the plan (any one of these):
- grep for a fragment without the apostrophe, e.g. `grep -qF "asOf is the earliest tx.asOf of its transactions" docs/DECISIONS.md`, or
- write the apostrophe as `'\''` inside the single-quoted script (`the export'\''s asOf`), or
- grep for `"TS9AS03: the export.s asOf is the earliest tx.asOf"` with `grep -qE` instead of `-F`.

The lines the check looks for are in place: `docs/DECISIONS.md` lines 2940-2941 are exactly the two
lines the brief gives. A correctly quoted version of the same check passes:
`grep -qF "TS9AS03: reuse existing record store" docs/DECISIONS.md && grep -qF "TS9AS03: the export's asOf is the earliest tx.asOf" docs/DECISIONS.md` exit 0.

## Done when

- `pnpm verify` exits 0 within 1000 s: `pnpm verify` gave `Test Files 944 passed | 17 skipped (961)`,
  `verify: pnpm test ok in 870.0 s`, `verify: ok in 870.2 s`, exit 0. An earlier run in this attempt
  failed one unrelated test, `tools/tenant-restore/test/cli.test.ts` "capture needs the fake source".
  In that test pg_dump captures the whole `erp_test` while parallel suites drop their `pgboss_t_*`
  schemas; attempt 3 hit the same race in `server-admin/test/restore/source.test.ts`. Run alone, that
  file passes (`pnpm test tools/tenant-restore/test/cli.test.ts`: 23 passed), and the full re-run
  above passed.
- `pnpm test packages/server/test/csv` passes, with every existing case unchanged plus the new file:
  `Test Files 7 passed (7)`, `Tests 47 passed (47)`.
  `git diff --quiet HEAD -- packages/server/test/csv/csv.test.ts csv-attachments csv-dry-numbered csv-multi-reference csv-org-unit csv-record-index` exits 0.
- `csv.ts` builds the export's store on `getTenantDb(..., { copy: 'reporting' })`, and the import still
  uses the request's store. The plan's check
  (`grep -qE "copy: .reporting."` + `createRecordStore`, none after `importCsv:`, the optional `asOf`)
  exits 0.
- The `asOf` member is in the contract and optional: `packages/api-contract/src/contract/records.ts`
  has `asOf: z.string().optional()` in `exportCsv`'s output. Covered by the same plan check, exit 0.
- The report has the UI_DEFERRED line (below).

## What was built

- `packages/server/src/procedures/csv.ts` (export only): the export builds a second store with
  `createRecordStore({ ...storeDeps, db })`. `db` is the `getTenantDb(tenantId, undefined, { copy: 'reporting' })`
  handle wrapped by `trackingAsOf`. That `TenantDb` wrapper's `read(fn)` calls the reporting handle's
  `read` and keeps the earliest `tx.asOf` before `fn` runs. Paging, columns, `fileNames` and
  `cellOf` are unchanged. `fileNames` reads through the same wrapped handle. The output gains
  `asOf`: the earliest `tx.asOf`, or the call's start if no transaction reported one. The output is an
  ISO string. The import is unchanged and writes through the request's store.
- `packages/server/src/context.ts` / `packages/server/src/middleware/context.ts`: `accessFor` builds the
  store's deps once (schema, policy, actor, actorOrgUnitId) as `storeDeps` and builds the request store
  from them. The context exposes them as the optional `storeDeps` (`Omit<RecordStoreDeps, 'db'>`). The
  export therefore never recomputes a policy, and the request's own store is unchanged.
- `packages/api-contract/src/contract/records.ts`: `asOf: z.string().optional()` on `exportCsv`'s output.
- `packages/server/test/csv/csv-reporting.test.ts` (new, 7 cases):
  - The export through the copy equals the export without it byte for byte, for the owner and for a
    member whose role hides `amount` and has a read condition.
  - `pg_stat_activity` shows the run's application name.
  - `asOf` is an ISO instant not after the call, with and without the copy.
  - A probe that changes between pages gives the earliest `asOf`.
  - A probe answering `lag` or `error` gives the same file with `asOf` present.
  - `importCsv` with the stand-in set creates and audits the rows.
- `docs/DECISIONS.md`: the two lines the brief gives, plus one line on exposing `storeDeps`.

Existing code searched/used (rule 14/15): this is platform-specific (record store, tenant handle), so
no package search. I reused `createRecordStore`, `getTenantDb`'s reporting handle,
`reportingStandInEnv`/`setReportingProbeForTests`/`endReportingPools`, and the test helpers
`crmWorkspace`/`answer`/`DEAL` and `grantFeatures`. They are imported, not copied.

UI_DEFERRED line for the trunk's `autobuild/UI_DEFERRED.md`:
TS9A, TS9AS03: the CSV export dialog may show 'Data as of <asOf>' from `records.exportCsv`'s `asOf`

Deviations:
- The request store's deps are exposed as an optional context member `storeDeps` built in `accessFor`
  (recorded in `docs/DECISIONS.md`). It is optional so the contexts built elsewhere (staff, jobs,
  tests) need no change. The export throws a plain error if it is missing, which cannot happen for a
  tenant procedure.
- `asOf` falls back to the call's start time when no transaction reported a `tx.asOf`.

Skipped: none (the stand-in for the copy is the test database under its own application name; no
live account is needed).

Review owed: independent review (section 12: records read on the copy under the caller's policy), opus
at high, and the Fable second look (`autobuild/FABLE_OWED.md`).
