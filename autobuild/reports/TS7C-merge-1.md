# TS7C merge 1: independent review of the merge of TS6A and TS7A

Two reviews are joined here: this step's own (verdicts formed first, by reading and by running), and a second one by another model (read only, "approve with findings", none critical or high), whose findings were then checked one by one. Each finding says where it came from. The merger's notes are `autobuild/reports/TS7C-merge-1-notes.md`.

Merges reviewed:
- `676936151`, parents `b028efda4` and `1d8fa6c3a` (TS6A); conflicts in documents and records only
- `a4a1d8d71`, parents `676936151` and `3e2d258fb` (TS7A); conflicts in eight code files, resolved by keeping both sides
- the repair after it, `878703477` (one `update` in migration 3000): right. `platform.databases` has no row security, so the update reaches its rows. The head 97c0c027d of TS6A has the same text of the file.

Files:
- packages/server/src/middleware/rpc.ts: right (refusal first and not reported, then one report, then the lost connection; a refusal cannot be classified as a lost connection or the reverse)
- packages/server/src/app.ts: right (same order in `onError`)
- packages/server/src/index.ts: right (both export blocks)
- packages/server-admin/src/app.ts: right (same order in the interceptor and in `onError`; the audit row is M4)
- packages/server/src/portal/app.ts: right
- packages/server/src/portal/rpc.ts: right
- packages/server/src/portal/signin.ts: right (one write transaction for every address; an error waits for the floor; now tested for the refused connection too)
- packages/server/src/portal/routes/signin.ts: right (the verify waits for the same floor whatever its outcome)
- packages/server/src/auth/unavailable.ts: repaired: `afterSpent` knew only TS7A's error (M1)
- packages/server/src/routes/handoff.ts: repaired: its comment only; the behaviour is M1
- packages/api-contract/src/errors.ts: right (both codes, 503, each with its data)
- packages/api-contract/openapi/v1.json: right (`pnpm api:openapi` writes the same bytes)
- packages/api-contract/test/contract.test.ts: right (the cases of both)
- packages/i18n/locales/en.json: right (no key of either side is missing)
- packages/i18n/locales/ar-XB.json: right (no key of either side is missing)
- packages/db/src/tenant-db.ts: right (`hosting.enter` in every transaction of an app role; the mark sits in `transactionOn`, so in every attempt; now tested on the second attempt after a refusal and after a refetched credential; M3 stays open)
- packages/db/src/platform-api.ts: right (the mark in `authDb().transaction`, beside the registry calls)
- packages/db/src/connection-failure.ts: repaired: the mark was a property that the driver copied to other callers' errors (M2)
- packages/db/src/migrate.ts: right (the refusal with a standby and the database's own id, both kept)
- packages/db/src/index.ts: right
- packages/db/src/testing.ts: right (`dbUrlEnv` and `poolProbe` through `tenantStatement`)
- packages/db/src/dated-parts.ts: right (`sendMoved` of TS7A, the registry ids of TS6A)
- packages/db/test/write-path/exports.test.ts: right (both lists; the wider pattern of TS6A)
- tools/checks/ci-workflow.mjs: right (byte for byte TS7A's, which held main's)
- .github/workflows/ci.yml: right (byte for byte TS7A's; the rules on job `migrate` whole)
- tools/checks/test/ci-workflow: right (the fixtures equal TS7A's)
- docs/contracts/tenancy.md: right (TS6A's text; `tools/contract-frozen.json` matches, 53 files)
- tools/accept/suites.json: right (all four new suites; 12,275 s of 12,600, with extras 16,180 s of 16,200; each lowered timeout was lowered by its own track)
- package.json: right (the scripts of both)
- docs and autobuild/FINDINGS.md: right (every line either track added is there; `docs/acceptance/k3-vs-base.json` and `suites.json` keep the later reading, as such records do)
- deleted files: none in either merge

Findings:
M1 | medium | packages/server/src/auth/unavailable.ts:89-101, packages/server/src/routes/handoff.ts:245-253 | From the merge. A support hand-off spends its token, then the tenant's database refuses the write: the answer was 503 `TENANT_MOVING` with `Retry-After: 30`, although the same address never works again. Seen by running it. Found by both reviews (own; second review F1). Now the 500 of every other failure, reported once; the refusal is not its `cause`, where `hostingRefusal` would find it. `afterSpent` covers the code of a signup in the same way | repaired in packages/server/test/request-path/service-unavailable-signin.test.ts
M2 | low | packages/db/src/connection-failure.ts:24-51 | The mark of a started transaction was a property of the error; the driver answers later callers of a failing pool with copies of it, so one caller's mark turned the 503 of others into a 500. Never the other way round. From the second review (F2), confirmed here with the driver; it stood in TS7A alone | repaired in packages/db/test/connection-failure.test.ts
M3 | low | packages/db/src/tenant-db.ts:278-289, packages/db/src/registry.ts:72-93 | The rest of F2, from the merge: callers that wait for the same sealed pool or credential share one error object, so a mark can still reach another caller. Same safe direction. From the merger's notes and the second review; read, not run | open, TS7C-F2 for TS7CS09a
M4 | low | packages/server-admin/src/app.ts:479 | A staff change that succeeded answers 503 "try again" when the connection for its audit row is refused. Stood in TS7A before the merge. From the second review (F3), confirmed by reading | open, TS7C-F3
M5 | low | packages/server/src/procedures/members.ts:145-173 | "Try again" holds for one transaction, not for one request of several. Stood in both tracks before the merge. From the second review (F4), confirmed by reading | open, TS7C-F4
M6 | low | packages/server/src/middleware/hosting.ts:69-95 | The `Retry-After` of `TENANT_MOVING` is remembered by a request id the client may choose; two requests in flight with one id can swap it. Stood in TS6A before the merge. Found by both reviews (own; second review F6); read, not run | open, TS7C-F6
M7 | medium | packages/db/src/connection-failure.ts:70 | A host name with several addresses that all refuse gives an `AggregateError` without `syscall`: 500 instead of `SERVICE_UNAVAILABLE`. Stood in TS7A before the merge. Own finding, shown with the installed driver | open, TS7C-F7

For the chain session:
- M4 to M7 are faults of the tracks from before the merge, in `autobuild/FINDINGS.md` as TS7C-F3, F4, F6 and F7. None is critical. M7 is worth a repair before the first hosted standby: a hosted database name usually has several addresses.
- With `signin.policy` on, the right emailed code of a member whose tenant is `restored` gets an unreported 500. Seen here in a throwaway test; it is TS6A-F10 already.
- `TENANT_BUSY` after a spent hand-off token stays 429 with `Retry-After`: TS7A decided it. The second review would change it too.
- The second review's F5 (migration 3000 edited in place) is settled.

Not checked:
- `pnpm test:e2e`, `pnpm test:a11y`, `pnpm test:split`, `pnpm accept:run` and the K readings were not run; `pnpm rehearse:standby` was not repeated after the merger's run
- how the sign-in library treats a known and an unknown address when a connection is lost in the middle of a code request (TS7A alone)
- workers and jobs under a refusal or a lost connection; the sealed credentials after a switch-over, which later steps of this track build
