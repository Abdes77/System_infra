# Review: T06C merge of main (T05) (commit 3db103ab)

Independent review (docs/REQUIREMENTS.md section 12) of merge 3db103ab on
claude/final-build-t06c: origin/main 9c096490 (track T05, every sign-in method:
`signinSwitchedOff`, the `signin.*` procedures, `tenant.signin_policy`) into track T06C "Tenant
limits" at 703e38f9. I did not see the merging work.

I recomputed the raw merge with `git merge-tree --write-tree 703e38f9 9c096490`: 8 conflicted
files (`autobuild/FABLE_OWED.md`, `docs/DECISIONS.md`, `contract.test.ts` of api-contract-admin,
`v1.json`, `tenant-tables.test.ts`, `middleware/rpc.ts`, `billing-stage/matrix.test.ts`,
`tools/contract-frozen.json`). For each I diffed the result against both parents. No line of
DECISIONS, FABLE_OWED, ARCHITECTURE, THREAT_MODEL, HOWTO or RUNBOOK of either parent is missing,
except main's own edits that git merged (ARCHITECTURE's `me` row, THREAT_MODEL's §6.4 → §6.7) and
the record lines rewritten on purpose (finding 5).

**Verdict: approved.** No defect in the code of the merge. One stale paragraph of
`docs/ARCHITECTURE.md` fixed (finding 6), one pin case added (finding 2), and two residual points
recorded (findings 2 and 3).

## Findings

1. **`packages/server/src/middleware/rpc.ts`: the switched-off session is refused before every
   limit, and every T05 answer keeps its code and order.**
   - **Merged order** (tenant host): tenant state read, `setTenantWorkLimit`; for a known
     procedure of the host's kind that needs a session, `authenticate` (session and membership),
     and if it passed and `switchedOff` (platform: deployment only; workspace: only while the
     tenant is `active`), `401 UNAUTHENTICATED`; then the front door's `TENANT_BUSY` or
     `over.db.concurrent`, `rate.tenant`, unknown path / wrong host `404`, the session's own
     refusal (`401`, `403`, `SIGNIN_REQUIRED` with its `data`), `rate.user`, inactive `404`, stage,
     feature, access, grant, quota.
   - **T05's checks keep their codes and relative order.** On main: unknown path / wrong host
     `404` → session refusal → (platform) switched-off `401` → inactive `404` → (workspace)
     switched-off `401` → stage → feature. In the merge the switched-off check runs only when
     `meta` is known and of the host's kind (so the 404s still come first), only when
     `authenticate` passed (so it never hides a session refusal, which therefore still comes first
     for every session main refused), and on a workspace only while the tenant is active (so an
     inactive tenant still answers `404`). It still precedes stage and feature. `SIGNIN_REQUIRED`
     keeps its `data` (`'data' in found`), as on main.
   - **Every T06C stage still applies to a session that passes sign-in:** front door, `rate.tenant`,
     `rate.user`, the work cap (set before any tenant transaction; `TenantBusyError` still caught
     around the whole stage), quota, `overOfTenantWork` and the rate headers in the outer wrapper.
     The control sessions of `signin-before-limits.test.ts` and the T06C suites show it.
   - **Reversal proof.** I moved the switched-off block after the tenant charge (where T06C/main
     had the session): all 3 original cases of `signin-before-limits.test.ts` failed (`RateLimit-Limit`
     `'2'` instead of null; 429 instead of 401; `over.*` counted). File restored, 3/3 pass.
