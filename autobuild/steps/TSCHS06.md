# TSCHS06 · The Calendly connector

## Outcome

Calendly is reached only through the platform's connector registry and the outgoing-call gate, as
every vendor API (design `docs/design/part-37.md` M2; `autobuild/SPEC.md` Q37.36). A tenant creates
a `calendly` connection with `connections.*` (T08A) holding its personal access token; the
schedule calls its operations with `callConnector` (TSCHS07a, TSCHS07b, TSCHS08). Reuse, do not port: the
source's `calendly/client.ts`, `http.ts` and `oauth.ts` are replaced by one `defineConnector` file
(`docs/DECISIONS.md`, "TSCH (plan): reuse existing connector registry…"). Port only the request
and answer shapes the source's client knows.

- `packages/server/src/connectors/types/calendly.ts` (`docs/HOWTO.md` "Add a connector", as
  `slack.ts`): key `calendly`, feature `schedule.calendly`, fixed host `api.calendly.com`, no
  settings, secret `token` sent as `authorization: Bearer {{secret:token}}`. Operations (each
  `build` takes no host, URL or secret from its input; every URI it puts in a path must start with
  `https://api.calendly.com/` and is reduced to its id, else `ConnectorInputError`):
  `current_user` (`GET /users/me` → `userUri`, `organizationUri`, `schedulingUrl`, `timezone`),
  `event_types` (`GET /event_types?user=…&count=100` → a list of `uri`, `name`, `duration`,
  `schedulingUrl`, `active`), `scheduling_link` (`POST /scheduling_links`, `max_event_count` 1,
  owner an event type URI → `bookingUrl`), `webhook_subscribe` (`POST /webhook_subscriptions`,
  `url`, events `invitee.created` and `invitee.canceled`, `organization`, `user`, `scope`
  `user`, `signing_key` → `uri`, `state`), `webhook_get` (`GET /webhook_subscriptions/<id>` →
  `uri`, `state`, `callbackUrl`) and `webhook_delete` (`DELETE /webhook_subscriptions/<id>`).
  `test`: `current_user`. The feature key `schedule.calendly` exists since TSCHS04a. Texts for
  every label key in `packages/server/src/connectors/locales/en.json` and in
  `packages/i18n/locales/en.json` (`connectors.calendly.*`, beside `connectors.slack`); then
  `pnpm i18n:test-language` regenerates `packages/i18n/locales/ar-XB.json`. One line in
  `types/index.ts`.
- The signing key goes in a body, where the gate puts no placeholder (`docs/DECISIONS.md`, "TSCH
  (plan): the gate fills placeholders only…"): `webhook_subscribe` takes it as input
  `signingKey` (made by the server, never a tenant's secret), and `ConnectorCallInput` gains an
  optional `clean?: string[]` whose values `callConnector` cleans from the answer's headers and
  body, from what the operation read and from the call record, exactly as it cleans
  `cleanSecrets` values today (`packages/server/src/connectors/call.ts`). Update the comment of
  `ConnectorOperation.build` in `registry.ts` to say so.
- `ConnectorCallSource` gains `'schedule'` (the database check allows it since TSCHS03a's tenant
  migration 3723).
- Vendor details: compare with Calendly's API documentation when reachable (the network here
  usually reaches only the npm registry and GitHub); otherwise keep the source's shapes (read by
  its builders on 12 November 2026) and say so in the report.
- Tests: `packages/server/test/schedule/calendly-connector.test.ts` through the real gate and
  `startHarness` of `packages/server/test/connectors/support.ts` (as `slack.test.ts`): registered
  with its host and feature; one case per operation (request method, path, headers with the
  placeholder, body; answer read); a URI of another host refused; a `clean` value planted in the
  answer appears neither in the output nor in the call record; the call record has source
  `schedule`. `packages/server/test/connectors/registry.test.ts` lists the connector keys
  exactly: add `calendly`. Live check `packages/server/test/live/schedule-calendly.live.test.ts`
  (as `slack.live.test.ts`): with `CALENDLY_LIVE_TOKEN` it calls `current_user` and `event_types`;
  without it, it writes `live schedule-calendly: skipped, CALENDLY_LIVE_TOKEN is not set` and
  skips. Add `CALENDLY_LIVE_TOKEN=` to `.env.example`, and this line to `docs/HUMAN_TODO.md`:
  a Calendly account and a personal access token (Calendly, Integrations, API and webhooks) in
  `CALENDLY_LIVE_TOKEN`, then `pnpm test:live schedule-calendly`.

## Read

- `autobuild/SPEC.md` Q37.36; `docs/HOWTO.md` "Add a connector", "Call an outside system"
- `packages/server/src/connectors/registry.ts` lines 1–80, `types/slack.ts`, `types/index.ts`, `call.ts` lines 1–140 and 330–450
- `packages/server/test/connectors/slack.test.ts`, `support.ts`; `packages/server/test/live/slack.live.test.ts`
- `packages/i18n/locales/en.json` around `"slack"` (line ~2060); `docs/HOWTO.md` line 420 (`pnpm i18n:test-language`)
- Source: `packages/scheduling/src/calendly/client.ts` (request and answer shapes only)

## Owns

- `packages/server/src/connectors/types/calendly.ts` (new), `types/index.ts` (one line), `connectors/locales/en.json` (texts), `connectors/call.ts` and `registry.ts` (`clean`, the source value, the comment)
- `packages/server/test/schedule/calendly-connector.test.ts`, `packages/server/test/live/schedule-calendly.live.test.ts` (new), `packages/server/test/connectors/registry.test.ts` (the key list)
- `packages/i18n/locales/en.json` (the `connectors.calendly` texts), `packages/i18n/locales/ar-XB.json` (regenerated only)
- `.env.example` (one line), `docs/HUMAN_TODO.md` (the line above), `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/egress/**`; the other connector tests' assertions; the tests of TSCHS04a and TSCHS04b; migrations; `e2e/**`.

## Interfaces

- Provides the `calendly` connector and `ConnectorCallInput.clean` to TSCHS07a and TSCHS08.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/calendly-connector.test.ts packages/server/test/connectors packages/i18n` passes; `ar-XB.json` holds the `calendly` texts
- `node tools/checks/egress-only.mjs` and `pnpm check:no-crm-code` pass
- without the variable, `pnpm test:live schedule-calendly` prints `live schedule-calendly: skipped`; `.env.example` has `CALENDLY_LIVE_TOKEN=`

## Out of scope

- Connecting a tenant, the route and the events (TSCHS07a, TSCHS07b); the sync (TSCHS08); OAuth (TOAU).

## For the reviewer

Check that no operation lets an input choose a host, a path outside Calendly's API or a header;
that the token travels only as a placeholder; that `clean` really removes the value from every
place a `cleanSecrets` value is removed from (a test plants it in each); that nothing else of the
gate's behaviour changed. A duplicate of existing code (an own HTTP client, a second secret
mechanism) is a MUST finding.
