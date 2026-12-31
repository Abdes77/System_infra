# Review: T06C merge of main (T09D, T06A) (commit 3be393a7)

Independent review (docs/REQUIREMENTS.md section 12) of the merge of origin/main (022739db: track
T09D, the `publicApi` mark and `/api/v1/openapi.json`; track T06A, `meta.access: 'lazy'`,
`changes.since` and `records.totals` `fresh`) into claude/final-build-t06c (163f47a6, track T06C
"Tenant limits"). I did not see the merging work. I recomputed the raw conflicts with
`git merge-tree --write-tree 163f47a6 022739db` (13 conflicted files) and read
`git diff 022739db 3be393a7` and `git diff 163f47a6 3be393a7` for each of them.

**Verdict: approved.** The resolution keeps both sides on the request path, in the contract, in
the tests and in the frozen tenancy contract. I found no defect in the merged code. The new test
had one gap (finding 3), which I closed with a new case.

## Findings

1. **Request path: correct, no change.** `packages/server/src/middleware/rpc.ts`, `context.ts`,
   `usage.ts`.
   - `rpc.ts` against main changes only T06C's additions: front-door answer, tenant state read
     first, `setTenantWorkLimit`, `rate.tenant`, `rate.user` after the session, `meta.quota`,
     `retryAfterOfBusy`, `overOfRequest`, `setRateHeaders`. Against T06C it adds only main's
     `metas`, `LAZY_ACCESS_PROCEDURES`, `checkLazyAccess` and the lazy branch at the access step.
   - **Every tenant call is charged before the procedure is even looked up.** The `rate.tenant`
     charge runs in `afterState` before `meta` is read, and `chargeRate` charges the tenant's
     bucket once per request even if only the subject call runs. A lazy procedure is charged
     exactly as any other.
   - **The front door** applies to every `/api/rpc/*` path of a tenant host (`frontDoorStage`),
     `changes/since` included.
   - **The database cap** is set per request before any tenant work. A lazy `buildAccess` runs
     inside the handler, so a `TenantBusyError` there goes through the interceptor and is answered
     `429 TENANT_BUSY`, not reported.
   - **Quota:** `records.create` (a public procedure) and `records.importStart` keep
     `quota: 'records.count'`; `changes.since` and `records.totals` grow no quota.
   - **T06A's lazy check is unchanged.** `checkLazyAccess` is byte-identical to main and runs in
     `rpcStage` on the contract's metas (`app.ts` passes no `metas`). The lazy branch is main's: no
     grant check is skipped (a lazy procedure may not have one), and session, state, stage and
     feature checks still run before it. No T06C stage builds or skips the access.
   - **No cross-tenant answer.** Buckets (`rateKey(tenantId, ...)`), the front door, the cap,
     `takeTenantWorkOver` and every `over` call use `host.tenant.id`. `buildAccess` closes over
     the request's own context. `rateStore` is per request or the app's.
   - **`api_calls` and `over.*`.** `usageStage` keeps main's exemption of
     `/api/rpc/changes/since` (no counters opened), so a poll writes no `api_calls`. Every `over`
     on a poll (rate, front door, cap) finds no request counters and writes its own
     `over.<key>` item for the poll's tenant. Other requests still add `over.*` to their own
     batch with `api_calls`.
   - Observation, not a defect: such an outside `over` item uses `defaultUsageWriter`, not the
     app's injected `deps.usage`. That is T06C's existing behaviour for every limit outside a
     request, and the same writer in production.
