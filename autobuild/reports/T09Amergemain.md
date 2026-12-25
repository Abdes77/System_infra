STATUS: DONE

`Verify: exit 1 in 1916 s` (the last full run; one red hook, which is main's, see "What failed"). No full run on this tree exited 0.
The missing review report `autobuild/reports/T09Amergemain.review.md` is the only thing `node tools/checks/frozen.mjs --reviewed` asks for.

Branch `claude/final-build-t09a-a`, head bc7e5ec43, pushed. Commits: d7cf344b1 (merge of main 869ea4c4d), 324590ad8 (merge of
T12F ea6d9baca), 90256b09c (part 2, the rule), aec13f413 (extra merge of main b97228fce, which holds T12F and eleven more
tracks), c7b4b25dc (moves, lost database, audit rows), f420bb0ef (one test expectation), 6c7e0c43d and bc7e5ec43 (a finding).
At the last fetch main had not moved past b97228fce.

## Conflicts and how each was solved

**Merge 1, main 869ea4c4d.** Documents only. Both sides kept, main's text first. This track's planning section of
`docs/DECISIONS.md` stood in the middle of the file; it now stands with its later lines at the end. `autobuild/kpi.json` and
`docs/acceptance/suites.json` are main's.

**Merge 2, T12F.** `tenant-tables.test.ts`: 40 tables with restore `keep` (39 on each side). `billing-stage/matrix.test.ts`: the reads
of both. `openapi/v1.json` generated again. `tenancy.md` merged without a conflict (§6.2 and §6.8).

**Merge 3, main b97228fce.** 29 conflicts, 18 of them in code, tests or tool files:
- `middleware/rpc.ts`, `portal/rpc.ts`, `middleware/errors.ts`: the error mapping stays in this track's one `middleware/procedure-errors.ts`
  and takes over main's `TENANT_MOVING` and `SERVICE_UNAVAILABLE`, for `/api/rpc`, the portal and `/api/v1`. `retryAfterOf` reads the
  plain body too. `authorizeProcedure` keeps `baseContext` and `apiKey: null`.
- `workflows/principal.ts` keeps `roleAccess`; main's expansion of a role's tag rules (T12D) moved into `role-access.ts` and
  `createApiKey`. Without it a key could have seen a field its role loses by a tag.
- `config/src/resolve.ts`: `resolveRecordTypes` is main's `resolveTypes` with its `schemaOf`.
- `withKeyAccess` also clears main's new `storeDeps` (no conflict there, found by reading the request path).
- `scrub.ts`, `fair-use.ts`, `contract.ts`, `platform-api.ts`, `app.ts`, `jobs/index.ts`, `context.ts`: both sides.
- `tenant-tables.test.ts`: 44 `keep`, 54 `restore`.
- Lock file: `pnpm install` changed nothing beyond the merged file.

**Contract lines.** Three older merge lines of this track named a parent that main's bundles name too ("a hash can be a merge parent
once"). They are rewritten as change records, as T12G and TINB2 did, and name `T09Amergemain.review.md`.

## The rule and its exact order (`packages/server/src/api-keys/stage.ts`)

1. host, else 404. 2. A bearer text that names this tenant, else 401. 3. Front door, 429. 4. Kept state: active with `api.keys`, else 404.
5. The credential is verified, else the one 401 (no list is read).
6. State read now. `networkRefuses` is asked with the features of that state. Then `rate.tenant` 429, then `403 NETWORK_NOT_ALLOWED`, then
   `rate.key` 429.
7. Path 404, payment 402, feature 404, month's quota 402. 8. Role 403. 9. Handler.

- This is the order members have in `rpc.ts`: tenant's rate, network, own rate, state. From outside, even "closed since the kept state was
  read" gives way to the network answer.
- Steps 3 and 4 still answer before verification, as before, and say nothing of a list.
- The refused call counts in `apiKeys.usage` with its address, not as an error. It does **not** count in `api_key_calls`, the month's quota
  or the key's own bucket (a key whose role is gone does). Reason: a leaked key outside could otherwise use up the quota and rate of the
  real program.
- Nothing of the principal is passed to `networkRefuses`, so no credential kind can opt out.

## Point (1), T12G's rule for audit rows

No static check scans the writers; the rule acts when the log is read (`auditDetailsFor`). The rows of `apiKeys.*` and `api_key.usage` count
calls, not records, so there is no type to name. They are unchanged and shown whole to `manageMembers`, who sees the same in `apiKeys.usage`.
Two new cases in `test/procedures/audit.test.ts` hold them, and the rows of what a key writes, to the rule.

## Point (2), TS6A and TS7A

- `/api/v1` answers `503 TENANT_MOVING` and `503 SERVICE_UNAVAILABLE`, plain, with `Retry-After`. Where the key itself cannot be read, a good
  and a bad key get the same answer.
- Every read fails closed: key, list, both state reads, role configuration.
- A write in a move writes nothing and claims no `commandId`; the same call works once afterwards.
- `apiKeys.*` are covered by main's `isolation/hosting.test.ts`, which walks every procedure.
- The job `api_keys.audit` ends with an error during a move, writes, moves and prunes nothing, and writes each hour once afterwards.
- `tenant.api_keys` must go with a moving tenant, like every tenant table. The move tool (TS6D) is not in main, so this is documented, not
  tested. `platform.api_key_hours` stays in the platform's database and keeps counting. The standby skips neither table.

## Files and tests

Code: `api-keys/{stage,access,store}.ts`, `network-policy.ts` (comments), `role-access.ts`, `middleware/procedure-errors.ts`, `config/src/features.ts` (text).
Documents: tenancy.md §6.8, API.md, ARCHITECTURE.md, THREAT_MODEL.md (AK-10, AK-11), RUNBOOK.md, HOWTO.md, BUILD_REPORT.md, DECISIONS.md, FINDINGS.md.

- new `test/api-keys/network.test.ts`, 13 cases. 12 were red before the code. The 13th (identical 401) passed before it, and was seen red with the
  check moved before verification.
- new `test/api-keys/unavailable.test.ts`, 8 cases. Six passed at once through the merged mapping; the rate headers during a move needed code. Seen red
  when a failed key read, list read or state read is swallowed.
- `attacks.test.ts` case 11 (the ten unchanged), `api-keys/audit.test.ts` one case, `procedures/audit.test.ts` two, `shared-parts.test.ts` one.
- `limits/status.test.ts`: my case with `api.keys` on now expects T09F's quota `datasources.calls_month` as well.

## Proof

- `verify --only typecheck`, `lint`, `check`: exit 0.
- `pnpm test packages/server/test/api-keys packages/server/test/network`: 389 passed, 1 skipped, on the head. `test/procedures`: in the full runs.
- KC9 alone: key 22.4 ms, session 30.1 ms, extra -7.7 ms, 500 calls.
- Full verify, three runs: exit 1 in 1,985 s (1 failure, `limits/status.test.ts`, caused by the merge, repaired); exit 1 in 2,165 s; exit 1 in 1,916 s.
  In the last two, 72,613 tests passed, 0 failed, and one hook timed out. After the third run only `autobuild/FINDINGS.md` changed.

## What failed

`tools/kpi/test/kpi.test.ts`, the 10 s `beforeAll` of "runSuite", in 2 of 3 full runs. It starts a Vitest of its own. This track changes neither it nor the
global setup. It passes alone. On main's code (clean checkout of b97228fce) it was red in 1 of 5 runs beside other suites, and earlier tracks recorded
the same. I dropped and rebuilt the local `erp_test` before the third run; that did not help. Expect it again in the closing verify on this machine.

Not run, as ordered: `pnpm test:e2e` and the KPI suites.

## Deviation: acceptance room

Main's core list was at 12,585 of 12,600 s, so extras alone could not give the 110 s. Lowered, each measured twice:
`workflow-format` 60 to 25 (11.0 s), `connectors:leak` 80 to 40 (19.3), `access-scopes` 60 to 40 (19.0), and the extras entry
`S098:test-packages/blocks/test/print` 60 to 30 (3.0). Core is now 12,600 of 12,600, the whole 16,180 of 16,200. The next track that adds a core
suite has no room.

## What a reviewer should look at first

1. `stage.ts`, step 6 and the `catch` of `publicApiStage`: the order, and that nothing before it tells of a list.
2. `role-access.ts` and `createApiKey`: tag rules expanded as in main's `rolePrincipal`.
3. `procedure-errors.ts` against main's two interceptors: nothing lost for `/api/rpc` or the portal.
4. The choice not to count a refused call in the quota and the key's rate.
5. The review must name by full path `docs/contracts/tenancy.md` and `docs/contracts/records.md` (lines 7850, 7851, 7884, 7887 of `docs/DECISIONS.md`).

For the trunk's `UI_DEFERRED.md`, row T12F: the warning before saving a list should say that API keys are held to it too.
