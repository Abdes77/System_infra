# Review: T06C merge of main (commit 593e1450)

Independent review (docs/REQUIREMENTS.md section 12) of the merge of origin/main (fbd81254: TOAU,
T07D, TEVL, TSET and earlier) into claude/final-build-t06c (0e993b92, track T06C "Tenant limits").
The merge base is 3f8d8bec. I recomputed the merge with `git merge-tree --write-tree 0e993b92
fbd81254` (24 conflicted files) and diffed each conflicted file against the resolution. I also
checked, for every file changed on both sides, that every line either side added since the merge
base is still in the merged file or was replaced on purpose (only the counts of the
`tenant-tables` test, the old one-argument `hostStage` lines, the `kpi.json` readings and the
`tenancy.md` hash of `contract-frozen.json` were replaced, each correctly).

**Verdict: approved.** The resolution keeps both sides' rules on the request path, in the CSV
import paths and in the frozen tenancy contract. I found no defect in it. I added two tests that
pin what the merge itself decided (findings 2 and 4).

## Findings

1. **Request path: correct, no change.** `packages/server/src/middleware/host.ts` and
   `packages/server/src/app.ts`.
   - **The workspace alias reads its tenant on every request.** `hostStage(workspace, resolver)`
     answers the alias first, through `workspaceHost`. That is `resolveWorkspace(alias.host)`
     (404 when the host is itself a tenant's address), then `resolveWorkspace(alias.tenantHost)`,
     with no preview tenant and no cache. This is exactly main's code (tenancy.md §4.4). The
     per-app `workspaceResolver` is never asked on that path.
   - **Main's tests guard this.** `workspace/host.test.ts` "a closed tenant answers 404" checks the
     running app right after the close, and "a workspace hostname that is also a tenant's address"
     checks a domain row inserted while the app runs. Either would fail if the alias went through
     the 2 s cache.
   - **Every other hostname goes through T06C's cache, unchanged.**
     - The platform-host rule of `resolveWorkspace` runs before the cache on every request.
     - The key is `resolvableHost` (normalised, after the preview substitution).
     - No tenant (null) is never kept, and the cache is dropped on any `hostChanges()`.
     - A kept closed tenant still answers 404 in the host stage, at most `HOST_CACHE_MS` (2 s)
       late, as T06C's DECISIONS lines allow. A locked tenant is refused by the tenant-state stage,
       which still runs for every admitted request. A deleted tenant stops resolving within 2 s.
   - **No answer can carry another tenant's id, data or bucket.**
     - `subdomain` and `host` come from the request, never from the cache.
     - The cached `TenantRef` holds one tenant's own row.
     - Buckets are keyed by `host.tenant.id` (`rateKey`), and the front door by the same id.
     - On the alias these are the alias tenant's.
   - **Routes that need a fresh answer re-resolve without the cache.** The `host`-stage routes main
     added (`oauth-callback.ts` finish) call `resolveWorkspace(host.hostname)` themselves and
     compare tenant ids.
   - **Order after the host stage.** It is staff gate (alias only), the app's rate store binding,
     the front door, then usage. One `paymentAwareReader` made at the top of `createApp` serves the
     staff gate, the front door and `rpcStage`. A request the staff gate refuses takes no
     front-door place, charges no bucket and writes no usage, and a busy tenant without `staff` still
     answers 404 on the alias (no `TENANT_BUSY` that would show the tenant behind it).
   - **Nothing main has on the request path was lost.** Kept: the other-host refusal, the
     open-route limiters before the host stage, `servesOpenRoute`, the Stripe-webhook refusal on the
     alias, `appAuth` and `HostInfo.workspace`. T06C's `IMPORT_PATHS`, the `TenantBusyError`
     answer in `onError`, `rateStore` and `frontDoor` are kept too. `hostStage` has a single
     caller, so no old one-argument call is left.
   - `pnpm kpi:k1 --gate`: 0 leaks. 1738 cases cover 75 of 75 tenant tables, 155 of 155 procedures
     and 39 of 39 jobs.
2. **Low (test coverage), added.** No test pinned the order the merge chose between main's staff
   gate and T06C's front door, buckets and usage. New
   `packages/server/test/workspace/limits-order.test.ts`:
   - a no-`staff` tenant behind the alias with an always-busy front door answers 404 on three
     procedures; the door is never entered, no bucket is charged and no usage is written;
   - a `staff` tenant is entered, charged and counted only under its own id;
   - with a busy door, a `staff` tenant answers `429 TENANT_BUSY` and is counted once.

   I mutation-checked it: moving `staffGate` after the usage stage makes the first test fail.
3. **CSV: correct, no change.** `packages/server/src/procedures/csv.ts`, `csv-import.ts`, the job
   `records.import` (`packages/server/src/jobs/records-import.ts`) and
   `packages/api-contract/src/contract/records.ts`.
   - **Export.** Main's computed-field rule is in `exportCsv`: `storedFields`, so no column for a
     field computed on read.
   - **Import.** The rule is in the header check that all three import paths share:
     - `readHeader` drops the column of every visible computed field and names it once in
       `notices`;
     - `importCsv` returns those notices;
     - `importStart` and the job drop the same columns. So no import path takes a computed
       field's value, and the store would drop one anyway (part 7, section 6, attack 3).
   - **No hidden field leaks.**
     - A hidden field, computed or not, is not in `visibleFields`. It is refused as
       `unknown_column`, under the name the caller wrote, and never named in a notice.
     - The request path and the job both judge with `effectivePolicy` (`accessFor`), so a computed
       field over a hidden input is hidden on both.
     - Row errors are main's `rowErrors`, unchanged, now in `csv-import.ts`. That includes the
       `ConflictError` case main had.
   - **Contract.** `importCsv` keeps T06C's `importErrorSchema` and main's optional `notices`.
     `importStart` and `importStatus` have no `notices`, so they do not report the dropped column
     to the importer. That is not a breach: the rule is that the value is dropped, and a notice
     there would be a contract change for a later step.
   - Main's `isolation/formulas.test.ts` attack 3 (`importCsv` with three computed columns) passes.
4. **Low (test coverage), added.** The import job's path had no test for computed columns. New
   `packages/server/test/csv/csv-import-computed.test.ts` tests `readHeader` and `readRow`, which
   all three paths use:
   - visible computed columns, the money currency column included, are dropped and named once,
     and a row read through them carries only the stored field;
   - a hidden computed column is `unknown_column`, and no notice names a hidden field;
   - a duplicate computed column is named once and refused as `duplicate_column`.

   I mutation-checked it: removing the computed check from `readHeader` fails 2 of 3 tests.
5. **Frozen contract: correct, no change.**
   - `docs/contracts/tenancy.md` is the clean union of both sides:
     - T06C: the `usage_now` row of §3 and the `db.concurrent` sentence of §4.1;
     - main: the new §4.4, and the added sentences of §6.1 and §7.
   - No clause of either side contradicts the other. §4.4's "resolved with `resolveTenant(tenantHost)`
     (through `resolveWorkspace`)" is what the uncached alias path does. §4.2 describes
     `resolveTenant` itself, which is unchanged; the request path's short cache sits in
     `@erp/server`.
   - The merge record line at the end of `docs/DECISIONS.md` (sha256 `39342d1e…`, merge of
     `7b16f764…` from T06C and `0cbc69c3…` from main) matches the file and both parents. Commit
     593e1450 holds the file at those two hashes in its parents.
   - `tools/contract-frozen.json` matches the disk.
   - Every other frozen file changed by only one side took that side's blob:
     - configuration.md, permissions.md and records.md;
     - the two system-importers files;
     - `packages/db/test/contract/platform-api.test.ts`.
6. **Merged tests: nothing removed or loosened, no change.**
   - `packages/db/test/tenant-tables.test.ts` counts 45 restore (40 at the base, plus T06C's 2 and
     main's 3) and 25 keep (21 plus main's 4), two counters. It keeps main's added assertions and
     adds T06C's `imports` and `import_chunks`.
   - `packages/server/test/isolation/world.ts` and `isolation-inputs/types.ts` seed and list both
     `importId` and `offlineDeviceId`.
   - `billing-stage/matrix.test.ts` lists the read procedures of both sides.
   - `server-admin/test/overrides/no-record-data.test.ts` lists `limits.report` and main's three
     `staff.settingPresets.*` cases.
7. **Low (documents), not fixed.** `docs/ARCHITECTURE.md` describes main's staff gate ("after the
   host stage and before usage", still true). It does not yet describe T06C's host cache and front
   door. That belongs to T06C's documents step (T06CS12), which DECISIONS records as done at
   closing. It is not a fault of the merge.

## Changed files

- `packages/server/test/workspace/limits-order.test.ts`: new, 3 tests (finding 2).
- `packages/server/test/csv/csv-import-computed.test.ts`: new, 3 tests (finding 4).
- `docs/DECISIONS.md`: one line appended (T06C merge review).
- `autobuild/kpi.json`: written by the K1 run.

No source file and no frozen contract file was changed by this review. The frozen file the merge
changed on both sides, recorded by its merge line at the end of `docs/DECISIONS.md`:
- /home/user/System_infra/docs/contracts/tenancy.md

## Commands (all after the changes)

- `node tools/checks/frozen.mjs --reviewed`: exit 0. 52 frozen files match the manifest and are
  reviewed.
- `pnpm test packages/server/test/limits packages/server/test/front-door packages/server/test/isolation packages/server/test/request-path`:
  exit 0 (60 files, 1951 tests passed).
- `npx vitest run packages/server/test/workspace packages/server/test/csv`: exit 0 (10 files, 78
  tests passed).
- `pnpm kpi:k1 --gate`: exit 0. K1: 0 leaks, 1738 cases, 75 of 75 tables, 155 of 155 procedures,
  39 of 39 jobs.
- `pnpm verify`: exit 0 (1021 test files passed, 17 skipped; 35263 tests passed).
