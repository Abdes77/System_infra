STATUS: DONE

Step TINB2S15b closes two of the points TINB left open: item 2 (uniform refusals of the hooks) and item 5 (the poll keeps `inbox_route_taken`). Requirements QINB.37 and QINB.38.

## Done when

1. **`pnpm verify` exits 0 within 900 s.**
   - `time pnpm verify` printed `verify: pnpm test ok in 882.7 s` and `verify: ok in 882.8 s`, exit 0.
   - Test run: 891 files passed, 17 skipped; 32,472 tests passed, 30 skipped.
   - New and changed test files, as timed inside that verify:

     | File | Tests | Time |
     |---|---|---|
     | `packages/server/test/inbox/hooks-timing.test.ts` (new, project `node`) | 5 | 1,735 ms |
     | `packages/server/test/inbox/hooks-test.test.ts` | 11 | 3,737 ms (4,241 ms in TINB2S15a's verify) |
     | `packages/server/test/inbox/email/poll.test.ts` | 12 | 7,495 ms |
     | `packages/server/test/inbox/kpi.test.ts` | 1 | 8,875 ms |

2. **The step's four files pass.**
   - Command: `pnpm test packages/server/test/inbox/hooks-timing.test.ts packages/server/test/inbox/hooks-test.test.ts packages/server/test/inbox/email/poll.test.ts packages/server/test/inbox/kpi.test.ts`
   - Output: `Test Files 4 passed (4)`, `Tests 29 passed (29)`, 13.1 s.
   - `hooks-test` and `kpi` get floor 0 through `support.ts`. Their refusal cases take 24 to 85 ms, so they are not slower than before.

3. **`INBOX_KPI=1 pnpm test packages/server/test/inbox/hooks-timing.test.ts` passes and prints the medians.**
   - The repo's vitest setup hides the console of passing tests, so I added `--silent=false`, as TINBS15 and TINBS17 did.
   - Output: `TINB2 refusal timing (100 each, floor 60 ms): median unknown 61.7 ms, badSignature 61.7 ms, refusedTenant 61.8 ms; spread 0.1 ms (target < 5); work p99 unknown 6.0 ms, badSignature 7.9 ms, refusedTenant 5.1 ms, noHooks 8.7 ms`
   - Result: `Tests 5 passed (5)`.

4. **`pnpm kpi:k1 --gate` passes (run in the background).**
   - Output: `K1: 0 leaks (1517 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`, exit 0.

5. **The tests that fail without each change, and the floor's measurement.**
   - **Item 2.** I put `routes/inbox-hooks.ts` back to HEAD, ran `hooks-timing.test.ts`, then restored my version. Four tests failed:
     - "every kind of refusal opens one box, computes one HMAC and waits for the floor; the answers are identical apart from x-request-id" failed with `unknown: expected [] to deeply equal [ 'box', 'hmac' ]`.
     - The not-JSON / no-account / not-UTF-8 test, the valid-request test and the timing test also failed.
   - **Item 5.** I put `inbox/email/poll.ts` back to HEAD, ran `email/poll.test.ts`, then restored my version. One test failed:
     - "keeps inbox_route_taken: a good or failing poll leaves the channel in error and notifies nobody again; only the reconcile claim sets it active (TINB2S15b)" failed with `expected { status: 'active', … } to match object { status: 'error', … }`.
   - **Floor measurement.** `INBOX_REFUSAL_FLOOR_MS = 60`. It is recorded in `docs/DECISIONS.md`.
     - The work of each refusal kind was measured with floor 0, 100 requests each, two runs (`INBOX_KPI=1 … --silent=false`).
     - Known account with a bad signature: p99 8.4 to 8.5 ms.
     - Proven tenant without `inbox.test` (the longest path): p99 9.4 to 12.3 ms.
     - Unknown account and refused tenant: p99 3.8 to 4.6 ms.
     - 60 ms is about five times the largest p99. The later runs (inside verify and the final KPI run) stayed under 11 ms.

## What was built

- **`packages/server/src/inbox/refusal.ts`** (new): the one refusal helper for open inbox routes.
  - `INBOX_REFUSAL_FLOOR_MS = 60`.
  - `NIL_ID` and `DUMMY_SIGNING_SECRET`.
  - A dummy box, sealed at module load with `sealChannelSecrets` for a nil channel. If the keys are missing then, it is sealed again when first used.
  - `openInboxBox(tenantId, channel)` opens exactly one box: the channel's, or the dummy box when no channel or box is known. It catches `SecretsUnavailableError` the way the old route did.
  - `checkSignature(verify)` runs the route's one signature check.
  - `refusal(requestId)` returns the one `401 UNAUTHENTICATED` answer.
  - `refuseAfterFloor(startedAt, requestId)` builds that answer first, then waits until `startedAt + floor`.
  - `refusalFloorMs()` returns the floor in force.
  - Test seam `refusalHooks`:
    - `floorMs`: `number | null`.
    - `onWork` and `onRefusal`: observers of the work and of the refusal timing.
    - Every setter throws unless `APP_ENV=test`, and the stored values are ignored outside `APP_ENV=test` too.
- **`packages/server/src/routes/inbox-hooks.ts`**
  - The clock starts at the top of the handler, before the body is read.
  - `findChannel` now returns the row's box without opening it.
  - The route always calls `openInboxBox` once and `checkSignature` once.
  - Every `401` goes through `refuseAfterFloor`: unknown account, refused tenant (route not found, TINB2S15a), unreadable body, bad signature, channel not active, tenant without the features.
  - Valid requests (`204`, `400`, `503`) and `413` are never delayed.
  - The route's own `DUMMY_SECRET` and `NIL_ID` moved into `refusal.ts`, so there is no second copy.
- **`packages/server/src/inbox/email/poll.ts`**
  - `finishRun` now reads `last_error_code` with the row lock.
  - For a channel in `error` with `ROUTE_TAKEN_CODE`, it writes only the cursor: no status, no code, no notification.
  - `needsWrite` skips such a channel when there is no cursor to write, so no empty audit row is written.
- **Tests**
  - `packages/server/test/inbox/hooks-timing.test.ts` (new):
    - Four refusal kinds plus three unreadable bodies, each with work `['box','hmac']`, one recorded target of `startedAt + INBOX_REFUSAL_FLOOR_MS`, and an elapsed time of at least the floor.
    - All answers identical apart from `x-request-id` (status, sorted headers, body).
    - A valid `204` with the same work and no refusal recorded.
    - The seam refused and ignored under `APP_ENV=production` and under an empty `APP_ENV`.
    - The timing form: 5 refusals of each kind by default, 100 with `INBOX_KPI=1`. In KPI mode the test asserts a spread under 5 ms and a work p99 under the floor.
    - The file undoes its `vi.stubEnv` in a top-level `afterEach` and resets the seam to 0 there.
  - `packages/server/test/inbox/support.ts`: `refusalHooks.floorMs = 0` at module load. This covers every inbox test file and the isolation world (`test/isolation/inbox.test.ts` imports it).
  - `packages/server/test/inbox/email/poll.test.ts`: the new test above. It uses the real reconcile:
    - Another tenant claims the address, so the channel is taken and notified once.
    - A good poll, an idle poll (no audit row), a reconcile, a failing poll and a good poll follow. The channel stays taken and nobody is notified again.
    - The route is released and the reconcile's claim sets the channel `active`.
- **`docs/DECISIONS.md`**: three lines.
  - The required reuse line with the floor's measurement.
  - The poll leaves a route-taken channel wholly alone.
  - Why the seam has observers.

## Reuse (rules 14 and 15)

No search: nothing here is generic or standard. I extended TINB's hook and poll and reused `sealChannelSecrets` and `openChannelSecrets`. Nothing was ported or copied, so `THIRD_PARTY.md` needs no row.

## Deviations

- **The seam has `onWork` and `onRefusal` besides `floorMs`.** The brief asks the test to prove the work and the floor "through the seam", and these let it observe both with no real sleep. They follow the same `APP_ENV=test` rule as `floorMs`.
- **The `hmac` work is recorded where the route makes its one signature check (`checkSignature`).**
  - The test adapter computes the HMAC whenever the timestamp is fresh.
  - A missing or stale timestamp returns before the HMAC. That depends only on the request headers, never on the account, so it reveals nothing.
  - All tests send fresh timestamps.
- **The poll does more than "never sets it active":** for a route-taken channel it also keeps the code when a poll fails. Without that, a failing poll would overwrite `inbox_route_taken` and a later good poll would set the channel active (DECISIONS line).
- **The KPI run of `hooks-timing.test.ts` needs `--silent=false` to show its line.** The repo's vitest setup hides the console of passing tests. The KINB tests had the same need.
- **The timing part also measures the work alone (floor 0) of all four kinds.** In KPI mode it asserts each p99 stays under the floor, which keeps the floor's justification checked.

## Skipped

None. No live check is involved.

## UI deferred

None. This step has no screen.
