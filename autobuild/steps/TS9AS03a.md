# TS9AS03a: the CSV export reads the reporting copy (rescue replacement of TS9AS03)

## Start here

Step TS9AS03 built everything below and its builder proved every "Done when" item
(`pnpm verify` 0, `pnpm test packages/server/test/csv` 47/47), but one check of the plan could
never pass because of a shell-quoting defect in the check itself (now corrected in
`autobuild/plan.json`, recorded in `docs/DECISIONS.md`). The rescue took the code out of the
working tree and saved it as `autobuild/failed/TS9AS03.patch`. The `docs/DECISIONS.md` lines and
TS9AS03's report (`autobuild/reports/TS9AS03.md`) stayed in the tree.

1. Re-apply that work: `git apply --index autobuild/failed/TS9AS03.patch` (then `git reset -q`
   so nothing is staged). If it does not apply cleanly, apply it with `--3way` and resolve.
2. Read `autobuild/reports/TS9AS03.md` and check the work against the brief below; keep what is
   good, fix only what is wrong. Do not rebuild from scratch.
3. Run every "Done when" item and `pnpm verify` (prune closed test tenants first:
   `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`).
4. Write your report as `autobuild/reports/TS9AS03a.md`, carrying over TS9AS03's UI_DEFERRED line
   (the line must contain the word UI_DEFERRED) and its deviations. Leave
   `autobuild/reports/TS9AS03.md` as it is.

The brief of TS9AS03 follows unchanged; wherever it says "TS9AS03" for the report file, read
`TS9AS03a`. The `docs/DECISIONS.md` lines it names keep their `TS9AS03:` prefix.

---

# TS9AS03 · The CSV export reads the reporting copy

## Outcome

