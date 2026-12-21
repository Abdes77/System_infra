# Review: T06C merges of main (T19A, T20A) (commits 0f918cf7, e49b539d)

Independent review (docs/REQUIREMENTS.md section 12) of two merges of origin/main into
claude/final-build-t06c (track T06C "Tenant limits"). I did not see the merging work.
- 0f918cf7: main b1021351 (T19A, scripts in a sandbox) into 896e0a74.
- e49b539d: main a4b11da4 (T20A, the customer portal: a second Hono app, shared stages in
  `middleware/common.ts` and `stage.ts`) into 0f918cf7.

For each merge I recomputed the raw conflicts with `git merge-tree --write-tree <p1> <p2>`. That
gives 3 conflicted files for T19A and 12 for T20A. I diffed the resolution against git's automatic
merge and against each parent. For every file that differs from one parent, I checked that the
other side changed it since the merge base. No file was changed by the merge alone. No line of
DECISIONS, ARCHITECTURE, BUILD_REPORT, HOWTO, RUNBOOK, HUMAN_TODO or FABLE_OWED of either parent is
missing, except the two record lines rewritten on purpose (finding 4).

**Verdict: approved, with one defect fixed.** The member request path keeps every T06C limit and
all of main's T20A stages. The portal API is where the defect was. Its transactions run under the
cap on database work, but it answered a refusal of the cap with a 500. It also ignored the
tenant's own cap and dropped what the cap counted in observe (finding 2). I fixed that, with
tests that fail without the fix.

## Findings

1. **Member request path: correct, no change to its behaviour.** Files:
   `packages/server/src/app.ts`, `middleware/rpc.ts`, `middleware/common.ts`,
   `middleware/stage.ts`.
   - **`app.ts`.** It takes main's shared stages in main's order: `requestIdStage`,
     `securityHeadersStage`, the no-store stage, `settingsRefusalStage`, the alias refusal,
     `originStage` and `bodyLimitStage(bodyLimitOf)`. It keeps T06C's `onError` answer for
     `TenantBusyError`, the host cache (`workspaceResolver(deps.now)`), `bindRateStore`,
     `frontDoorStage` before `usageStage`, and the `AppDeps` fields `rateStore` and `frontDoor`.
     The inline code main moved out (request id regex, `SECURITY_HEADERS`, `foreignOrigin`, the
     per-size limiters) does the same in `common.ts`.
   - **`rpc.ts`.** Against T06C, the only changes are that `stageRefusal` moved to `stage.ts`
     (byte-identical body, still re-exported from `rpc.ts`) and two unused imports went. Against
     main, it adds only T06C's code. The order is unchanged: front-door answer, tenant state,
     `setTenantWorkLimit`, `rate.tenant` before the lookup, session, `rate.user`, state, stage,
     feature, access, grant, `meta.quota`, then `retryAfterOfBusy`, `overOfRequest` and
     `setRateHeaders`. So every member request of a tenant host is still charged, passes the
     front door and the cap, and has its quota checked.
   - **T20A's member procedures** (`portalSettings.*`, `portalUsers.*`) are ordinary `/api/rpc`
     procedures and take that same path.
   - **No cross-tenant answer.** Buckets, the front door, the cap, `takeTenantWorkOver` and every
     `over` use `host.tenant.id` of the request. T20A's portal host resolution
     (`resolvePortalHost`) is its own, uncached and separate from the member host cache. Main
     added no way to change a host, so `hostChanges` needs nothing new.
   - **T19A** changed nothing in `packages/server/src`.
