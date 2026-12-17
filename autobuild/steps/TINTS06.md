# TINTS06 · GoHighLevel connector and adapter, following the exemplar

## Outcome

A tenant can connect a GoHighLevel location (sub-account) with a private integration token and
push mapped record fields to its contacts and opportunities (`autobuild/SPEC.md` Q37.71). Built
exactly as `docs/HOWTO.md` "Add an integration adapter" says and as the HubSpot files of TINTS05
do; read those first and copy their shape.

1. **Connector** `packages/server/src/connectors/types/gohighlevel.ts`: key `gohighlevel`, feature
   `integrations.gohighlevel` (new, off), fixed host `services.leadconnectorhq.com`, settings
   `locationId` (required text) and, for opportunities, `pipelineId` and `pipelineStageId`
   (text), secret `token` (`authorization: Bearer {{secret:token}}`), header `version` with the
   source's `GHL_API_VERSION`. Operations: `upsert_contact` (POST `/contacts/upsert`, the
   location id from the settings, `customFields` as `{ key, field_value }`), `create_contact`
   (POST `/contacts/`, for a payload with neither email nor phone, as the source does),
   `update_contact` (PUT `/contacts/{id}`), `create_opportunity` (POST `/opportunities/`),
   `update_opportunity` (PUT `/opportunities/{id}`), `search_opportunities` (GET
   `/opportunities/search` with `location_id`, `contact_id`, `pipeline_id`), `location` (GET
   `/locations/{locationId}`, the `test`). Ids encoded into paths; `read` returns ids only.
