# TSCHS07a review: Calendly connect and disconnect

Reviewed `git diff ccfd9fb..56a61ac`: `packages/server/src/schedule/calendly.ts`, `domain.ts` (`tenantOrigin`), `procedures/workflow-hooks.ts`, `test/schedule/calendly-connect.test.ts`, `test/schedule/calendly-support.ts` and the DECISIONS lines. I also read the code around it: `connectors/call.ts` (`clean`, the call record), `connectors/types/calendly.ts`, `connectors/store.ts` (`readConnection`), `inbox/channels/secrets.ts`, platform migration 3722 (`schedule_route_claim`/`_release`) and tenant migration 3724.

## Findings

1. **Minor: a "Done when" refusal had no test (fixed).** The brief says a connection that is the tenant's own but not of connector `calendly` gives `NOT_FOUND`. The code does this (`connection.connector !== calendly.key`), but no test covered it. I added the test "the tenant's own connection of another connector is NOT_FOUND, and nothing is claimed" to `packages/server/test/schedule/calendly-connect.test.ts`. It changes a connection's connector to `http` and checks three things: `ConnectionNotFoundError`, no call, and no route or row left.

2. **Note, not changed: a commit lost on the way back.** If the final `commitChange` commits but the client then loses the database connection before the answer arrives, the catch releases the route and deletes the subscription, and the row stays behind. The window is tiny, every write path through `commitChange` has it, and TSCHS08's sync already checks the subscription. I left it as it is.

## Checked, no problem found

- **Route claimed first.** The route is claimed before any call: the claim runs before the `try`, and the test records the route count inside the fake's `current_user` handler. If the claim itself fails, nothing is left to release.
- **Route released on every failure after the claim.** That covers `tenantOrigin`, the seal, `current_user` failing or giving a bad answer, subscribe failing or giving a bad answer, the write failing, and a lost race. A lost race is settled two ways: by the `for update` lock on `tenant.schedule_settings` followed by a new read under READ COMMITTED, or by `on conflict (tenant_id) do nothing` on the primary key when the tenant has no settings row. Either way the loser gets `schedule_calendly_connected`, its subscription is deleted (a `404` is fine) and its route is released. The concurrent test holds both subscribes until both have arrived.
- **Signing key.** It comes from `generateSigningSecret` (reused, no duplicate) and is sealed with `sealSecrets` for the owner tag `["schedule_calendly", tenant, connection, routeKey]`. It is named in `clean` together with the route key. The subscription id is in `clean` of every `webhook_delete`, so the call record's path shows `[secret]`. The answer is `{ connectionId }`, and the audit, event and call record carry no key, route key, URI or token (tested with a positive control). The log lines hold codes only, with the route key masked.
- **Another tenant's connection.** `readConnection` goes through `getTenantDb` under RLS, so another tenant's id and a non-UUID both read as `NOT_FOUND` before anything is claimed (tested).
- **`hooksBase`.** It gives the same string as before through `tenantOrigin`, and `workflow-hooks.test.ts` passes unchanged.
- **Disconnect.** It runs `webhook_delete` (a `404` is fine), then the route release, then a row delete keyed by `route_key`, with the audit `schedule.calendly.disconnect`. A transient failure changes nothing, so a retry finishes the work. The settings `version` is not bumped by connect or disconnect (tested).
- **No duplicates.** I searched for a second tenant-origin builder and for a second signing-secret maker and found neither. The `calendlyHooks` test seam follows the module's existing pattern (`deliverHooks`, `outboundHooks`, ...).
- **Copied files and frozen files.** Nothing was copied, so `THIRD_PARTY.md` needs no row. The step changed no frozen contract file.
- **Owed review row.** I appended the brief's row to `autobuild/FABLE_OWED.md`, as the brief asks.

## Commands run

- `pnpm verify`: exit 0. 900 test files passed and 18 were skipped; this run started before the new test was added.
- `pnpm test packages/server/test/schedule/calendly-connect.test.ts packages/server/test/procedures/workflow-hooks.test.ts`: 21 passed, with the new test included.
- `node tools/checks/egress-only.mjs`: ok. `pnpm check:no-crm-code`: ok.
- `biome check` on the changed test: clean. `tsc --noEmit` for `packages/server`: exit 0.
