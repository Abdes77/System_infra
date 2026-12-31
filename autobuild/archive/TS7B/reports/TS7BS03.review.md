# TS7BS03 review · The host stage answers only tenants of the deployment's region

One problem found and fixed. No frozen contract file was changed.

## Found and fixed

1. **Low (outside production only), tenant isolation: a preview name bypassed the guard for the tenant of the hostname.**
   The builder's report named this from reading the code; I confirmed it with a request. On the hostname of a `na` tenant with
   `?__tenant=<eu tenant>`, `hostStage` guarded only the preview tenant, while the sign-in library takes its tenant from the hostname
   (`tenantOfHost`): `POST /api/auth/email-otp/send-verification-otp` answered `200` in the EU for the `na` tenant's address.
   - `packages/server/src/middleware/host.ts`: when a preview name is honoured, the hostname is looked up too (same resolver and cache), and the
     same `404` is answered when it belongs to a tenant of another region, closed or active. Production honours no preview name, so its request path is
     unchanged. The portal stage needs nothing: nothing behind it looks a hostname up again.
   - `packages/server/test/regions/host-guard.test.ts`: 4 new cases (hostname and custom domain, query and header, all member routes and the code
     route, the hand-off token not spent, a closed tenant, and controls that still answer). With the fix switched off all 4 fail.
   - `docs/DECISIONS.md`: one line.

   The third point under "What this step does not close" in the builder's report, and the same point in its `For THREAT_MODEL:` line, are therefore closed.

## Checked, no change

- Every way a hostname becomes a tenant (`resolveWorkspace`, `resolveTenant`, `resolve_host`, `portal_domain_resolve`): the member stage, the workspace alias and
  the portal stage end at the guard. The sign-in library runs behind the member stage. The connector, channel, link and OAuth-callback lookups only compare
  ids or build a link. Still open, as the builder reported: the sign-in options and `tenants.handoff` on `app.<domain>` (TS7BS03b), and the open webhook
  routes, whose tenant comes from the request's data (TS7BS12).
- The guard runs before the staff gate, front door, tenant state, usage and session, on both APIs.
- The log line prints `APP_REGION` as it is set, but an unfit value never gets there: both APIs answer 503 before the host stage. No hostname, path or query is logged.
- The log reuses `createMemoryRateLimiter`. Its window is the clock minute, so two lines of one tenant can be less than 60 s apart; recorded in DECISIONS, accepted.
- The tests compare whole answers with an unknown host's and count database calls; the served cases show that the probe sees what it must.

## Commands

- `pnpm test packages/server/test/regions/host-guard.test.ts packages/server/test/portal/host.test.ts packages/server/test/request-path packages/server/test/tenant-domain`: exit 0, 297 passed.
- `packages/server/test/{regions,portal,request-path,tenant-domain,front-door,isolation,security,workspace,auth}` and `handoff.test.ts`: exit 0, 3466 passed (run
  with the fix, before the closed-tenant case was added to the test file).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says: the gate runs it.
