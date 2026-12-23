STATUS: DONE

# TADMS13a · The states of a request

Built in lane 4: the work is uncommitted, and there is no `save` and no full `pnpm verify` (lane rules). Every command ran through
`lane.sh run 4`.

## Done when

- `request.test.ts` and `reasons.test.ts`:
  `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/request.test.ts
  packages/server/test/advertising/managed/reasons.test.ts` -> `Test Files 2 passed (2)`, `Tests 96 passed (96)`, `tadm-checks tests: ok`.
  - Every row of the table: 29 moves, each with one row, one audit entry and one event, and the two that begin a new round. The other
    50 of the 81 pairs are refused before the database is asked, `from` equal to `to` among them.
  - Two connections that claim one row at once: one wins and the other gets `RequestMovedError`, 50 rounds, 100 audit rows.
  - `attempt` counts a claim; `unsent` takes it back.
  - Tenant B reads and moves nothing of A (M1-11, for every exported function that takes a transaction and an existing row).
  - `barred_at`: four ways into `refused`, eight closings by staff, the same but `unknown` by the job, a wish during leaving, staff
    closing what has already ended.
  - `beginAgain` on a row with every column filled but `reason` (the table's check forbids it outside `waiting`) and `barred_at` (it
    forbids the round). Every column that the database has is compared with an entry; a column without an entry fails. The next
    attempt starts with `paused_seconds` 0.
  - `reasons.test.ts`: the order, each reason alone, none, and a missing fact.
- `node autobuild/steps/tadm-checks.mjs attacks --step TADMS13a` -> asked for 2 (M1-11, M7-6), `tadm-checks attacks: ok`, exit 0.
- `node autobuild/steps/tadm-checks.mjs free` -> `free: 12 files read`, ok, exit 0.
- `node autobuild/steps/tadm-checks.mjs contract` -> `contract: 2 copies`, ok, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0 each.
- `node autobuild/steps/tadm-checks.mjs scope TADMS13a` -> ok, exit 0.

