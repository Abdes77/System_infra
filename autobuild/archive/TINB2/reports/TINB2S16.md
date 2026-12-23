STATUS: DONE

# TINB2S16 · Mailbox ownership proof before an email route is claimed

## Done when

1. **`pnpm verify` exits 0 within 900 s.** I ran `pnpm verify` in the background and timed it. The result was `verify: ok in 906.6 s` and exit 0. The tests: 891 files passed, 17 skipped; 32,486 tests passed, 30 skipped. That is 6.6 s over the brief's 900 s, but under `verify_timeout_s: 1000` in `autobuild/plan.json` (see Deviations).
   - An earlier run failed in `packages/server/test/email/union.test.ts`. That test lists every `sendEmail` caller, and the new caller was missing. I fixed it as described under Deviations, then ran verify again (the result above).
   - Durations of the files this step touches, from the verify run:

     | File | Tests | Time |
     | --- | --- | --- |
     | `ownership.test.ts` (new) | 9 | 3,620 ms |
     | `poll.test.ts` | 12 | 7,013 ms |
     | `inbox-admin.test.ts` | 17 | 9,384 ms |
2. **`pnpm db:migrate` and `--target test` twice each, and `pnpm check:migrations`.**
   - The first `pnpm db:migrate` printed `applied tenant/3614_inbox_channels_verification.sql to erp_dev`. The first test run applied it to `erp_test`.
   - After that, `pnpm db:migrate` twice and `pnpm db:migrate --target test` twice each printed `migrate: ok, 0 file(s) applied`.
   - `pnpm check:migrations` printed `migrations ok: 99 migration files`, exit 0.
3. **`pnpm test` of `ownership.test.ts`, `poll.test.ts`, `inbox-admin.test.ts` and `api-contract/test/contract.test.ts`:** `Test Files 4 passed (4)`, `Tests 52 passed (52)`.
4. **`pnpm test` of `isolation/procedures.test.ts` and `billing-stage/matrix.test.ts`:** `Test Files 2 passed (2)`, `Tests 526 passed (526)`. Before that I ran the isolation suites, `packages/server/test/inbox` and `packages/db/test` together: 98 files and 3,206 tests passed.
5. **KPI gates** (run in the background, one after the other):
   - `pnpm kpi:k1 --gate`: `K1: 0 leaks (1521 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 132 of 132; tenant jobs covered 32 of 32)`, exit 0.
   - `K4_STEP=TINB2S16 pnpm kpi:k4 --gate`: `K4: 0 failed of 5113 requests (60/s over 85 s …); jobs: 1534 events counted, 0 lost, 0 run twice; … target met`, exit 0.
6. **The ownership test fails when the claim is moved back before the proof.** I patched `createChannel` so that it claimed the email route before writing the row, the way it worked before this step, and ran `pnpm test packages/server/test/inbox/email/ownership.test.ts`. Then I restored the file byte for byte (checked with `cmp`). The patched run gave `Tests 6 failed | 3 passed (9)`:
   ```
   × create writes the channel unverified, claims nothing and sends one message …   AssertionError: expected { …(2) } to be null
   × two tenants may claim one address; neither holds it until the poll finds the token …   ValidationError (inbox_route_taken for the second tenant)
   × a wrong token, a forged sender or an expired token proves nothing; the right one later does   AssertionError: expected { …(2) } to be null
   × update cannot activate an unverified channel, and remove releases nothing   AssertionError: expected { …(2) } to be null
   × sends at most 5 messages a day to one address across every tenant   ValidationError
   × sends nothing to an address on the suppression list   AssertionError: expected { …(2) } to be null
   ```

## What was built

- **Migration and schema.** `packages/db/migrations/tenant/3614_inbox_channels_verification.sql` replaces `inbox_channels_status_check` in one transaction so it also allows `unverified`. It adds three nullable columns: `verify_hash`, `verify_sent_at` and `verify_expires_at`. The Drizzle schema in `packages/db/src/schema/tenant.ts` matches.
- **`createChannel` for an email channel** (`packages/server/src/inbox/channels/store.ts`):
  - The row is written `unverified` and claims no route.
  - The token is 128 random bits (`randomBytes(16)`, base64url). Only its SHA-256 is stored, and it is valid for 24 hours.
  - Before anything is written, `planProof` reads the tenant's suppression list (`checkEmailSuppression`). It then counts three daily limits with `countRequest(authDb(), 'auth', …)`: 5 per channel, 5 per address across every tenant (keyed by the SHA-256 of the lower-cased address) and 20 per tenant.
  - After the commit, with no transaction open, the message is sent by `sendEmail({ platform: true, …mailboxProofMessage(address, token), idempotencyKey: 'inbox.verify:<id>:<verify_sent_at>' })`. Its subject and text come from the catalog (`inbox` namespace, `verify.subject` and `verify.text`).
  - If the send fails, the token is cleared and `last_error_code` is set to `send_failed`.
  - A suppressed address gets no message: the row is written with `last_error_code` `suppressed`.
