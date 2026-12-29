# T09Amergemain: independent review of the closing merge of track T09A

Verdict: **the merge can go on.** No defect found in the code of the four commits or in what the three
merges resolved or joined without a conflict. Two additions by this review: one test file for a merged
permission path that had no test, and one clarifying line at the end of `docs/DECISIONS.md`. No source file,
no existing test, no limit and no frozen file was changed by the review.

Reviewed: commits 90256b09c, c7b4b25dc, f420bb0ef, bc7e5ec43; merges d7cf344b1 (main 869ea4c4d), 324590ad8
(T12F ea6d9baca), aec13f413 (main b97228fce). The code was read before the builder's report.

## The requirement, point by point (`packages/server/src/api-keys/stage.ts`)

| Requirement | Holds | Where, and the proof I ran |
| --- | --- | --- |
| A good credential from outside the list: `403 NETWORK_NOT_ALLOWED`, decided by `networkRefuses`, for every kind | yes | step 6; the raw request (not the handler's cut headers) and the features of the state read now are passed, nothing of the principal, so no kind can opt out. `network.test.ts` (13 cases), `attacks.test.ts` case 11 |
| The same way as a member | yes | same function, feature key, cached reader and `clientAddress`; same place as `authorizeInState` of `middleware/rpc.ts`: after `rate.tenant`, before the caller's own bucket |
| A bad key: the one identical `401` from any address | yes | verification (step 5) comes before the list; no statement on `tenant.network_policy` is sent for a refused credential (asserted on the wire) |
| A failed read never lets a key through | yes | key, list, both state reads and the role's configuration throw; none is caught into "allowed". No `catch` in `kind.ts`, `store.ts` (`readApiKey`), `network-policy.ts` swallows an error; a failed list read leaves no cache entry |
| Moving workspace or lost database: `TENANT_MOVING` or `SERVICE_UNAVAILABLE`, never `401` for a good key | yes | the stage's own `catch` (hosting refusal, database cap), `procedureErrors` inside the handler, `onError` for a lost connection. `unavailable.test.ts` (8 cases), every read refused in turn |
| No handler runs for a refused request | yes | counting handlers in both new test files; tenant tables compared before and after |

Seen red by me: `rolesOf` given a schema without types in `role-access.ts` (the new test below, 3 of 4 cases red;
the file was restored, `git diff` empty).

## The three places the builder named

1. **Step 6 and the `catch`.** Right. Order for a caller outside: tenant's `429`, then `403`, key's bucket untouched.
   For a caller inside, the `404` of a workspace closed since its kept state was read still comes before both
   charges, as before the merge. `docs/DECISIONS.md` line 7885 gave one order for both; the new last line of that
   file says which is which. From outside a workspace closed in the last 30 s answers `403` once and writes one
   row in `platform.api_key_hours`; the next request is `404` at step 4. Harmless, and what a member gets.
2. **`role-access.ts` and `createApiKey`.** Equal to main's `rolePrincipal`, line for line (`toSchemaView` once,
   `rolesOf(effective, [roleId], () => schema)`, `buildServicePolicy`, the same four store dependencies).
   `workflows/principal.ts` took this track's side and has no second copy. One sentence of the builder's report is
   wrong in direction: without the explicit schema nothing would have leaked, because `rolesOf` expands by default
   and an unexpanded role gives nothing (permissions.md §1.4). The real risk is a schema of another stack; that is
   what the new test catches.
3. **`middleware/procedure-errors.ts`.** Compared with both interceptors of main b97228fce (`middleware/rpc.ts`,
   `portal/rpc.ts`): same order and same effect (hosting refusal, mismatch log, database cap, reporter,
   `SERVICE_UNAVAILABLE`). `git diff b97228fce HEAD` of the two stages shows nothing else lost; `authorizeProcedure`
   differs only by `baseContext` and `apiKey: null`. The staff API keeps its own.

## Code that merged without a conflict

Files changed on both sides and not resolved by hand: only `workflows/principal.ts` (above). Main did not touch
`limits/`, `usage.ts`, `middleware/runtime.ts`, `host.ts`, `route-limiter.ts` or `packages/db/src/command-log.ts`.
Read for the join: `middleware/session.ts`, `middleware/network.ts`, `network-policy.ts`, `network.ts`,
`middleware/client-ip.ts`, `middleware/allowance.ts` (`signin.network` is never taken away; `api.keys` can be, then
step 4 answers `404`), `middleware/hosting.ts`, `middleware/context.ts` (`withKeyAccess` clears main's `storeDeps`;
its only reader is the CSV export, which is not public), `app.ts`, `permissions/src/service.ts`, `tags.ts`,
`config/src/resolve.ts` and `format/stack.ts`, `procedures/public-api.ts`, `records.ts`, `search.ts`.
The public handlers were not changed by main and reach data only through the store. A key opens nothing on
`/api/rpc`, the audit export or any route module. T12F's own tests under `test/network` are unchanged from main.
`connectors/leak.test.ts` (split by this track, changed by main): every line of main's file is in the two files,
19 cases on both sides.