2. **Portal API (T20A): it reaches tenant data, and the cap mishandled it. Defect, fixed.**
   - **How it reaches tenant data.** `createPortalApp` (`packages/server/src/portal/`) opens
     tenant transactions through `getTenantDb` as role `client`: the settings read in the state
     gate, the sign-in routes, `readPortalSession` and the handlers (`portal.profileSet` through
     `commitChange`). So the cap on database work (tenancy §4.1) acts on every portal call.
   - **Which T06C limits apply.** The cap on database work applies now, by itself. The request
     buckets (`rate.tenant`, `rate.portal`) and quotas on the portal are track T20C by design
     (part 20, 2.18; part 6, 10.3), so their absence is no merge defect. No portal procedure grows
     a quota yet. The portal has no front door either. That is acceptable until T20C because the
     cap still bounds its database work.
   - **The defect (known before this review, and two more faults found here).**
     (a) A refusal of the cap was answered with a 500 and reported. The app's `onError` did not
     answer `TenantBusyError`, and the oRPC interceptor passed it on as an internal error.
     (b) The portal never set the tenant's own cap. In a portal-only process the cap was the
     default (4) in the mode of `LIMITS_ENFORCE`, which ignores the tenant's `db.concurrent` and
     `limits.enforce`. §4.1 says "when limits are enforced for the tenant".
     (c) What the cap counted in observe was never taken in the portal. It was lost in a
     portal-only process, or charged to the next member request of the same tenant in a shared
     one.
   - **The fix.**
     - `portal/app.ts`: `onError` answers `TenantBusyError` with `tenantBusyResponse`, as
       `createApp` does.
     - `portal/app.ts`: a stage after usage calls `overOfTenantWork`, which writes
       `over.db.concurrent`.
     - `portal/rpc.ts`: the interceptor turns `TenantBusyError` into `tenantBusyError(...)`, which
       is a 429 and is not reported. The answer gets `Retry-After` from `retryAfterOfBusy`.
     - `portal/state.ts`: the gate calls `setTenantWorkLimit(tenant.id,
       tenantWorkSettingsOf(runtime.limits))` right after the runtime read, before the settings
       read.
     - **Shared helpers.** `retryAfterOfBusy` moved unchanged from `middleware/rpc.ts` to
       `middleware/errors.ts`. `overOfRequest` moved unchanged to `limits/tenant-work.ts` as
       `overOfTenantWork`. The member stage now imports both, so its behaviour is unchanged. The
       portal bundle test still finds no file of `auth/`, `billing/`, `procedures/` or
       better-auth.
   - **The test.** `packages/server/test/portal/tenant-busy.test.ts` has 3 cases: the session
     read refused (429, `Retry-After: 1`, not reported, places back to 0), a handler refused (429,
     `Retry-After: 3`, not reported), and a tenant with `limits.enforce: 0` under
     `LIMITS_ENFORCE=1`. That last one runs with all 4 places taken and writes `over.db.concurrent`
     1 for its own tenant only.
   - **Mutation checks, each restored afterwards.** Without the `onError` branch, case 1 fails
     (500). Without the interceptor conversion, case 2 fails. Without `retryAfterOfBusy` in the
     portal, case 2 fails. Without `setTenantWorkLimit` in the gate, cases 1 and 3 fail. Without
     the over stage, case 3 fails.
3. **`bodyLimitOf`: correct, no change.**
   - **The two import paths.** It gives `IMPORT_BODY_BYTES` (12 MB) only to the paths of
     `IMPORT_PATHS`, both of T06C's import paths: `/api/rpc/records/importCsv` and
     `/api/rpc/records/importStart`. It gives `MAX_ATTACHMENT_BYTES` only to main's
     `isLocalUpload`, and 2 MB to everything else.
   - **No other path is widened.** The match is exact on `c.req.path`. Main's version knew only
     `importCsv`, so the one widening is T06C's own `importStart`. That path is pinned by
     `limits/import-start.test.ts`: a 5 MB+1 file reaches the handler and answers 422
     `too_large`, not 413. F-09 still answers 413 on `records/create` and sign-in.
   - The portal app keeps its own fixed 2 MB.
