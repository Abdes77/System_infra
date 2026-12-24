# TS7BS16 · Review

No hole and no source error found. Two gaps in the cases, both low, closed in `packages/server/test/isolation/regions.test.ts` (still 17 titles; no assertion removed or loosened). No frozen contract file was changed, by the step or by me.

## Found and fixed

1. **Low, honest tests: the hand-off cases were no real attack on another tenant's host.** The person had no workspace in the other region, so with the tenant test of `routes/handoff.ts` taken out the membership test still refused them, and the support case failed only on `403` instead of `404`. The member's case never tried a token on another tenant's host.
   - Each owner is now a member of a workspace in both regions, which is the person who could gain something.
   - The member's case redeems a second hand-off on the host of their EU workspace: `404`, no cookie, token spent, no session, nothing asked of `na1`.
   - With the tenant test of `redeemSupport` or of `redeemSelf` taken out alone, the case fails. This answers note 2 of the builder's report: each test is needed alone. For the support hand-off the platform function then still refuses the session (`AUTH_HANDOFF_MISMATCH`, a `500`), so there is a third barrier.
2. **Low, a way without a case: the platform address showing a person their workspaces and devices.** `tenants.mine`, `signin.account` and `signin.devices` in the EU for a member of a `na` tenant answer `200` and touch nothing of `na1`. Added to the member's case.

## Rules I took out myself, one at a time

Each made its case fail; every source file was put back (`git status` shows none changed).

- `middleware/host.ts`: the `refusedHere(ref)` line (7 cases), the line for the hostname's own tenant behind a preview name (2)
- `portal/host.ts`: `refusedHere` (2)
- `packages/db/src/tenant-db.ts`: `assertServedRegion` (3)
- `packages/db/src/region-scope.ts`: the refusal of a regional client process (1)
- `app.ts`: `wrongRegionRefusal` in `onError` (1)
- `auth/handoff.ts`: both tests of `handoffPolicyFor` (1 each)
- `routes/handoff.ts`: the tenant test of each kind (1 each)

Not repeated: the SQL rules and those of provisioning, signup and the cron. For these I rely on the builder's table.

## Checked, no change needed

- The lists: I printed what the routers mount. Every host route, sign-in route and portal route is in a case, and the procedures come from both contracts. The open `GET` routes are health, readiness, the cron, the OpenAPI document and the default design; none names a tenant.
- The platform address: no other code there opens a tenant's database for a person of another region. Invitations can be accepted only on their tenant's own host; rejecting one is not on the allow-list.
- The OAuth callback has no case, as the builder says. It reads the platform's state row, opens no tenant database and redirects to the tenant's own host, whose finish route is covered.
- THREAT_MODEL RG-1 to RG-6: the tests, functions and the row CF-TS7B-1 they name exist, and the controls match the code I read. The four DECISIONS lines match the code. No copied file, no second implementation.

## Commands, after the changes

- `pnpm test packages/server/test/isolation/regions.test.ts`: exit 0, 17 passed. Together with `packages/server/test/regions` and `packages/db/test/regions/guard.test.ts`: exit 0, 173 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, 53 files.
- Not run, as the brief says: the full `pnpm verify` and `kpi:*`.