Rule 14: platform-specific code (a tenant's rows, audit and outbox), so no package was searched for. Used what exists: `commitChange`,
`getTenantDb`, `newId`, `createTestTenant`, `purgeTenant`, and `inTenant` and `insertSql` of `packages/db/test/contract/support.ts`.
Nothing copied.

Deviations:
- `newRequest` and `beginAgain` take an optional `reason`. The table's check wants one in `waiting` and the brief's signature has
  none; without it the reason is `not_started`.
- `beginAgain` takes `round`, the round that ended. The marker is made from the round number, so a late worker would otherwise begin
  round 3 with the marker of round 2.
- `moveRequest` has three more members: `closedBy` (required for `leaving` and `left`), `unsent` and `sentAt` (both optional).
- Added beside the named functions: `changeReason`, `wantRequest`, `barRequest`, `noIdentity`, `newRequestChange`,
  `beginAgainChange`, `moveAudit`, `moveEvent`. The rules for `reason_since` and `barred_at` have writes that are not moves.
- Size: about 1,600 lines instead of 770. About 200 are the row type with its column list and the column table of the test. I saw no
  clean cut.

Also changed: none.

Provides: `managed/reasons.ts` (`firstReason` and the list of reasons), `managed/request.ts` (reading, moving and beginning requests) and `support.ts` for tests:

- `managed/reasons.ts`: `REQUEST_REASONS`, `type RequestReason`, `HAND_REASONS`, `type ReasonFacts = Readonly<Record<RequestReason,
  boolean>>`, `isRequestReason(value)`, `firstReason(facts): RequestReason | null` (throws when a fact is missing).
- `managed/request.ts`, types and data: `RequestPlatform`, `RequestState`, `REQUEST_STATES`, `TRANSITIONS`, `RequestRow`, `RequestSet`,
  `RequestMove { before: RequestRow | null; after: RequestRow }`, `MoveInput`, `NewRequestInput`, `BeginAgainInput`, `RequestMoveError`
  (`code: RequestMoveCode`: the move is not allowed), `RequestMovedError` (another was first).
- Reading: `readRequests(db): Promise<RequestRow[]>`, `readRequest(db, platform): Promise<RequestRow | null>`, `lockRequest(tx, platform):
  Promise<RequestRow | null>`.
- In the caller's transaction, null when another was first or there is no row:
  - `moveRequest(tx, { platform, from, attempt, sentAt?, to, set, unsent?, closedBy?, now }): Promise<RequestMove | null>`
  - `newRequest(tx, { platform, marker, wantedBy, reason?, now })` and `beginAgain(tx, { platform, round, marker, reason?, now })`, both
    `Promise<RequestMove | null>`
  - `changeReason(tx, { platform, reason, now }): Promise<RequestMove | null>`; null also when the reason is the same
  - `wantRequest(tx, platform): Promise<RequestRow | null>`, for `wantAccount` only: `wanted_by` `asked`, `barred_at` null
  - `barRequest(tx, { platform, now }): Promise<RequestRow | null>`, for `accounts.close` on a request already `leaving`, `left` or `refused`
- Whole changes for `commitChange`: `requestChange(actor, MoveInput)`, `newRequestChange(actor, NewRequestInput)`,
  `beginAgainChange(actor, BeginAgainInput)`, each a `Change<RequestMove>`. Beside other writes: `moveAudit(move)`, `moveEvent(move)`.
- Patches: `claimColumns(now)`, `noIdentity(now)` (the columns of contract section 6, point 18, without a Page).
- `test/advertising/managed/support.ts`: `NOW`, `later(minutes)`, `actor`, `managedTenant()` (`put`, `raw`, `audit`, `events`),
  `inTx(db, fn)`, `purgeManagedTenants()`.

What the next builders must know:
- TADMS14: a move to `sending` writes `sent_at`, `attempt` + 1 and the claim columns by itself. Pass `unsent: true` for `not_sent`,
  and pass `sentAt` of your own claim with every answer: `attempt` repeats after an unsent claim and in a new round.
- TADMS14, TADMS15b, TADMS15c: a move never changes or clears an `external_id` that is there, and a request that has one is not sent
  (`account_exists`). After `unclear` with an id in the row (M5-1), `again` must adopt that account, or clear the id in a write of its
  own first; otherwise the claim throws.
- TADMS23a: in `waiting` with `unclear` the `external_id` can be another tenant's account (M5-1). Such a request closes through
  `leaving` as well, so closing must act only on an account that has a row of this tenant, never on `external_id` alone. A leaving
  that began before the account was `made` cannot be cancelled.
- TADMS13c: that no managed account of the platform is still open is not checked by `beginAgain`; the caller asks.
- TADMS16a: `beginAgain` clears the columns of the Page itself and puts the old Page into `identity_wanted` as `{ id, name, proof, at }`;
  `name` is null unless it was known there. It does not touch the route.

Lines for docs/DECISIONS.md:
- TADMS13a: a move to `leaving` or `left` says who closed it (`closedBy` `staff` or `job`), because Q41.1220 sets `barred_at` for `accounts.close` and not for a leaving the job began or a request without a place; `unknown` to `left` takes `staff` only (`force`).
- TADMS13a: `moveRequest` refuses what would leave an account behind or make a second one: `left` from `waiting`, `ready` or `refused`, a claim, `ready` after a call, and a new round after `refused`, each while `external_id` is set; and any move that changes an `external_id` that is there. Q41.1220 says "no account exists" and "certainly nothing was made" for these rows.
- TADMS13a: a cancelled leaving goes back to `open` when the account was open before, else to `made` when it was made; never while `barred_at` or `close_sent_at` is set (Q41.1252).
- TADMS13a: a request is written with the reason `not_started` until the job has looked, unless the caller names one: 4120 wants a reason in `waiting`.
- TADMS13a: a claim whose call never went out is taken back (`attempt` - 1); `sent_at` becomes null when nothing was sent in this round, else it stays at the claim that was taken back.
- TADMS13a: a new round without a Page keeps a Page that was named and refused in `identity_wanted`, so that nobody is asked twice; with a Page, the old Page takes that place, as contract section 6, point 17 says.
- TADMS13a: the audit row of a move has the object kind `ads_account_request` with the platform as its id.

Lines for autobuild/FINDINGS.md: none

Skipped: none

Verify: exit 0 in 1450 s (1560 test files, 59702 tests)