2. **The session lookup before the tenant bucket: no way around the bucket.**
   - **Every request but a switched-off session of the host's own tenant is still charged**
     before its 401/403/404. `authenticate`'s outcome is only remembered; a failed one is answered
     after `chargeRate`. A cookie of another tenant or another host fails `authenticate` (§6.2), so
     it is never asked whether it is switched off and is charged and answered like no cookie: no
     answer tells whether a session exists in another tenant, and no bucket or usage of the other
     tenant is touched.
   - **Pin added** (`packages/server/test/limits/signin-before-limits.test.ts`, case 4): with
     `rate.tenant` 3 in enforce, no cookie, a forged cookie and tenant B's valid session on tenant
     A's host each answer 401 with `RateLimit-Remaining` 2, 1, 0, then 429 `RATE_LIMITED`
     (`scope: tenant`, nothing of B in the body), and only A's tenant bucket exists. Mutation: with
     the session's refusal answered before the charge, the case fails (`[null, null, null]`).
   - **No cost for an unauthenticated flood.** Without a signed session cookie the library's
     `getSession` returns before any statement (`getSignedCookie`), so requests with no or a forged
     cookie add no database work before their charge.
   - **Residual (accepted, not a defect).** A request with a *valid* session of a member of the
     tenant now runs the session read (and `touchIfDue` when due) and the membership read on the
     platform database before the tenant bucket and before a front-door refusal is answered; on
     T06C an empty tenant bucket or a busy front door answered it without them. This is the price
     of refusing a switched-off session before any charge; it is bounded per tenant by the front
     door's places while they last (a refused request holds none) and by the user's own bucket only
     afterwards. On main (no limits) the same reads ran for every request. A later improvement, if
     wanted: read only the session before the limits and the membership after them, except for a
     switched-off session (to keep main's `403` for a non-member).
3. **Known open point: the front door's place and `api_calls` for a switched-off session —
   acceptable, not a defect.**
   - `api_calls` is a usage count (fleet health), not a bucket, a quota or an `over.*` count, and
     main's `usageStage` already counted it for every request of a tenant host, switched-off and
     anonymous requests included: same as main.
   - The front door's place bounds the processor a tenant's requests use, the session lookup of
     this very request included. Taking it only after the lookup would leave that lookup outside
     the cap for every request with a cookie, which is worse. An anonymous request holds a place in
     the same way on T06C. The switched-off request is never refused or counted by the door (its
     `TENANT_BUSY` and `over.db.concurrent` come after the 401).
4. **Tests: nothing removed or loosened.**
   - `api-contract-admin/test/contract.test.ts`: main's list plus `limits`, T06C's plus `signin`.
   - `tenant-tables.test.ts`: 50 restore and 38 keep in all (36 besides T06A's two), matching the
     merged `TENANT_TABLES`; main's `signin_policy` keep assertion and T06C's `imports` and
     `import_chunks` restore assertions are both there.
   - `billing-stage/matrix.test.ts`: the reads list has T06C's `records.importStatus` and
     `limits.status` and T05's `signin.policyGet`, `signin.account`, `signin.devices`; the
     app-scope case is main's (four `signin.*` procedures, the `mover` session).
   - `v1.json` is what `pnpm api:openapi` writes (no diff after a rerun); `SIGNIN_REQUIRED` appears
     8 times as on main, and `docs/API.md` gains its row, so the table matches `errors.ts`.
5. **Frozen contract `docs/contracts/tenancy.md`: correct.**
   - **The merged file** is git's clean merge. Against main (9fd7667d…) it adds only T06C's §3
     `usage_now` row and §4.1 `db.concurrent` sentence; against T06C (468e4522…) only T05's §1.3,
     §6.1, §6.3 to §6.7 and §7/§7.1 text. The merge base holds 7f98873b…. The clauses do not
     overlap or contradict: a consistent union.
   - **The merge line** `7c9f41c2… merge of 468e4522…, 9fd7667d…` is right: the file hashes to
     468e4522… at 703e38f9, 9fd7667d… at 9c096490 and 7c9f41c2… at 3db103ab. Both parents have
     earlier complete lines, and neither is a parent of another merge line.
   - **The rewritten line 468e4522…** was T06C's merge line (merge of 881ba9c5… and 7f98873b…,
     commit 0ade3736, 02:38). Main's 9fd7667d… (T05's merge 796adb78, 02:40, later) also names
     7f98873b… as a parent, and `recordLineErrors` in `tools/checks/frozen.mjs` refuses a hash
     that is a merge parent twice (docs/HOWTO.md, "How to change a frozen contract" (3)). The older
     line is the one rewritten, as T10B at T07D and T06C at T09D/T06A, T20A and T13C/T11A did.
     I checked its content claim: `git diff cd1543d2 0ade3736 -- docs/contracts/tenancy.md` is
     exactly the `usage_now` row and the `db.concurrent` sentence on main's 7f98873b… file. The
     record keeps its sha256, names its former parents and the merge that wrote it, and its
     `review:` names this report, as the precedents name the review of the merge where they were
     rewritten. 881ba9c5… keeps its record line; main's 82798dd0… and 1ccc94d9… lines stay in
     T06C's change-record form from its T20A merge. No history is lost.
   - **`tools/contract-frozen.json`** differs from T06C only by tenancy.md (7c9f41c2…) and main's
     `client-role.allow.json` and `auth-routes.test.ts`, and from main only by tenancy.md and
     T06C's `platform-api.test.ts`; each of those three was changed by one side only. `frozen.mjs`
     matches all 52 files.
   - **This report** is the review that line asks for. The frozen file reviewed is:
     - /home/user/System_infra/docs/contracts/tenancy.md
6. **`docs/ARCHITECTURE.md`, "Tenant limits (track T06C)", "Order on the request path": was stale**
   (front-door refusal first, session after the tenant bucket). Rewritten to the merged order,
   with the switched-off 401 before every limit and without rate headers, and the front door's
   place and `api_calls` taken before `rpc.ts`.

## Checks

- `pnpm lint` and `pnpm check` passed (37 checks, selftest 201 fixtures).
  `node tools/checks/frozen.mjs --reviewed` printed "frozen ok".
- The named tests passed (119 files, 3,020 tests): `packages/server/test/limits`, `front-door`,
  `isolation`, `request-path`, `auth`, `billing-stage`, `procedures/signin.test.ts`,
  `procedures/me.test.ts`, `packages/db/test/tenant-tables.test.ts`, `packages/api-contract` and
  `packages/api-contract-admin`.
- `pnpm verify` exited 0 in 1,303 s on the first run (1,283 files, 39,928 tests passed, 41
  skipped). Nothing was flaky.

## Changed files

- `packages/server/test/limits/signin-before-limits.test.ts`: case 4 (finding 2).
- `docs/ARCHITECTURE.md`: the order paragraph (finding 6).
- `docs/DECISIONS.md`: one line appended.
- `autobuild/reports/T06CmergeT05.review.md`: this report.

No frozen file and no code of `src` was changed by this review.
