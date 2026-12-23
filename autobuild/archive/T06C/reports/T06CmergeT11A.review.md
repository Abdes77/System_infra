# Review: T06C merge of main (T13C, T11A) (commit 0ade3736)

Independent review (docs/REQUIREMENTS.md section 12) of merge 0ade3736 on
claude/final-build-t06c: origin/main cd1543d2 (track T13C, the model adapter and AI evaluation;
track T11A, the dated audit log and outbox) into track T06C "Tenant limits" at 92133961. I did
not see the merging work.

I recomputed the raw merge with `git merge-tree --write-tree 92133961 cd1543d2`: 15 conflicted
files. The resolution differs from git's automatic merge in exactly those 15 files plus
`docs/API.md` (two rows for main's AI codes, finding 3). For every conflicted file I diffed the
result against each parent and against the merge base a4b11da4. No line of DECISIONS, HOWTO,
RUNBOOK, ARCHITECTURE, BUILD_REPORT or FABLE_OWED of either parent is missing, except record lines
that were rewritten on purpose (finding 5).

**Verdict: approved.** No defect found in the merge. One test added that pins the merged
`tenant-db.ts` scope (finding 1), and one review pointer moved to this report (finding 5).

## Findings

1. **`packages/db/src/tenant-db.ts`: correct.**
   - **The cap wraps every client transaction.** `getTenantDb(...).read`/`write`, and so
     `commitChange`, all go through `inTenantTransaction`. It takes the place of the tenant's cap
     (role `client` only), or inherits the place of a running, unended transaction of the same
     tenant. Then it calls `runTenantTransaction`. Main's code that reaches the database
     (`tenantUrl`, `poolOfUrl`, `databaseKeyOf`) runs only inside `runTenantTransaction`, so it is
     always under the cap.
   - **The scope holds both sides' fields.** There is one `StorageScope` with T06C's
     `tenantId`/`placeHolder` and main's `tenantId`/`databaseKey`.
     - `databaseKey` starts as `''`. `runTenantTransaction` sets it from the tenant's own URL
       before `sql.begin`.
     - The scope enters the async context only in `storageScopes().run(scope, ...)` around `fn`,
       which is after that assignment. So no code can see a scope with an empty key.
     - The transaction handle is put in `transactionKeys` with the same key.
   - **No transaction runs under another tenant.**
     - A place is inherited only when `outer.tenantId === tenantId`.
     - `transactionDatabaseKey` of a wrapper answers only when the current scope has the
       wrapper's tenant and has not ended.
     - The URL comes from the tenant's own `database_id`.
   - **The pin test.** The new `packages/db/test/tenant-work-key.test.ts` (2 cases) runs under an
     enforced cap of 1. A transaction, a `{ ...tx }` wrapper, a nested same-tenant transaction and
     the outer wrapper inside it each give the main database's key while one place is held. A
     wrapper of tenant A inside tenant B's transaction gives none, and so does a wrapper after its
     transaction ended.
   - **Mutation check.** Without `scope.databaseKey = databaseKey`, both cases fail: the key is
     `''`, so the flag of logs.ts would be shared by every database. The file was restored
     afterwards.
   - **Main's direct pools use only roles the cap does not count.** I checked every
     `tenantPool`/`poolOfUrl`/`postgres(` that main added:
     - `logs-switch.ts`: `tenantPool(databaseId, 'migrator')` twice, `tenantDbFor(..., 'migrator')`
       twice, and the platform list on a migrator connection.
     - `dated-parts.ts`: the owner run on `tenantPool(databaseId, 'migrator')`, and the status
       read on `tenantPool(databaseId, 'admin')`.
     - Main added no client-role pool path. `change-feed.ts`'s client pool (feed ticks, no
       tenant set) predates this merge and is unchanged.
   - **`tenantUrl` through `tenantUrlOf` gives main's URL in every environment.** `tenantUrlOf`
     reads the role's own `_<ID>` variable, then the plain one, then `main`. It gives the same
     errors as `loadDbEnv` (a missing platform or main URL; for `dispatch`, only the `DISPATCH_`
     names). It matches an id only when lowercasing and uppercasing it round-trips through
     `[A-Z0-9_]`, which is the same set of names `loadDbEnv`'s scan accepts.
     - **One edge.** For an id that names an `Object.prototype` key (`constructor`,
       `__proto__`), main's `tenantUrls[id]` gave a function or object, not a URL. `tenantUrlOf`
       gives `undefined`, so the call throws "no tenant database is configured". That is strictly
       safer, and such an id cannot come from `platform.tenants`.
     - `packages/db/test/env-urls.test.ts` pins the equality for 4 roles × 11 ids × 6
       environments, against `loadDbEnv` as `tenantPool` read it.
2. **`packages/server/src/domain.ts`: correct.**
   - **The only change against T06C** is main's `AI_TASK_OVERRIDES_INVALID` settings refusal,
     with its import.
   - **`workspaceResolver` is byte-identical to T06C's**, and its rules hold:
     - the platform-host rule runs first;
     - the key is `resolvableHost(hostname, opts)` and nothing else;
     - a null answer is never kept;
     - a change of `hostChanges()` drops the whole cache, and a lookup that began before a change
       is not stored.
   - **No new host path.** Main's diff adds no caller of `resolveTenant`, `resolve_host`,
     `resolveWorkspace` or `resolvableHost`, and no `noteHostChange`/`hostChanges`.
