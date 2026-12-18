# TSCHS07a · Calendly connect and disconnect

## Outcome

A tenant connects its Calendly account once. Connecting leaves exactly one claimed route, one
sealed signing key and one Calendly subscription. On every failure or lost race it leaves none of
them behind. Design `docs/design/part-37.md` M2, 5; `autobuild/SPEC.md` Q37.36; decisions in
`docs/DECISIONS.md` (lines "TSCH (plan): Calendly deliveries reach…", "…the gate fills
placeholders only…", "…reuse existing `generateSigningSecret`…").

- **Reuse first.** Move the endpoint origin of `hooksBase` in
  `packages/server/src/procedures/workflow-hooks.ts` into an exported `tenantOrigin(tenantId)` in
  `packages/server/src/domain.ts`. It returns `https://<subdomain>.<tenantDomain()>`, with the
  subdomain from `platformApi().email_tenant_info`. `hooksBase` then uses it; its tests must pass
  unchanged. Make the signing key with `generateSigningSecret` of
  `packages/server/src/workflows/hook-signature.ts`. If Calendly's documentation, when you can
  reach it, refuses that form, use 32 random bytes in base64url instead and write a DECISIONS line.
- `packages/server/src/schedule/calendly.ts`:
  - `connectCalendly(db, actor, { connectionId, features })`.
    - The connection must be this tenant's and of connector `calendly`, and the tenant must have
      `schedule.calendly`; otherwise `NOT_FOUND` or `feature_off`. A tenant with a row in
      `tenant.schedule_calendly` gets `CONFLICT` `schedule_calendly_connected`.
    - Order of the work:
      1. make the route key (32 random bytes, base64url, 43 characters);
      2. claim it with `platformApi().schedule_route_claim(tenantId, 'calendly', key,
         connectionId)` before any call;
      3. call `current_user` through `callConnector` (source `schedule`);
      4. make the signing key and seal it with `sealSecrets` (`connectors/secret-box.ts`) for an
         owner tag of its own, as `channelBoxOwner` of `inbox/channels/secrets.ts` does (tag,
         tenant, connection id, route key);
      5. call `webhook_subscribe` with the callback URL
         `${tenantOrigin(tenantId)}/api/schedule/hooks/calendly/<key>`, the signing key as input
         and in `clean`, and an idempotency key;
      6. write in one `commitChange` (audit `schedule.calendly.connect`; no key, URI or token in
         it). It locks the tenant's `tenant.schedule_settings` row `for update`, refuses with
         `schedule_calendly_connected` when a `tenant.schedule_calendly` row exists by then, and
         otherwise inserts that row.
    - Any failure after the claim, a lost race at step 6 included, releases the route. A failure
      after the subscribe also deletes the subscription (`webhook_delete`, a `404` is fine).
    - The settings `version` is not bumped.
  - `disconnectCalendly(db, actor)`: `webhook_delete` (a `404` is fine), release the route, delete
    the `tenant.schedule_calendly` row (audit `schedule.calendly.disconnect`).
- Tests: `packages/server/test/schedule/calendly-connect.test.ts`, against the gate's fakes
  (`setEgressForTests` or `startHarness` of `packages/server/test/connectors/support.ts`). It
  covers:
  - the route is claimed before any call;
  - the subscribe body holds the callback URL with the key and the signing key;
  - each failure (`current_user`, subscribe, the final write) releases the route, and deletes the
    subscription where one was made;
  - no key, token or URI appears in the answer, the audit row, the event or the call record;
  - a second connect is refused;
  - two concurrent connects of one tenant end with one row, one route and one subscription; the
    loser's route is released and its subscription deleted;
  - another tenant's connection id gives `NOT_FOUND`;
  - disconnect.

Reuse before port (builder rule 15): anything you drop because main has it gets a line
`TSCHS07a: reuse existing <thing> instead of port` in `docs/DECISIONS.md`.

## Read

- `docs/DECISIONS.md` lines starting `- TSCH (plan`; `autobuild/SPEC.md` Q37.36
- `packages/server/src/procedures/workflow-hooks.ts` lines 1–30; `packages/server/src/domain.ts` (exports); `packages/server/src/workflows/hook-signature.ts` lines 1–30
- `packages/server/src/inbox/channels/secrets.ts`; `packages/server/src/connectors/secret-box.ts` lines 80–130
- `packages/server/src/connectors/types/calendly.ts`, `call.ts` (`ConnectorCallInput`, TSCHS06); `packages/server/test/schedule/calendly-connector.test.ts` (fakes)

## Owns

- `packages/server/src/schedule/calendly.ts`, `packages/server/test/schedule/calendly-connect.test.ts`, `packages/server/test/schedule/calendly-support.ts` (new)
- `packages/server/src/domain.ts` (`tenantOrigin`), `packages/server/src/procedures/workflow-hooks.ts` (uses it)
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/server/src/workflows/**`; `packages/server/test/procedures/workflow-hooks.test.ts`; the tests of TSCHS04a–TSCHS06; migrations; `e2e/**`.

## Interfaces

- Provides `connectCalendly`, `disconnectCalendly` (TSCHS09), the `tenant.schedule_calendly` row
  and `tenantOrigin`.
- Provides, exported from `schedule/calendly.ts`: `calendlyBoxOwner(…)`,
  `openCalendlySigningKey(row)` and `calendlyCallbackUrl(tenantId, routeKey)`. TSCHS07b (the
  route) and TSCHS08 (the re-subscribe) must use them; nobody else builds an owner tag, opens the
  box or builds the URL.
- Provides `packages/server/test/schedule/calendly-support.ts`: connect a tenant against the
  gate's fake, and sign a delivery with its key. TSCHS07b and TSCHS08 import it.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/calendly-connect.test.ts packages/server/test/procedures/workflow-hooks.test.ts` passes
- `node tools/checks/egress-only.mjs` and `pnpm check:no-crm-code` pass

## Out of scope

- The webhook route and events (TSCHS07b); the sync (TSCHS08); the procedures (TSCHS09).

## For the reviewer (independent: you did not see the work)

This claims a platform route for a tenant and handles a secret. Check that:

- the route is claimed before anything else, and released on every failure and on a lost race;
- the subscription is deleted when the connect does not finish;
- the signing key is sealed and never reaches an answer, log, audit row, event or call record;
- a connection of another tenant cannot be used;
- `hooksBase` behaves as before.

A duplicate of existing code is a MUST finding. Do not read `autobuild/reports/TSCHS07a.md` before
you have formed your own findings. Then append one row to the table of `autobuild/FABLE_OWED.md`,
in its format:
`| TSCH | TSCHS07a | independent review of the Calendly connect flow (route claim, sealed key, subscription) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.