`records.exportCsv` (feature `records.csv`, up to 50,000 rows) reads through the reporting copy
when one is configured and usable, so a large export no longer competes with people at work, and
its answer says up to when its data reaches (`autobuild/SPEC.md` Q32.6; design part 32, 2.14, 4.1).
It still reads only through the record store, with exactly the caller's own schema, policy and
actor: hidden fields never reach it and the read condition applies, as on the database itself
(CLAUDE.md, "Record data only through the record store"). Its output gains `asOf` (ISO instant: the
earliest `tx.asOf` over all transactions of the export, so it never claims fresher data than its
oldest page); `csv`, `rows`, `truncated` and the file are
unchanged. `records.importCsv` is unchanged (it writes, through the request's own store).
Without a reporting variable the export behaves exactly as today, plus `asOf`.

## Read

- `autobuild/SPEC.md` Q32.6; `docs/design/part-32.md` 2.14, 4.1 ("packages/server"), 5.1 case 6
- `packages/server/src/procedures/csv.ts` (export part, lines 1-45 and 120-245)
- `packages/server/src/context.ts` lines 200-240 (how the request's store is built) and
  `packages/server/src/middleware/context.ts` lines 40-130 (`tenantContext`, the context type)
- `packages/api-contract/src/contract/records.ts` lines 60-90
- `packages/server/test/csv/csv.test.ts` lines 1-120, `packages/server/test/procedures/support.ts`
  (`crmWorkspace`), `packages/server/test/print/support.ts` (`grantFeatures`)
- `packages/db/src/testing.ts`: `reportingStandInEnv`, `setReportingProbeForTests` (TS9AS01)

## What main already has: reuse it (a duplicate of existing code is a MUST finding for the reviewer)

- The record store: the export builds a second store with `createRecordStore` on
  `getTenantDb(tenantId, undefined, { copy: 'reporting' })` and exactly the deps the request's store
  got (schema, policy, actor, and every other dep `context.ts` passes), only `db` replaced. If a dep
  is not reachable from the handler, expose it from the request context; never recompute the policy
  or write a second read path. The request context's own store stays as it is.
- The export's paging, columns, `fileNames` and `cellOf` stay; `fileNames` reads through the same
  reporting handle, so the whole export reads one source; the ids it reads come from rows the store
  returned.
- Test helpers: `crmWorkspace`, `answer`, `DEAL` of `packages/server/test/procedures/support.ts` and
  `grantFeatures(tenantId, ['records.csv'])` of `packages/server/test/print/support.ts` (the `grant` of
  `csv.test.ts` is not exported): import them, do not copy them.

Append at the end of `docs/DECISIONS.md`:
`TS9AS03: reuse existing record store (createRecordStore with the request's deps) for the export on the reporting copy instead of port`.

## How to get `asOf`

The store does not hand out its transactions. Wrap the reporting handle in a `TenantDb` whose
`read(fn)` calls the reporting handle's `read` and keeps the earliest `tx.asOf` seen before calling
`fn`; give the wrapper to the store and to `fileNames`. Nothing else changes in how rows are read.
(The wrapper cannot write: `commitChange` refuses a handle not from `getTenantDb`, and the reporting
handle refuses anyway.) `asOf` in the output is `earliest.toISOString()`. Append at the end of
`docs/DECISIONS.md`: `TS9AS03: the export's asOf is the earliest tx.asOf of its transactions (pages may come from the copy and from the database itself)`.

## Contract change

`packages/api-contract/src/contract/records.ts`: the output of `exportCsv` gains
`asOf: z.string().optional()` (an ISO instant, like the other `...At` members of the contract;
optional member, design 4.1). `packages/blocks` and the
screens are not changed (no new UI; the client simply ignores the member). Write one line for the
trunk's `autobuild/UI_DEFERRED.md` in your report: "TS9A, TS9AS03: the CSV export dialog may show
'Data as of <asOf>' from `records.exportCsv`'s `asOf`".

## Tests: `packages/server/test/csv/csv-reporting.test.ts` (new)

One stand-in name for the whole file from `reportingStandInEnv('main', <a name unique to the run>)`,
set with `vi.stubEnv` and undone, `endReportingPools()` in `afterAll`; the probe from
`setReportingProbeForTests` (cleared after each case).
- The export through the copy equals, byte for byte (`csv`, `rows`, `truncated`), the export with no
  reporting variable, for the owner and for a member whose role hides a field and has a read
  condition; the hidden field's column is absent and only the readable rows are there.
- The copy was really used: after the export `pg_stat_activity` has a connection with the run's
  application name in the test database.
- `asOf` is an ISO instant not after the time of the call, on the copy and without a copy; with a
  probe whose answer changes between pages (an older `asOf` for a later page, a small `PAGE`-sized
  data set of a few pages), the output's `asOf` is the earliest.
- The probe saying `lag` or `error`: same file, `asOf` present (the database itself answered).
- `records.importCsv` writes as before (one existing-style case through the API with the stand-in
  set: the rows are created and audited).
Never name a `*_DATABASE_URL` variable in `packages/server` (the `db-access` check): use the seam.

## Review

Independent review (section 12: records read on the copy under the caller's policy), opus at high, by
an agent that did not see the work; the Fable second look is owed (`autobuild/FABLE_OWED.md`).

## Owns

- `packages/server/src/procedures/csv.ts` (export only), `packages/server/src/middleware/context.ts`
  and `packages/server/src/context.ts` (only to expose a store dep, if needed)
- `packages/api-contract/src/contract/records.ts` (the one optional member)
- `packages/server/test/csv/csv-reporting.test.ts` (new), `docs/DECISIONS.md` (lines at its end)

## Do not change

Frozen files; `packages/db/src` (the handle is TS9AS01's; report a defect there instead);
`packages/records`, `packages/permissions`, `packages/blocks`, `apps`, `e2e`, `vitest.config.ts`,
`tools/accept`. The existing CSV tests stay as they are and pass unchanged.

## Done when

- `pnpm verify` exits 0 within 1000 s (if near the limit, first
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`).
- `pnpm test packages/server/test/csv` passes: every existing case unchanged and the new file.
- `csv.ts` builds the export's store on `getTenantDb(..., { copy: 'reporting' })` and the import
  still uses the request's store (the plan's check reads the file).
- The `asOf` member is in the contract and optional.
- The report has the UI_DEFERRED line.

## Out of scope

Report exports of T10B (track TS9C); any interactive read on the copy; the K1 cases (TS9AS05);
the browser suite (TS9AS07); documents (TS9AS09).