2. **Adapter** `packages/server/src/integrations/adapters/gohighlevel.ts`: objects `contacts`
   (match `email_or_phone`: the vendor's upsert does the matching; fields the source's
   `STANDARD_FIELDS`; custom targets `^customField\.[A-Za-z0-9_]{1,64}$`) and `opportunities`
   (match `external_id`; fields `name` required, `monetaryValue` money, `status`; the contact
   fields as the object's `parent: { prefix: 'contact', object: 'contacts' }` (TINTS02): targets
   `contact.<field>`, split with `splitPrefixed`; the adapter upserts that contact first and links
   the opportunity to it; without `pipelineId` and `pipelineStageId` the push fails lasting with
   `settings_missing`). A lost opportunity create is recovered as the source does, **only when `recovering`**
   (TINTS02): search the contact's open opportunities in the pipeline and adopt the one found
   instead of creating another (the source's C17 case); a first push never adopts. Each object
   states `maxCalls` (opportunities include the contact upsert) and every operation asks the gate
   for `policy.timeoutMs` so `maxCalls × timeout ≤ 15 s`.
3. **Fake** GoHighLevel routes in `packages/server/test/integrations/fake-vendors.ts`, from the
   source's `testing/fake-crms.ts`.
4. **Tests** (every case titled `GoHighLevel: …`, the plan counts them): in `packages/server/test/integrations/adapters.test.ts`
   porting the source's GoHighLevel cases that apply: upserts the contact with the mapped fields
   (source and tags as mapped fields); sends custom fields by key and leaves unknown targets out;
   creates (not upserts) a contact with neither email nor phone; reports failures (401, 422, 429
   with `retry-after`, 5xx); recovering a lost opportunity push adopts the one made, while a first push for a
   contact with an open opportunity creates its own; `maxCalls × policy.timeoutMs ≤ 15000` for
   every operation; the location test call. Assert the requests (path, body, `version` header, bearer filled by the gate) and
   that no token is in a result or a call record. Live test
   `packages/server/test/live/integrations-gohighlevel.live.test.ts`, skipped without
   `LIVE_GOHIGHLEVEL_TOKEN` and `LIVE_GOHIGHLEVEL_LOCATION_ID` (both added to `.env.example`).
5. `docs/HUMAN_TODO.md` section 9 (added lines): a GoHighLevel sandbox location and private
   integration token (scopes `contacts.write`, `contacts.readonly`, `opportunities.write`,
   `opportunities.readonly`, `locations.readonly`), the two variables,
   `pnpm test:live integrations-gohighlevel`, and that `/opportunities/*`, the `version` value and
   `GET /locations/{id}` are from the source's memory notes and unchecked here.

## Port (source: clone as in TINTS02, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`)

Copy and adapt `packages/integrations/src/connectors/gohighlevel.ts` (contact upsert, custom
fields, the opportunity once, its recovery), the GoHighLevel parts of `testing/fake-crms.ts` and
`connectors/connectors.test.ts`. Drop: OAuth (`GHL_AUTHORIZE_URL`, `GHL_TOKEN_URL`, the
single-use refresh token: TOAU), notes (`writeNote`, report and transcript), `leadTitle`, the zod
credential and config schemas (connection settings and sealed secrets). `THIRD_PARTY.md` rows for
each copied file. Write
`- TINTS06: reuse existing connection settings and sealed secrets instead of port of the source's GoHighLevelConfig and credential schemas`
at the end of `docs/DECISIONS.md`.

## Rules for this step

- Reuse before port (builder rule 15): use `failureOf`, `upsertByEmailOrPhone` (where it fits),
  `splitPrefixed`, the mapping and the fake harness of TINTS02 to TINTS05; a duplicate of existing
  code is a MUST finding for the reviewer. Builder rule 14: no vendor SDK. No own AI harness. No UI
  (rule 16); `e2e/**` untouched. The vendor words (`contact`, `company`) only in the two vendor
  files (TINTS04's exception). In the report, list each GoHighLevel case of the source's test file
  and the case that ports it, or why it does not apply. Quote your `pnpm verify` wall time.

## Read

- `docs/HOWTO.md` "Add an integration adapter"
- `packages/server/src/connectors/types/hubspot.ts`, `packages/server/src/integrations/adapters/hubspot.ts` (the exemplar)
- `packages/server/src/integrations/{adapter,common}.ts`, `packages/server/test/integrations/fake-vendors.ts`, the `HubSpot: …` cases of `adapters.test.ts`
- the source's `connectors/gohighlevel.ts`, `connectors/connectors.test.ts` lines 256–433

## Owns

- `packages/server/src/connectors/types/{gohighlevel,index}.ts`, `packages/server/src/connectors/locales/en.json`, `packages/config/src/features.ts` (one key)
- `packages/server/src/integrations/adapters/{gohighlevel,index}.ts`; additions to `packages/server/test/integrations/{adapters.test,fake-vendors}.ts`; `packages/server/test/live/integrations-gohighlevel.live.test.ts`
- `docs/HUMAN_TODO.md` (added lines), `.env.example`, `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `tools/checks/**`; `packages/server/src/connectors/types/hubspot.ts`,
  `packages/server/src/integrations/adapters/hubspot.ts`,
  `packages/server/src/integrations/{adapter,common,registry,mapping}.ts`; the `HubSpot: …` cases; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/integrations/adapters.test.ts packages/server/test/connectors/registry.test.ts` passes, with at least 7 cases titled `GoHighLevel: …`
- `pnpm check:no-crm-code` and `node tools/checks/egress-only.mjs` pass
- `env -u LIVE_GOHIGHLEVEL_TOKEN -u LIVE_GOHIGHLEVEL_LOCATION_ID pnpm test:live integrations-gohighlevel` exits 0 and says it skipped

## Out of scope

- Housecall Pro (TINTS07); jobs and procedures (TINTS08 to TINTS11); OAuth (TOAU, TINT2).

## For the reviewer

Check the vendor shapes against the source, the `version` header, the opportunity recovery, the
token only as a placeholder, ids encoded. Flag any duplicate of existing code as a MUST. Always
write `autobuild/reports/TINTS06.review.md`, even with no findings.