## Frozen contracts

- `docs/contracts/tenancy.md` (sha256 cbd732b0…4b908, equal to `tools/contract-frozen.json`): against main
  b97228fce it differs by §6.8 alone. I recomputed the hash of the file at each commit named by the record lines
  7851, 7884, 7887 and 7891 of `docs/DECISIONS.md`: aa4bc19b is main's e71cd33e plus §6.8; 9fbcba19 is T12F's
  6d849864 plus §6.8, unchanged on both sides; aa8f045c adds the one network sentence of §6.8; cbd732b0 is that
  merged with main's 6ace32de. §6.2 is T12F's text, untouched. The new sentence is met by the code with one reading,
  now written down in `docs/DECISIONS.md`: once a credential is accepted, only the tenant's own `429` (as for a
  member) can come before the `403`; the front door's `429` and the `404` of the kept state come before any
  credential is verified. I did not change the file.
- `docs/contracts/records.md` (sha256 e8f697d8…6c62, equal to the manifest): against main it differs by the two
  sentences of §6.14 on the API key alone; main's new §6.16 is whole. Lines 7850 and 7890 checked the same way:
  263920bd is main's 1fdb7aee plus §6.14; e8f697d8 is that merged with main's 448de0e7.
- The three record lines rewritten from merge lines to change records (7850, 7851, 7884) say what happened and
  name this report. `node tools/checks/frozen.mjs`: 53 files match. With `--reviewed` the only complaint was this
  report's absence.

## The builder's two choices

- **Refused calls count in `apiKeys.usage`, not in the month's quota nor in the key's rate.** Agreed. Otherwise
  whoever holds a leaked key outside could spend the quota and the rate of the program inside. What bounds them:
  `rate.tenant`, the 6,000 a minute per address of the open-route limiter, and one write of a key in flight. The
  row carries the address and is no error, so the leak is seen.
- **Lower limits in `tools/accept/suites.json`.** Within the rule. Measured here, alone: `workflow-format` 8.8 s
  (limit 25), `connectors:leak` 16.0 s (40), `access-scopes` 15.9 s (40), the extras entry for
  `packages/blocks/test/print` 1.9 s (30); the builder measured 11.0, 19.3, 19.0 and 3.0. The two new suites:
  17.4 s (50) and 26.8 s (60). Compared with main by script: no suite dropped, no `minPassed` or other field
  changed, `kpiSteps` equal, the caps in `tools/accept/run.mjs` unchanged; core 12,600 of 12,600, all 16,180 of
  16,200. `tools/accept/test`: 36 passed.

## Found and changed

1. LOW, missing test. The merge moved main's tag-rule expansion (T12D) into the role path of keys, and no test
   used a tagged field with a key. Added `packages/server/test/api-keys/tags.test.ts`, 4 cases: a field hidden by a
   role's `tagRules` and the computed field over it are absent from `records.get`, `records.list` and
   `publicApi.schema`; a filter on them is `unknown_field`; a hidden or locked value that is sent is left out
   (permissions.md §4.1), with a control role that writes it; a type rule's `tags: readonly` shows and locks;
   `apiKeys.create` refuses a maker whose tag rule hides a field for a role that shows it (`run_as_exceeds`,
   no id in the answer).
2. LOW, record. One line added at the end of `docs/DECISIONS.md` (the two orders of step 6, the reading of §6.8,
   the new test).

Not changed, for the owner to know: `tools/kpi/test/kpi.test.ts` (the 10 s hook the builder reports) is main's and
was not examined. The new test printed vitest's "close timed out" notice in 3 of about 30 runs, all three in the
two minutes after the check phase ended; exit 0 each time, not seen again in 22 later runs.

## What I ran (all exit 0)

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, after the last change.
- `packages/server/test/api-keys` with the new file and `network/check.test.ts`: 258 passed, 1 skipped.
- `test/api-keys`, `test/network`, `test/request-path`, `limits/status`, `procedures/api-keys`, `public-api`,
  `audit`, `workflows/harden`, `isolation/hosting`, `security/F-12-scrub`, `tools/checks/test/public-api`:
  41 files, 659 passed, 1 skipped.
- The four lowered suites and the two new ones, each alone, for the times above.

Not run, as ordered: the full verify, e2e and the KPI suites.

Rule 7: nothing is copied; no `THIRD_PARTY.md` row is needed.