2. **Contract and public API: correct, no change.**
   - `packages/api-contract/src/meta.ts` has `quota`, `access` and `publicApi`, and
     `packages/api-contract/src/index.ts` exports `FEED_CURSOR_MAX`, `public.ts` and `quota.ts`.
   - `packages/api-contract/src/contract/records.ts` keeps T09D's eight `publicApi` marks,
     T06A's `fresh` and T06C's `importStart`, `importStatus`, `importCancel` and
     `records.create` `quota`.
   - **No `rate.key` charge, as claimed.** No code in `packages/server/src` or `apps` charges a
     `key` subject, and `/api/v1` serves only `openapi.json`, an open route mounted before the host
     stage. So the public procedures get every tenant limit on `/api/rpc`, and no key bucket
     exists to charge yet. `docs/API.md` says this, and lists the three new codes.
   - `pnpm api:openapi` rewrote `packages/api-contract/openapi/v1.json` with no change. It holds
     `RATE_LIMITED`, `TENANT_BUSY` and `QUOTA_EXCEEDED` as `docs/API.md` states.
3. **Medium (test gap), fixed.**
   - **The gap.** `packages/server/test/limits/main-paths.test.ts` says a poll is "charged to the
     tenant and the user", but its cases empty only `rate.user`. I skipped the `rate.tenant` step
     of `chargeRate` for `/changes/since` only, and all 6 cases still passed.
   - **The fix.** A new case sets `rate.tenant` 2 and `rate.user` 100. The third poll answers
     `429 RATE_LIMITED`, `scope: 'tenant'`. A second tenant's first poll is still answered with its
     own full bucket (`remaining: '1'`), and no usage batch is written.
   - **Mutation checks, each restored afterwards.** The same `rate.tenant` mutation fails the new
     case. Removing both `chargeRate` calls for a lazy procedure in `rpc.ts` fails the two
     existing enforce and observe cases (no `RateLimit-*` headers; no `over.rate.user`).
4. **Merged tests: nothing removed or loosened, no change.**
   - `packages/db/test/tenant-tables.test.ts` keeps main's `FEED_KEEP` case (30 keep) and the
     filtered 28 keep. It keeps T06C's 50 restore and the `imports`/`import_chunks` assertions;
     T06C's unfiltered "28 keep" is replaced by main's filtered form, which counts the same 28.
   - `packages/db/test/write-path/exports.test.ts` lists both sides' entry functions and main's
     `change-feed.ts` opener.
   - `packages/server/test/billing-stage/matrix.test.ts` has both sides' read procedures.
5. **Frozen contract: correct, no change.**
   - **The merged file.** `docs/contracts/tenancy.md` (d0bfb03f…) is exactly git's clean
     three-way merge. It is T06C's §3 `usage_now` row and §4.1 `db.concurrent` sentence, plus
     main's §1.9 (`feed`) and §5.1 change-log sentences. The clauses touch different items and do
     not contradict each other.
   - **The new merge line.** Its parents are 39342d1e… (T06C) and 763a7c4e… (main). Merge commit
     3be393a7 holds the file at both hashes in its parents.
   - **The rewritten line 3895.** It was T06C's merge line of 7b16f764… and 0cbc69c3…. Main's
     line of 763a7c4e… also names 0cbc69c3…, and `frozen.mjs` refuses a hash that is a merge
     parent twice. docs/HOWTO.md ("a hash can be a merge parent once … Anything else is a change
     and needs its own record and review") requires the change record it now is, as T10B's line
     at its merge of T07D (DECISIONS line 2682) did.
   - **No history is lost.** The record keeps the same sha256 and names both former parents, the
     two T06C record lines with their reviews, and the earlier merge review. Git keeps the old
     text.
   - **This report** is the review that line asks for. The merged file reviewed is:
     - /home/user/System_infra/docs/contracts/tenancy.md
   - `tools/contract-frozen.json` matches the disk. Against T06C it takes main's
     `permissions.md` and `write-path.test.ts`; against main it takes T06C's
     `platform-api.test.ts`.

## Changed files

- `packages/server/test/limits/main-paths.test.ts`: one new case (finding 3), 7 cases now.
- `autobuild/reports/T06CmergeT06A.review.md`: this report.
- `docs/DECISIONS.md`: one line appended (T06C merge review).

No source file and no frozen file was changed by this review.
