# TS7BS12 · Review

Two problems in the guard, both fixed with a test that fails on the code as it was. One thing left open for TS7BS13.

## Found and fixed

1. **A database could pass as `eu` although its row says `na` (medium, a short race).** `listedRegion` (`packages/db/src/registry.ts`) read the list again only when the cached list was already answered. A list still being read when the id was asked for counted as fresh, although its rows could be older than the database's row. In the control plane an id the environment names then counted as "only the environment names it" and was opened as `eu`; any other id got a wrong `UnknownDatabaseError`. Now every list from before the call, answered or not, is read once more when it does not name the id. Test: `guard.test.ts`, "so is one that was still being read when the id was asked for".
2. **Work left behind by provisioning could run in another region after the scope had ended (medium).** `sealedPool` (`packages/db/src/tenant-db.ts`) asked the guard before the first connection, not after it. A transaction left behind while that connection was opening ran in `na1` once it was up, against "work `fn` leaves behind is refused again". The guard is now asked once more after the connection has authenticated. Test: `guard.test.ts`, "refuses again what still waits for its first connection when it ends".

Also: one line at the end of `docs/DECISIONS.md` for both.

## Left open

- `assertSafeDbRole('client')` (`packages/db/src/role-safety.ts`) opens every tenant URL the environment names, without the guard. An EU deployment whose environment names a North American database therefore connects to it at start-up and in the health routes; it reads the role catalog only, no tenant row. Not changed: the file belongs to TS7BS13, which rewrites this function. That brief says "`eu` as before", so as written it would not close this; TS7BS13 should leave out ids whose listed region is not served here.

## Checked, no change needed

- Client connections in `packages/*/src` and `apps/**`: `openTenantPool` and `tenantPool` are the only ways to a client tenant pool besides the one above. The retry after a refused password passes the guard too. The others are the roles admin, migrator and dispatch, the platform database, or test helpers.
- The scope: named only by `provision.ts` outside `@erp/db`; it does not reach work beside it, nested scopes end one by one, a second copy of the package has none.
- Provisioning: refused in a regional client process before any write; address before the organization; first configuration last; founder repair of T12D whole. When the hostname names the tenant no more, an `na` workspace is refused, not written elsewhere.
- `signup.status`: the only read of another region is `provisionState`; a removed founder gets nothing back, a demoted one no role. `founderAtRedeem` asks for membership.
- `tenants.create`: on `NO_DATABASE` it deletes only the signup id it made itself, while `paid` and without a tenant.
- Answers: `404` after `hostingRefusal` and before the report on the client API, its RPC stage and the portal. Open webhook routes hand the error on to `onError`. The library's organization endpoints that would write another tenant's audit row are closed by the allow-list; accepting an invitation is bound to its own host.
- Moved and edited tests (host-guard, handoff, hosting, loops, unavailable, region-loops, pools, hardening, env-urls, logs): every assertion compared with the version before. None is dropped or loosened. The changed counts in handoff.test.ts are the reads of `provisionState`, as the report says. The two edits outside the brief's list (logs.test.ts, one line in pools.test.ts) only make the region known first.
- No copied file, so no row for `THIRD_PARTY.md`.

## Frozen contract files changed by the step

- `docs/contracts/tenancy.md`: §4.1, the one sentence the brief names, word for word; its hash in `tools/contract-frozen.json` and the CONTRACT line in `docs/DECISIONS.md` agree (`pnpm check`). No file under `packages/*/test/contract/` changed.

## Commands, after the fixes

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test packages/db/test/regions packages/db/test/hosting packages/db/test/registry packages/db/test/env-urls.test.ts packages/db/test/role-safety packages/db/test/write-path`: exit 0, 315 passed (`guard.test.ts`: 22).
- `pnpm test packages/server/test/regions packages/jobs/test/region-loops.test.ts packages/server/test/isolation/regions.test.ts packages/server/test/isolation/logs.test.ts packages/server/test/signup packages/server-admin/test/tenants/region.test.ts`: exit 0, 217 passed.
- `pnpm test:contract`: exit 0 in 1203 s, 66334 passed, 48 skipped.
- Not run, as the brief says: the full `pnpm verify` and `kpi:*`.