3. **Error codes: consistent.**
   - `errors.ts` lists main's `AI_DECLINED` (422) and `AI_UNAVAILABLE` (503), then T06C's
     `RATE_LIMITED` (429), `TENANT_BUSY` (429) and `QUOTA_EXCEEDED` (402), with each side's data
     schemas and types.
   - `contract.test.ts` keeps the merged status map and both sides' data cases, and main's
     feature list with `ai.route_eu`.
   - `v1.json` holds all five codes, 8 times each, as `pnpm api:openapi` writes them (`pnpm check`
     `public-api` passes).
   - `docs/API.md` gains the two AI rows, so its table matches `errors.ts`.
4. **Tests: nothing removed or loosened.**
   - **`packages/server/src/jobs/index.ts`** registers both `registerLimitsMeasureJob` (T06C) and
     `registerLifecycleSweepJob` (main). It keeps T06C's `afterRun: overAfterRun`.
   - **`exports.test.ts`.** Against main, it adds only T06C's names (`hostChanges`,
     `noteHostChange`, `resolvableHost`, `setTenantWorkLimit`, `takeTenantWorkOver`,
     `tenantWorkInUse`, `tenantWorkSettingsOf`). Against T06C, it adds only main's (the dated
     parts, log and outbox names, the `useTestLogFlag` reset, the two-flag write-path case and
     the pool-file allowances for `dated-parts.ts` and `logs-switch.ts`). No assertion of either
     side changed.
   - **`tenant-tables.test.ts`** counts 50 restore and 37 keep (35 besides T06A's two). The
     merged `TENANT_TABLES` has exactly 50 `restore` and 37 `keep`: main's 48/35 with T11A's
     `audit_log_v2` and `outbox_v2`, plus T06C's `imports` and `import_chunks`. Every named
     assertion of both sides is kept.
5. **Frozen contract `docs/contracts/tenancy.md`: correct.**
   - **The merged file** is git's clean three-way merge, byte-identical to the `merge-tree`
     result. Against T06C it adds only main's T11A text: §1.4, §1.5, §1.7, the §2.3 paragraph on
     the dated tables, and §5.1 to §5.4. Against main it adds only T06C's §3 `usage_now` row and
     the §4.1 `db.concurrent` sentence. These touch different clauses and do not contradict each
     other; §4.1's cap applies to the client role whichever log tables §5 writes.
   - **The merge line** `468e4522… merge of 881ba9c5…, 7f98873b…` is right. The file hashes to
     881ba9c5… at 92133961, 7f98873b… at cd1543d2 and 468e4522… at 0ade3736 and HEAD.
     `tools/contract-frozen.json` holds 468e4522… for it and main's 652181f9… for
     `packages/db/test/contract/write-path.test.ts`, which only main changed. `frozen.mjs` matches
     all 52 files.
   - **The rewritten line 881ba9c5…** was T06C's merge line (merge of 130853a5… and 1ccc94d9…,
     commit e49b539d, 2026-12-18 23:40). Main's 7f98873b… (T11A's merge of T20A, commit a7986314,
     2026-12-19 00:10) also names 1ccc94d9… as a parent. `recordLineErrors` in
     `tools/checks/frozen.mjs` refuses a hash that is a merge parent twice, and docs/HOWTO.md "How
     to change a frozen contract" (3) says "a hash can be a merge parent once … Anything else is a
     change and needs its own record and review".
   - **The rewrite follows the precedents.** The older line is the one rewritten, as T10B did at
     its merge of T07D, T06C at T09D/T06A (39342d1e…) and T20A (82798dd0…, 1ccc94d9…), and T11A at
     its merges (997d572f…, df6f6567…, 4316446a…).
   - **No history is lost.** The record keeps its sha256 and names its former parents and the
     merge that wrote it. 130853a5… keeps its own merge line, and 1ccc94d9… keeps its record.
     Every merge commit is still in git.
   - **The review pointer.** In those precedents a rewritten line's `review:` names the review of
     the merge where it was rewritten (39342d1e… → T06CmergeT06A, 82798dd0…/1ccc94d9… →
     T06CmergeT20A, df6f6567… → T11AmergeT20A). So I changed the 881ba9c5… line's review from
     `autobuild/reports/T06CmergeT20A.review.md` to this report. Its reason still says that the
     merged file was approved in T06CmergeT20A.
   - **This report** is the review that line asks for. The frozen file reviewed is:
     - /home/user/System_infra/docs/contracts/tenancy.md
   - **Main's own merge lines.** Main's 82798dd0… and 1ccc94d9… merge lines are not in the merged
     DECISIONS. T06C had already made them change records at its T20A merge, reviewed in
     T06CmergeT20A. Every merge line now names parents that have earlier complete lines, and no
     hash is a parent twice.

## Checks

- `pnpm lint` and `pnpm check` passed (37 checks, selftest 201 fixtures).
  `node tools/checks/frozen.mjs --reviewed` printed "frozen ok".
- The named tests passed (165 files, 5,123 tests): `packages/db/test` (with the new file),
  `packages/server/test/limits`, `front-door`, `isolation` and `request-path`.
- `pnpm verify` exited 0 in 1,170 s on the first run (1,235 files, 38,915 tests passed, 37
  skipped). Nothing was flaky.

## Changed files

- `packages/db/test/tenant-work-key.test.ts` (new): 2 cases (finding 1).
- `docs/DECISIONS.md`: the `review:` of the 881ba9c5… record line (finding 5), and one line
  appended.
- `autobuild/reports/T06CmergeT11A.review.md`: this report.

No frozen file was changed by this review.
