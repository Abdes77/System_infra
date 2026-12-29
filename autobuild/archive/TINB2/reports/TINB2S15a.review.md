No changes needed.

Independent review of TINB2S15a (diff 230de158..eb288bd1), done on Opus at high. I formed these findings before reading the builder's report. I changed no product or test code. My only edits are the row the brief asks for in `autobuild/FABLE_OWED.md`, and this report. The K4 run also rewrote `autobuild/kpi.json` and added a line to `docs/KPI_LOG.md`.

What I checked:

- **Item 3: `inbox_route_find` (platform migration `3610_inbox_routes_safety.sql`).** The signature `(text, text)` is unchanged. So are the answer `TABLE(tenant_id uuid, channel_id uuid)`, `stable`, `security definer`, the owner `erp_migrator`, the search path `pg_catalog, platform, pg_temp` (`pg_temp` last) and the grants (erp_client and erp_admin, none to public). `inbox-routes-2.test.ts` asserts all of these from `pg_proc`. The function answers a row only when `t.status = 'active'` and the stage from `platform_api.billing_stage` is not `shut`. The stage is computed by the existing function and not a second time, so there is no duplicate. The function reads only the platform schema. Its one caller is the test hook (`routes/inbox-hooks.ts`), and a refused tenant now takes the unknown-account path: dummy secret, then `401`.
- **Item 4: `inbox_route_release_channel`.** It deletes a row only where tenant, kind, account id and channel id all match, so it cannot delete another tenant's route or another channel's. It is plpgsql, a definer, has `pg_temp` last and qualified types, and has the same grants as `inbox_route_release`. The TypeScript side, `client-role.extras.json`, the CF-8 entries in `SURFACE` and in `docs/THREAT_MODEL.md`, and the isolation input that swaps tenant, account and channel are all present. `reconcileRoutes` passes the channel id it read. `removeChannel` no longer does find-then-release. That also fixes a gap: with the new `_find`, removing a channel of a shut tenant would otherwise not have released its route. `inbox_route_release` is still used where a failed create is rolled back (`store.ts` line ~482); that is TINB code and outside this step.
- **Item 6: tenant migration `3613_inbox_messages_command_idx.sql`.** The first line is `-- erp:no-transaction`. It uses `create index concurrently if not exists` on `(tenant_id, command_id) where direction = 'out'`, which matches the `earlierOf` query in `outbound.ts`. The test checks that the index is valid in every tenant database, and that `explain` uses it on 5,000 rows inside a transaction that is rolled back.
- **Reverting one guarded line per item, then restoring it:**
  - Item 3: I removed the `billing_stage` condition from `_find` in the test database. Two tests failed: "answers nothing past the shut date…" in `inbox-routes-2.test.ts` and "a shut tenant's account answers 401…" in `hooks-test.test.ts`.
  - Item 4: I changed `reconcileRoutes` back to `inbox_route_release`. "two overlapping runs with a new claim for a new channel between them leave the new route in place" in `reconcile.test.ts` failed.
  - Item 6: I dropped `inbox_messages_command_idx`. Both index tests in `inbox-routes-2.test.ts` failed: the one that checks it exists and the one that checks `explain` uses it.
  - After each revert I restored the change and checked that it was back.
- **Tests:** no test was weakened. `inbox-tables.test.ts` now also holds the new function to the definer rules, which makes it stricter. `contract.ts` gained the new interface method, a wiring change. No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row. The DECISIONS line the brief names is present.
- **Commands run:**
  - `pnpm db:migrate` and `pnpm db:migrate --target test` both passed ("0 file(s) applied"), and `pnpm check:migrations` passed.
  - The step's test files passed: `inbox-routes-2`, `inbox-tables`, `hooks-test`, `reconcile`, `client-functions` and `isolation/platform-api`, 432 tests in about 21 s.
  - `pnpm verify` exited 0 in 927 s. That is over the brief's 900 s but within the 1,000 s limit the owner set for TINB2 (`docs/DECISIONS.md`, "TINB2: verify_timeout_s 900 -> 1,000"). Nothing in this review changed the duration.
  - `pnpm kpi:k1 --gate` passed: 0 leaks, 1517 cases, 131 of 131 procedures covered.
  - `K4_STEP=TINB2S15a pnpm kpi:k4 --gate` passed: 0 of 5111 requests failed.

Notes, no change made:

- **Low.** `billing_stage` raises `TENANT_NOT_FOUND` for an unknown tenant. `_find` joins `platform.tenants` first, so this can only happen if a tenant's deletion commits between the join and the stage call. The webhook would then answer 500 instead of 401. That window exists only while a tenant is being purged, and closing it would mean computing the stage a second time, which the brief forbids.