4. **Frozen contract: correct, no change.**
   - **The merged files.** `docs/contracts/tenancy.md` is exactly git's clean three-way merge in
     both merges, so it holds every clause of both sides. T06C added the §3 `usage_now` row and
     the §4.1 `db.concurrent` sentence, T19A the §3 rows `script_run_target` and
     `scripts_of_tenant`, and T20A §6.4, §7.4 and the §9 helpers. These touch different items
     and do not contradict each other.
   - **The two merge lines.** 130853a5… is the merge of d0bfb03f… and c87a38a0…. Merge 0f918cf7
     holds the file at d0bfb03f… (896e0a74) and c87a38a0… (b1021351), and its result hashes to
     130853a5…. 881ba9c5… is the merge of 130853a5… and 1ccc94d9…. Merge e49b539d holds the file
     at 130853a5… (0f918cf7) and 1ccc94d9… (a4b11da4), and its result is 881ba9c5…, the HEAD
     file. Neither line needs a review report, because `frozen.mjs --reviewed` looks merge lines
     up in git.
   - **The two rewritten lines.** Main's 82798dd0… (merge of 6627df4f… and 763a7c4e…, merge
     commit 50266cb7) and main's 1ccc94d9… (merge of 82798dd0… and c87a38a0…, merge commit
     c8d811fa) are now change records. Without that, 763a7c4e… and c87a38a0… would each be a merge
     parent twice, because T06C's d0bfb03f… and 130853a5… name them too. `recordLineErrors` of
     `tools/checks/frozen.mjs` refuses that, and docs/HOWTO.md "How to change a frozen contract"
     (3) says "a hash can be a merge parent once … Anything else is a change and needs its own
     record and review".
   - **Precedents.** The earlier line is the one rewritten, as T10B did at its merge of T07D
     (DECISIONS line 2732), T06C at T09D/T06A (line 4125) and T20A itself (line 3960).
   - **No history is lost.** Each record keeps its sha256 and names its former parents, the T20A
     record line 6627df4f… with review T20AM5, and the merge that wrote it. Both merge commits are
     still in git, and every other line of both parents' DECISIONS is present unchanged.
   - **This report** is the review those two lines ask for. The merged file reviewed is:
     - /home/user/System_infra/docs/contracts/tenancy.md
   - **The manifest.** `tools/contract-frozen.json` matches the disk. Its only conflicted entry,
     `tenancy.md`, was resolved to 881ba9c5… (130853a5… after T19A).
5. **Tests: nothing removed or loosened, no change.**
   - **`packages/db/test/tenant-tables.test.ts`.**
     - T06C had 50 restore with 30 keep (28 besides `FEED_KEEP`).
     - T19A had 48 restore with 31 keep (29).
     - T20A had 48 restore with 35 keep (33).
     - The merged file has 50 restore with 35 keep (33). That is main's keep tables plus T06C's two
       restore tables (`imports`, `import_chunks`; T06C added no keep table). Every named
       assertion of both sides is kept.
   - **`packages/server/test/billing-stage/matrix.test.ts`.** The reads list holds T06C's
     `records.importStatus` and `limits.status` and main's `portalSettings.get` and
     `portalUsers.list`. `spends` is unchanged.
   - No other test file conflicted, and every auto-merged test is byte-equal to git's merge.
6. **`docs/HUMAN_TODO.md`: correct.** 12.T06C-1 to 12.T06C-5 and the T06CS11b item stay at the end
   of section 12. Main's "## Portals" section follows them and is byte-identical to main's.

## Checks

- `pnpm lint` and `pnpm check` (35 checks, selftest 191 fixtures) passed.
  `node tools/checks/frozen.mjs --reviewed` printed "frozen ok".
- These tests passed (100 files, 2,610 tests):
  - `packages/server/test/limits`, `front-door`, `isolation`, `request-path`, `portal` (with the
    new file), `billing-stage`, `csv`, `workspace` and `feed`;
  - `security/F-09-body-limit.test.ts`;
  - `packages/db/test/tenant-tables.test.ts`.
- T20A's other tests passed (4 files, 50 tests): `api-contract/test/portal-contract.test.ts`,
  `db/test/portal-tables.test.ts`, `procedures/portal-settings.test.ts` and
  `procedures/portal-users.test.ts`.
- `pnpm verify` exited 0 in 1,034 s (1,206 files, 38,532 tests passed, 35 skipped) on the first
  run; nothing was flaky.

## Changed files

- `packages/server/src/portal/app.ts`, `portal/rpc.ts`, `portal/state.ts`: the fix (finding 2).
- `packages/server/src/limits/tenant-work.ts` (new) and `middleware/errors.ts`: the shared
  `overOfTenantWork` and `retryAfterOfBusy`. `middleware/rpc.ts` imports them, with no change in
  behaviour.
- `packages/server/test/portal/tenant-busy.test.ts` (new): 3 cases.
- `docs/ARCHITECTURE.md`: one bullet "The portal API" at the end of "Tenant limits (track T06C)".
- `autobuild/reports/T06CmergeT20A.review.md`: this report.
- `docs/DECISIONS.md`: one line appended.

No frozen file was changed by this review.
