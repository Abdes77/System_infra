# TINBS11 review (independent; did not see the work)

I formed these findings from the brief, the diff `6f0c4cc5..d407351c` and the code around it. I
read the builder's report only afterwards.

## What I checked

- **Grant and feature on each procedure.** All eight procedures have `scope: 'tenant'`, grant
  `customize` and an `effect`: `get` and `list` are `read`, the rest are `change`. The settings
  and channel procedures name `inbox.core` and `inbox.test.receive` names `inbox.test`. The
  handlers refuse a kind whose own key is off with `feature_off`: `create` checks it before
  anything is read, and `update`, `remove` and `test` check it through `managedChannel` after
  the tenant-scoped read. Another tenant's id gives `NOT_FOUND` before the feature check, so
  nothing leaks.
- **Claim before write, and release on failure.** `createChannel` validates, seals the secrets
  and checks the limit first. It then calls `inbox_route_claim` and only after that runs
  `commitChange`. Any throw from the transaction releases the route; a `ROUTE_TAKEN` claim
  releases nothing. The SQL function refuses a claim held by another tenant or by another
  channel of the same tenant. Because of that, the release on a failed write (which checks the
  tenant, not the channel) only ever removes this call's own claim. The primary key on
  `(kind, external_id)` means two tenants can never hold one account at the same time.
  `remove` deletes the row, then releases the route only while it still names that tenant's
  channel. The channel limit is checked again inside the transaction under an advisory lock.
- **Secrets are write-only.** The answers (`channelSummary`), the audit details (names and
  setting keys only), the events, the validation issues (paths and codes) and the logs
  (`scrubError`, codes only) hold no secret value. A row's box is bound to its id, kind,
  account and settings.
- **Host re-check on update.** Any change to `settings` runs `hostIssues` again: the gate's
  socket rules without DNS, plus `resolveTenant` for a self host. A changed IMAP or SMTP host
  needs that server's password in the same call. Settings that cannot be parsed count as a
  changed host. Kept secrets are opened with the old owner and sealed for the new one. The
  version is checked again under `for update`.
- **Rate limit key.** The in-process slot is keyed `${tenantId}:${channelId}`. The recorded
  count reads the tenant's `inbox.channels.test` events for that channel in the last hour.
  `tenant.audit_log` is insert-only for `erp_client` (`0002_base_tables.sql`), so the builder's
  choice to count outbox events instead of audit rows is correct, and it is recorded in
  `docs/DECISIONS.md`. Nothing deletes from `tenant.outbox`.
- **Isolation.** The isolation inputs cover all eight procedures, and the world adds a bound
  inbox and a test channel to each tenant. Pinning the CRM template in both tenants left the
  other cases green.
- **Scope.** No UI was built. The one-line change to `billing-stage/matrix.test.ts` adds the two
  new reads to its list, which makes the test stricter, not weaker. No frozen contract file
  changed and nothing was copied, so `THIRD_PARTY.md` needs no new row.

## Problems found and changes made

1. **Missing test: the recorded count of the rate limit was never exercised (medium; tests
   only).** The existing test sends 11 calls from one process, so the in-process slot alone
   would pass it. Without the database count, the limit across server processes would break
   unnoticed. I added `counts the recorded tests of the last hour, not only those this process
   started` to `packages/server/test/procedures/inbox-admin.test.ts`. It records 10 tests the
   way another process would (`recordChannelTest`), then expects `rate_limited` on the first
   call this process makes. To prove the test can fail, I made the handler ignore `recorded`:
   the test failed. Then I put the handler back.
2. **Missing test: `feature_off` on update, test and remove (low; tests only).** Only `create`
   was tested for `feature_off`. I added a test that stores a mailbox in a tenant without
   `inbox.email` and checks that `update`, `test` and `remove` all answer `feature_off`. It also
   checks that nothing changed: the same version, the same route, and no audit row after the
   create.

There were no code defects to fix.

## Notes for later steps (no change made)

- **TINBS12 (reconcile).** Because the claim comes before the write, a route briefly exists
  with no channel row. The reconcile should skip routes younger than a short grace period
  (`inbox_routes_of` returns `created_at`). Otherwise it could release a claim while the create
  that made it is still running. Re-claiming routes that are missing for active channels would
  repair that, but only on the next day's run.
- **Mailbox squatting (design-level, for TINBS13 or TINBS14 or the owner).** An email channel's
  `externalId` is whatever address the administrator types. Nothing ties it to the IMAP
  username or proves the tenant can log in before the claim. One tenant can therefore claim
  another company's address first, and that company then gets `inbox_route_taken`. This is
  denial of service, not data access, because polling still needs the password. Design D4 does
  not require proof of ownership. If wanted, the fix is to require a successful IMAP login
  before the claim, or to tie the account to the IMAP host and username.

## Commands run

- `pnpm test packages/server/test/procedures/inbox-admin.test.ts packages/api-contract/test/contract.test.ts`:
  passed (16 tests in the step's file after my additions).
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`:
  2 files, 379 tests passed.
- `pnpm verify`: `Test Files 678 passed | 15 skipped`, `Tests 25647 passed | 24 skipped`,
  `verify: ok`, exit 0.
- `pnpm kpi:k1 --gate` (in the background): `K1: 0 leaks (1191 cases, 0 failed; tenant tables
  covered 47 of 47; tenant procedures covered 96 of 96; tenant jobs covered 18 of 18)`, exit 0.

I appended the row the brief asks for to `autobuild/FABLE_OWED.md`.
