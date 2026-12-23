No changes needed.

Review of TS9AS03a (rescue replacement of TS9AS03), diff a6637c85..5e04a7e6.

What I checked:
- Correctness, `packages/server/src/procedures/csv.ts`. The export builds its store with
  `createRecordStore({ ...storeDeps, db })` on
  `getTenantDb(own.tenantId, undefined, { copy: 'reporting' })`. The role is the same as the
  request's `getTenantDb(host.tenant.id)` (both use `currentDbRole()`). `fileNames` reads through
  the same wrapped handle, and the ids it uses come from rows the store returned. Columns come from
  the request's `schema` and `policy`, as before. Paging, `cellOf`, the 50,000-row limit and the
  import are unchanged. The import still uses the request's own `store`.
- `trackingAsOf` gives `tenantId` and `read` and nothing else (`TenantDb` has no other members).
  It cannot write: `runWriteTransaction` refuses a handle that is not in its WeakMap. A copy attempt
  that is rerun on the database itself also counts towards the earliest `asOf`. That only makes
  `asOf` older, so the export never claims data fresher than it read. The `startedAt` fallback is
  never reached in practice, because every read of a reporting handle sets `tx.asOf`.
- Store deps (`packages/server/src/context.ts`, `middleware/context.ts`). `accessFor` builds
  `storeDeps` once (schema, policy, actor, actorOrgUnitId) and uses that same object for the
  request's own store. `withAccess` spreads it into the context. Nothing else in `packages/server/src`
  replaces `ctx.store`, so the second store gets exactly the request store's deps, including under a
  preview or a preview as roles. The policy is not computed a second time anywhere.
  `notifications/recipient.ts` is unaffected.
- Security. Hidden fields and the read condition apply through the store and the request's policy.
  No raw read of record data was added. No `*_DATABASE_URL` is named in `packages/server`
  (the db-access check passed in `pnpm verify`). No secret appears in code or logs.
- Brief and architecture. The contract change is the one optional member
  `asOf: z.string().optional()`. No frozen contract file was changed by this step. The design notes
  (part 32, 2.14 and 4.1) match. The `docs/DECISIONS.md` lines `TS9AS03:` are present at the end,
  plus one line on `storeDeps`. The report has the UI_DEFERRED line and the deviations. There is no
  duplicate implementation: the record store and the reporting handle are reused, and `crmWorkspace`,
  `answer`, `DEAL`, `grantFeatures` and `inTenant` are imported. Nothing was copied from elsewhere,
  so `THIRD_PARTY.md` needs no row.
- Tests, `packages/server/test/csv/csv-reporting.test.ts`:
  - Owner and conditional member: `csv`, `rows` and `truncated` are byte-for-byte equal. The hidden
    column is absent, and exactly the 225 readable rows are present, each with probability >= 0.5.
  - `pg_stat_activity` shows the run's `application_name`.
  - `asOf` is an ISO instant and not after the call.
  - With a probe whose answer changes per read (450 rows, 3 pages), `asOf` equals the earliest
    answer. This case also proves the reads were served by the copy route: on the database itself
    `asOf` would be the time the transaction began, not a value at least 60 s old.
  - `lag` and `error` give the same file, with `asOf`.
  - The import with the stand-in set creates and audits 3 rows.
  - The six existing CSV test files are unchanged (`git diff --quiet HEAD` exits 0).

Minor observations, not changed:
- Low: the `pg_stat_activity` assertion in the two byte-for-byte cases would also hold from the
  copy's identity probe alone, which opens a connection on the copy. It is the assertion the brief
  asks for. The changing-probe case above is the stronger proof that reads ran on the copy.
- Low: in the lag/error cases, `vi.restoreAllMocks()` runs inside the case, not in `afterEach`. A
  failing case would therefore leave `console.warn` silenced for the rest of the file. Results are
  not affected.

Commands run:
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`: deleted 233, failed 0.
- `pnpm test packages/server/test/csv`: Test Files 7 passed (7), Tests 47 passed (47).
- The plan's four other checks for TS9AS03a, run verbatim from `autobuild/plan.json` through bash:
  all exit 0.
- `pnpm verify`: Test Files 944 passed | 17 skipped, Tests 33821 passed | 30 skipped,
  `verify: ok in 877.1 s`, exit 0.
