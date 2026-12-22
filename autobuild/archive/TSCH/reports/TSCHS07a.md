STATUS: DONE

# TSCHS07a · Calendly connect and disconnect: route claim, signing key, subscription

## Done when

- `pnpm verify` exits 0
  - Ran in full (background): `Test Files 900 passed | 18 skipped (918)`, `Tests 32603 passed | 31 skipped`, `verify: ok in 777.1 s`, exit 0.
- `pnpm test packages/server/test/schedule/calendly-connect.test.ts packages/server/test/procedures/workflow-hooks.test.ts` passes
  - `Test Files 2 passed (2)`, `Tests 20 passed (20)`. `workflow-hooks.test.ts` is unchanged and still passes with `hooksBase` built on `tenantOrigin`.
- `node tools/checks/egress-only.mjs` and `pnpm check:no-crm-code` pass
  - `egress-only ok: 1956 files read, 643 server files checked for outward calls, 10 allowed`; `no-crm-code ok: 962 files`.

What `calendly-connect.test.ts` covers (all against the Calendly fake behind the real gate, set with `setEgressForTests` and served by `startHarness`):
- the route is claimed before any call: the fake reads the tenant's routes when `current_user` comes in and finds one;
- the subscribe body: `url` = `https://<subdomain>.<tenantDomain()>/api/schedule/hooks/calendly/<43-char key>`, the events, the org and user URIs, and `signing_key` equal to what the sealed box opens to (`whsec_…`). There is an idempotency key. The box does not open for another route key. The settings version is unchanged. The audit row is `schedule.calendly.connect` with `{ connectionId }`;
- failures: `current_user` 401 releases the route and subscribes nothing. Subscribe 500 releases the route. A failed final write (`calendlyHooks.beforeWrite` throws) releases the route and deletes the subscription;
- no signing key, route key, subscription URI, callback URL, token, user URI or org URI appears in the answer, `tenant.audit_log`, `tenant.outbox` or `tenant.connector_calls`;
- a second connect is refused `CONFLICT` `schedule_calendly_connected` and makes no call;
- two concurrent connects, both held at subscribe until both arrive: one row, one route and one subscription remain, and the loser's subscription is deleted and its route released;
- another tenant's connection id (and an id that is not a UUID) gives `ConnectionNotFoundError`, and nothing is claimed or called;
- `feature_off` without `schedule.calendly`;
- disconnect: deletes the subscription, releases the route, deletes the row, writes the audit, leaves no secrets, and a second disconnect is a no-op. A 404 still disconnects. A transient 503 changes nothing; a lasting 401 disconnects anyway.

## Files

- `packages/server/src/domain.ts`: exported `tenantOrigin(tenantId)`.
- `packages/server/src/procedures/workflow-hooks.ts`: `hooksBase` uses `tenantOrigin`.
- `packages/server/src/schedule/calendly.ts` (new):
  - `connectCalendly` and `disconnectCalendly`;
  - `calendlyBoxOwner`, `openCalendlySigningKey`, `calendlyCallbackUrl`, `readCalendly`, `newCalendlyRouteKey`;
  - `ScheduleCalendlyConnectedError`, `ScheduleCalendlyCallError`, and the `calendlyHooks` test seam.
- `packages/server/test/schedule/calendly-support.ts` (new): the Calendly fake (`startCalendlyFake`), `addCalendlyConnection`, `calendlyTenant`, `connectTenant`, `signCalendlyDelivery`, `CALENDLY_SIGNATURE_HEADER` and `routesOf`, for TSCHS07b and TSCHS08.
- `packages/server/test/schedule/calendly-connect.test.ts` (new).
- `docs/DECISIONS.md`: TSCHS07a lines at the end.

## Rule 14/15 search and reuse

- Calendly's documentation was reachable through WebFetch. Its OpenAPI document types `signing_key` of `POST /webhook_subscriptions` as a plain string with no pattern or length limit. So `generateSigningSecret` (`whsec_` form) is kept, and DECISIONS has a line saying so.
- The owner's repository could not be read (`gh api` gave 403, GitHub access not enabled), as in TSCHS06. Nothing was copied, so `THIRD_PARTY.md` has no new rows.
- Reused rather than ported, each with a DECISIONS line:
  - `generateSigningSecret` and `signWebhookBody`;
  - the workflow hooks' origin, moved into `tenantOrigin`;
  - `callConnector` (source `schedule`, `clean`), `sealSecrets`/`openSecrets`, `readConnection` and `ConnectionNotFoundError`;
  - the `startHarness`/`setEgressForTests` fakes, and `scheduleTenant`/`grantFeatures` from the test support.
- No new dependency.

## Deviations

- **Errors** (the brief names only the codes; TSCHS09 maps these):
  - `feature_off` is `ValidationError` with issue `{ path: 'connectionId', code: 'feature_off' }`, as `procedures/inbox.ts` does;
  - `NOT_FOUND` is the existing `ConnectionNotFoundError`;
  - a failed Calendly call is `ScheduleCalendlyCallError` (`reason` `schedule_calendly_call_failed`, plus the operation and the call's code only).
- **Final write.** As well as the `for update` lock on `tenant.schedule_settings`, the insert uses `on conflict (tenant_id) do nothing`. A tenant with no settings row (never bound) is then still settled by the primary key.
- **Disconnect signature and feature key.** `disconnectCalendly(db, actor)` keeps the brief's signature. It sends `webhook_delete` with the connector's own feature key, because it cleans up a subscription the platform made.
- **Disconnect on a failed delete.** A transient failure is thrown and changes nothing. A non-transient one (token revoked, connection gone) still releases the route and deletes the row; the answer and audit then say `subscriptionDeleted: false`.
- **Disconnect without a link** answers `{ disconnected: false, subscriptionDeleted: false }` instead of throwing.
- **Cleaning the call records.** The subscription id is also put in `clean` of `webhook_delete`, and the route key in `clean` of `webhook_subscribe`. As a result no call record holds a route key or subscription URI.
- **New exports** beyond the brief: `readCalendly`, `newCalendlyRouteKey`, `CALENDLY_ROUTE_KIND`, `CALENDLY_HOOK_PATH` and the test seam `calendlyHooks`, which follows `channelStoreHooks`.
- **Lost subscribe answer.** A subscribe that times out leaves no URI to delete. The route is released, so such a subscription posts to a released route (DECISIONS line).

## Skipped

- No live Calendly check. Every case runs against the fake behind the real gate. The brief names no `HUMAN_TODO.md` line, so none was added; TSCHS06 already records the Calendly account need.

## UI deferred

- None. This step has no screen; the procedures come in TSCHS09.
