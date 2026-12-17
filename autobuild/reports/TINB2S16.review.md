# Review of TINB2S16: mailbox ownership proof before an email route is claimed

Reviewed `git diff 71a473e8..a66248d4` against the brief, as an independent review (Opus at high). I read the builder's report only after my own review.

## Problems found

1. **An IMAP change during a proof could activate a mailbox that was never proven.** Severity: SHOULD. This is a consistency gap, not a way to squat an address.
   - **What happened.** `proveMailbox` (`packages/server/src/inbox/email/poll.ts`) reads the channel row, then talks to the mail server with no transaction open. Meanwhile an administrator can change the IMAP host or user of an `unverified` channel; that keeps the token and only resets the cursor. The proof then found the token on the old server and activated the channel with its `verify_hash` check alone. The result was an `active` channel whose current IMAP mailbox had never been proven. This breaks "a changed IMAP host or user needs a new proof".
   - **Why it does not allow squatting.** The old server must already have received mail sent to the address.
   - **Fix.** The activation `update` also requires `settings -> 'imap'` to equal the IMAP settings the proof read. When they differ, nothing is activated, the stale claim is released (the existing path), and the next poll searches the new server.
   - **Test.** Added to `packages/server/test/inbox/email/ownership.test.ts`: "a proof that read the mail server of before an IMAP change activates nothing". Without the guard it fails with `expected 'verified' to be 'pending'`. I checked this by turning the clause into a no-op, then restored it.
   - **Record.** One line added at the end of `docs/DECISIONS.md`.

## Checked, no change needed

- **Nothing before the proof.**
  - Email `create` writes `unverified` and claims nothing.
  - The reconcile claims only `active`/`error` channels (`RECEIVING`), so it never claims for an `unverified` one.
  - The poll sends `unverified` channels to `proveMailbox` only, which stages nothing.
  - Every staging and skip write passes through `refuseUnverified` (`for share`), and `finishRun` skips a channel that turned `unverified`.
  - `test` and `recordChannelTest` never write a status.
  - `remove` of an unverified channel releases nothing.
- **The token.**
  - It is 16 bytes from `randomBytes`, sent as base64url. Only its SHA-256 is stored, and it is valid for 24 hours, checked both before and after the mailbox read.
  - Hashes are compared with `timingSafeEqual`, and every candidate in the subject is compared.
  - It is accepted only from the `platformFrom()` address. A forged `From` header still needs the secret token, which goes only to the claimed address.
  - The token and its hash are never in `channelSummary`, an answer, an audit row or an event. Only codes are logged. Platform mail has no tenant-readable log row.
- **No status path around the proof.** `update` refuses any `status` on an unverified channel (`inbox_unverified`). Its `CONFLICT` check on a status that changed since the read stops it writing `unverified` over a proof that just activated the channel.
- **Re-proof.** A verified channel whose IMAP host or user changes goes back to `unverified`: new token, cursor reset, route released with `inbox_route_release_channel`, new message sent.
- **Limits and suppression.**
  - Three `countRequest(authDb(), 'auth', …)` limits: 5 per channel, 5 per SHA-256 of the lower-cased address across tenants, 20 per tenant. All are counted before the send.
  - `checkEmailSuppression` is read first.
  - Each limit and the suppressed case has a test.
- **Isolation.** `inbox.channels.verify` goes through `managedChannel`, so B's id is `NOT_FOUND`; the isolation input was added.
- **Reuse.** The step reuses `sendEmail`, the fake IMAP server, the poll and `inbox_route_claim`. There is no second mail sender and no second poll.
- **Other.**
  - The contract and the ARCHITECTURE row match.
  - The migration replaces the status check and adds nullable columns.
  - No frozen contract file changed.
  - No copied files, so `THIRD_PARTY.md` needs nothing.
  - The test changes keep their assertions; the audit index moved from 4 to 6 because the proof adds two `inbox.channels.verify` rows.

## Notes, not changed (outside the brief, or by its design)

- **No call limit on `verify`.** Each call with a valid token opens one IMAP connection to a host that passes the egress gate. `test` has 10 an hour. A later step may want the same limit for `verify`.
- **Limits counted before a write that may still fail.** A refused `create` (channel limit, `secrets_unavailable`) still uses up one count. And because the limits are counted in the order channel, address, tenant, a tenant that has used up its own limit still counts one against the address's limit on each try. Either way, one tenant can use up an address's 5 messages a day for everyone, as the brief's cross-tenant limit implies.
- **The search can miss the message.** It starts at a binary search over `Date` headers (`restartAfter`). A late-delivered old-dated message above the verification message can push the start past it. The proof then waits for a new token. This is a delay only, never a false proof.
- **Replies can still be sent.** An email channel moved back to `unverified` can still send replies in its existing conversations, because the send gates do not check `unverified`. It reads nothing, so this is outside this step.

## Commands run

- `pnpm verify`: exit 0, `verify: ok in 911.7 s`. The first run failed `pnpm lint` on the import order of my test edit; I fixed it with `biome check --write` and ran verify again.
  - 911.7 s is over the brief's 900 s. The builder measured 906.6 s, and `verify_timeout_s` in `autobuild/plan.json` is 1000. The new test adds about 0.4 s to `ownership.test.ts`, whose 10 tests take 4.4 s.
- `pnpm test packages/server/test/inbox/email/ownership.test.ts packages/server/test/inbox/email/poll.test.ts packages/server/test/procedures/inbox-admin.test.ts packages/api-contract/test/contract.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`: 6 files, 579 tests passed.
- `pnpm check:migrations`: ok.
- `pnpm kpi:k1 --gate`: 0 leaks (1521 cases), exit 0.
- `K4_STEP=TINB2S16 pnpm kpi:k4 --gate`: 0 failed of 5103, target met, exit 0.

## Files changed by this review

- `packages/server/src/inbox/email/poll.ts`: the activation also requires the IMAP settings the proof read.
- `packages/server/test/inbox/email/ownership.test.ts`: one new test.
- `docs/DECISIONS.md`: one line.
- `autobuild/FABLE_OWED.md`: the owed row the brief asks for.
- `docs/KPI_LOG.md` and `autobuild/kpi.json`: written by the K4 run.
