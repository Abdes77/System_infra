# TINTS05 · HubSpot connector and adapter (the exemplar)

## Outcome

A tenant can connect HubSpot with a private app token and push mapped record fields to HubSpot
contacts and deals (`autobuild/SPEC.md` Q37.71). This step is the exemplar the GoHighLevel and
Housecall Pro steps copy, so it also writes the pattern down.

1. **Connector** `packages/server/src/connectors/types/hubspot.ts` (`docs/HOWTO.md` "Add a
   connector"): key `hubspot`, feature `integrations.hubspot` (new in
   `packages/config/src/features.ts`, off, description naming the connector), fixed host
   `api.hubapi.com`, one optional setting `portalId` (text), secret `token` (the private
   app token, sent as `authorization: Bearer {{secret:token}}`). Operations, each a JSON body
   built with `JSON.stringify` and ids put in the path with `encodeURIComponent`:
   `search_contacts` (POST `/crm/v3/objects/contacts/search`, one EQ filter on `email` or
   `phone`, limit 1), `create_contact` and `update_contact` (POST `/crm/v3/objects/contacts`,
   PATCH `/crm/v3/objects/contacts/{id}`, `{ properties }`), `create_deal`, `update_deal`
   (`/crm/v3/objects/deals`, same shape), `search_deals` (POST `/crm/v3/objects/deals/search`,
   one EQ filter on a property and value given as input), `account` (GET
   `/account-info/v3/details`, the connector's `test`). `read` returns `{ id }` or `{ total, ids }`
   only. Label keys in `packages/server/src/connectors/locales/en.json` (namespace `connectors`,
   `hubspot.*`, also the object and field labels of the adapter). One line in
   `connectors/types/index.ts`.
2. **Adapter** `packages/server/src/integrations/adapters/hubspot.ts`: `defineAdapter({ key:
   'hubspot', connector: 'hubspot', objects })` with objects `contacts` (match `email_or_phone`;
   fields `email`, `firstname`, `lastname`, `phone`, `mobilephone`, `address`, `city`, `state`,
   `zip`, `country`, `company`, `website`, `jobtitle`; `customTargets` the pattern of HubSpot
   property names `^[a-z][a-z0-9_]{0,99}$`) and `deals` (match `external_id`; fields `dealname`
   required, `amount` money, `closedate` date, `pipeline`, `dealstage`, `description`; custom
   targets as for contacts). `push`: contacts through `upsertByEmailOrPhone` (TINTS02), with the
   source's 409 handling adapted: a create answered `http_409` searches again by email and updates
   the hit; deals: `known` → `update_deal`; else, only when `recovering` (TINTS02: an earlier attempt may
   have created it), `search_deals` on `dealname` with the mapped value and adopt an exact single
   hit; else `create_deal` (a first push never adopts another record's deal). Each object states
   `maxCalls` (contacts: search email, search phone, create, 409 search, update: count them as
   written) and every operation asks the gate for `policy.timeoutMs` so `maxCalls × timeout ≤ 15 s`. The source has no deal code: deals are new code; write that in the report and
   one line in `docs/DECISIONS.md`. Every failure goes through `failureOf`.
3. **Fake** HubSpot routes in `packages/server/test/integrations/fake-vendors.ts`, ported from
   the source's `testing/fake-crms.ts` (its HubSpot answers, `409` "Contact already exists.
   Existing ID: <n>", search answers), plus deals.
4. **Tests** `packages/server/test/integrations/adapters.test.ts` (KPI KINT2; TINTS06 and
   TINTS07 add to it), importing the adapters through `integrations/adapters/index.ts`. Every case
   of this vendor is titled `HubSpot: …` (the plan counts them). Port the source's
   `packages/integrations/src/connectors/connectors.test.ts` HubSpot cases that apply: creates a
   contact from the mapped fields; finds an existing contact by email and updates it; a 409 on
   create still updates the existing contact; a later push updates the same contact; a known id
   answered 404 falls back to search and create; HubSpot's failures map to lasting or passing
   codes (401, 403, 404, 422, 429 with `retry-after`, 503, offline); the connection test call.
   Plus deals: create, update by known id, adopt after a lost answer only when `recovering`, a
   first push with an existing deal of the same name creates its own; and a case asserting
   `maxCalls × policy.timeoutMs ≤ 15000` for every operation of both objects. Each case asserts the
   requests the fake received (method, path, body, the bearer header filled by the gate) and that
   no token appears in a result or a `connector_calls` row. In the report, list each HubSpot case
   of the source's test file and the case that ports it, or why it does not apply (OAuth, notes).
   A live test `packages/server/test/live/integrations-hubspot.live.test.ts`, skipped without
   `LIVE_HUBSPOT_TOKEN` (the shape of `slack.live.test.ts`): creates or updates one contact with
   a `+test` address and reads it back. Add `LIVE_HUBSPOT_TOKEN=` to `.env.example`.
5. **The pattern**: `docs/HOWTO.md` gets `## Add an integration adapter` (added lines only, the
   one time this section is written; TINTS15 may change lines inside it): the connector file and
   its feature key, the adapter file and its objects (`match`, `customTargets`, `parent`),
   `failureOf`, `upsertByEmailOrPhone`, the fake routes, the `Vendor: …` case titles of
   `adapters.test.ts`, the live test and its `docs/HUMAN_TODO.md` line, the `THIRD_PARTY.md` row,
   the `no-crm-code` exception paths of TINTS04.
6. `docs/HUMAN_TODO.md`, section "9. Live checks skipped in the build" (added lines only): a
   HubSpot developer test account and private app (scopes `crm.objects.contacts.read/write`,
   `crm.objects.deals.read/write`), `LIVE_HUBSPOT_TOKEN`, `pnpm test:live integrations-hubspot`;
   and that the endpoints come from the source (read in November 2026) and were not checked
   against HubSpot's documentation here (only the npm registry and GitHub are reachable).

## Port (source: clone as in TINTS02, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`)

Copy and adapt `connectors/hubspot.ts` (search, write, 409 handling, the default mapping as a
documented example), the HubSpot part of `testing/fake-crms.ts` and of
`connectors/connectors.test.ts`. Drop: OAuth (`HUBSPOT_AUTHORIZE_URL`, token refresh: TOAU),
notes (`writeNote`, `reportNote`), `recordUrl`, the zod credential and config schemas (the
connection's settings and sealed secrets). `THIRD_PARTY.md` rows for each copied file, in
TINTS02's row format. Write
`- TINTS05: reuse existing connections (connections.* procedures, connections.test, sealed secrets) instead of port of the source's connection service and credential schemas`
at the end of `docs/DECISIONS.md`.

## Rules for this step

- Reuse before port (builder rule 15); a duplicate of existing code is a MUST finding for the
  reviewer. Builder rule 14: no vendor SDK (calls must pass the gate). No own AI harness. No UI
  (rule 16); `e2e/**` untouched. Vendor words only in the files TINTS04 excepted. Quote the wall
  time of your `pnpm verify` run in the report.

## Read

- `docs/HOWTO.md` "Add a connector", "Add a feature key"
- `packages/server/src/connectors/types/slack.ts`, `packages/server/test/connectors/slack.test.ts`, `packages/server/test/live/slack.live.test.ts`
- `packages/server/src/integrations/{adapter,common,registry,mapping}.ts`, `packages/server/test/integrations/fake-vendors.ts`
- the source's `connectors/hubspot.ts`, `testing/fake-crms.ts`, `connectors/connectors.test.ts` lines 1–260

## Owns

- `packages/server/src/connectors/types/{hubspot,index}.ts`, `packages/server/src/connectors/locales/en.json`, `packages/config/src/features.ts` (one key)
- `packages/server/src/integrations/adapters/{hubspot,index}.ts`; `packages/server/test/integrations/{adapters.test,fake-vendors}.ts`; `packages/server/test/live/integrations-hubspot.live.test.ts`
- `docs/HOWTO.md`, `docs/HUMAN_TODO.md` (added lines), `.env.example`, `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `tools/checks/**`; `packages/server/src/integrations/{adapter,common,registry,mapping}.ts`; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/integrations/adapters.test.ts packages/server/test/connectors/registry.test.ts` passes, with at least 10 cases titled `HubSpot: …`
- `pnpm check:no-crm-code` passes; `node tools/checks/egress-only.mjs` exits 0
- `env -u LIVE_HUBSPOT_TOKEN pnpm test:live integrations-hubspot` exits 0 and says it skipped
- `docs/HOWTO.md` has `## Add an integration adapter`; the report maps every source HubSpot case

## Out of scope

- GoHighLevel, Housecall Pro (TINTS06, TINTS07); jobs and procedures (TINTS08 to TINTS11); the check exception (TINTS04).

## For the reviewer

Check the token is only a placeholder, ids are encoded, no request carries a value from outside
the mapping, the 409 and deal recovery cannot create a second object, the HOWTO section matches
the code. Flag any duplicate of existing code (an HTTP helper, a normalizer, a connection store)
as a MUST. Always write `autobuild/reports/TINTS05.review.md`, even with no findings.