- **The poll** (`packages/server/src/inbox/email/poll.ts`):
  - It loads `unverified` channels too. For each one, `proveMailbox` reads only the mail that arrived since `verify_sent_at`. The start is found with the poll's existing Date search (`restartAfter`), 10 minutes earlier to allow for clock skew, and the reading is bounded by the run's slice. The search position is kept in the cursor.
  - It accepts only a message whose From is the platform sender (`platformFrom()`) and whose subject holds a token with the stored hash, compared with `timingSafeEqual`.
  - When found and not expired, it calls `inbox_route_claim`. One change then sets the channel `active`, clears the `verify_*` columns and puts the cursor after the verification message.
  - On `ROUTE_TAKEN` the channel stays `unverified` with `inbox_route_taken`, and the next run tries the claim again.
  - Nothing of an unverified mailbox is staged. A channel that turns `unverified` during a run stages nothing more: `refuseUnverified`, `for share` inside the staging change, then `ChannelUnverifiedError`.
- **New procedure `inbox.channels.verify`.** It takes `{ id }` and answers `{ state }`. Contract: grant `customize`, feature `inbox.core` plus the kind's own key, `effect: 'change'`.
  - With a valid token it reads the mailbox now, with no transaction open.
  - Without one, it sends a new token.
  - A test channel needs no proof and answers `verified`.
  - Other parts: the handler is in `procedures/inbox.ts`, the isolation input in `isolation-inputs/inbox.ts` (B's id gives `NOT_FOUND`), and the status enum gains `unverified`.
- **`update` and `remove`.**
  - `update` refuses any `status` on an `unverified` channel (`inbox_unverified`).
  - A verified mailbox whose IMAP host or user changes goes back to `unverified`, and its cursor is reset. Its route is released with `inbox_route_release_channel` and a new message is sent.
  - `remove` of an unverified channel releases nothing.
- **Docs.** `verify` and one clause were added to the `inbox.channels` row of `docs/ARCHITECTURE.md` "## 10. API contracts". Seven lines were added to `docs/DECISIONS.md`, including the required reuse line and the test-kind line.
- **Tests.**
  - `packages/server/test/inbox/email/ownership.test.ts` (new) covers each case the brief lists. It uses two in-memory mailboxes, the real one and a squatter's server, routed by IMAP host, and the platform mail captured by the test provider.
  - `packages/server/test/inbox/support.ts` has two new helpers:
    - `addVerifiedEmailChannel` writes the row a finished proof leaves, with its route.
    - `deliverVerification` and `arrivedRaw` run the real flow.
  - `poll.test.ts` now uses `addVerifiedEmailChannel`. Each channel gets its own address on the business's domain, because routes are unique across tenants, and the routes are released in `afterAll`. The route-taken case uses `route: false`.
  - `inbox-admin.test.ts` runs the real proof through `inbox.channels.verify` (`pending`, then `verified`). It also shows that `update` cannot activate the channel, and it adds `inbox.channels.verify` to the list of procedures checked for who may call them.
  - No assertion was loosened. The expected audit trails now include the proof's `inbox.channels.verify` rows.

## Deviations

- **Verify time.** The brief says 900 s and this step's verify took 906.6 s. `verify_timeout_s` in `autobuild/plan.json` is 1000 (an owner decision for TINB2). The earlier TINB2 steps measured 882.8 to 969.3 s on this machine. This step adds one file of 3.6 s, run in parallel. I did not raise any limit.
- **Files outside Owns, changed only to wire the work in:**
  - `packages/server/src/adapters/email.ts` now exports `platformFrom()`. It reads EMAIL_FROM with the same default as before, so the poll accepts the same sender the adapter sends from.
  - `packages/server/test/email/union.test.ts` enumerates every `sendEmail` caller. I added the new caller there, as its comment asks, with `platform:mailboxProofMessage`. Nothing was loosened; there is a DECISIONS line for it.
- **The rate-limit outcome is not in the brief's state enum.** When a limit is used up, the call is refused with `VALIDATION` `rate_limited` before anything is written: `create`, `verify`, and an `update` that needs a new proof. There is a DECISIONS line for it.
- **`update` refuses any `status` on an `unverified` channel, not only `active`.** Otherwise a channel could be set `paused` and then `active`.
- **`update` refuses with `CONFLICT` when the status changed since it was read.** The proof's activation does not bump `version`, the same as the poll's status changes.
- **Not done, outside Owns:**
  - The send job (`inbox/send/job.ts`) does not stop replies from an `unverified` channel. Such a channel has no new inbound mail, but conversations from before an IMAP change could still be answered through its SMTP.
  - The reconcile (`routes.ts`) does not release a route whose channel exists but is `unverified`. Such a route can only come from a proof cut off between its claim and its write. A DECISIONS line covers this.

Skipped: none. All checks run locally against the fake email provider and the fake and local IMAP servers. No account was needed.

Rule 14/15 search: none. This is platform-specific work (tenant isolation, route ownership), and the source repository proves mailboxes only through OAuth. It reuses `sendEmail`, the email poll and its `restartAfter`, the fake IMAP transport, `countRequest`, `checkEmailSuppression`, `inbox_route_claim` and `inbox_route_release_channel`. No second mail sender or poll was written.

UI deferred (for the trunk's `autobuild/UI_DEFERRED.md`):
- TINB2 · TINB2S16 · "Verify mailbox" screen. It shows an email channel `unverified` (with `lastErrorCode` `suppressed`, `send_failed` or `inbox_route_taken`) and explains that a confirmation message went to the address. A "Check now / Send again" button calls `inbox.channels.verify` and shows its `state` (`verified`, `sent`, `pending`, `taken`, `suppressed`) or `rate_limited`. Procedures: `inbox.channels.list`, `inbox.channels.verify`, `inbox.channels.update`.
