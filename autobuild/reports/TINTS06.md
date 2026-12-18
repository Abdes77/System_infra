STATUS: DONE

# TINTS06 · GoHighLevel connector and adapter

## Done when

- `pnpm verify` exits 0: `verify: ok in 726.6 s` (wall time `real 12m6.8s`; typecheck 32.5 s, lint 4.3 s, check 44.1 s, test 726.5 s on a loaded machine; 894 test files passed, 32,545 tests passed, 32 skipped).
- `pnpm test packages/server/test/integrations/adapters.test.ts packages/server/test/connectors/registry.test.ts`: 2 files, 35 tests passed, with 14 cases titled `GoHighLevel: …` (`grep -c "GoHighLevel: "` gives 14, at least 7 needed).
- `pnpm check:no-crm-code`: `no-crm-code ok: 949 files`. `node tools/checks/egress-only.mjs`: `egress-only ok: 1940 files read …`.
- `env -u LIVE_GOHIGHLEVEL_TOKEN -u LIVE_GOHIGHLEVEL_LOCATION_ID pnpm test:live integrations-gohighlevel`: exit 0, `Test Files 1 skipped`, stderr line `live integrations-gohighlevel: skipped, LIVE_GOHIGHLEVEL_TOKEN or LIVE_GOHIGHLEVEL_LOCATION_ID is not set`.

## What was built

- Connector `packages/server/src/connectors/types/gohighlevel.ts` (key `gohighlevel`, feature `integrations.gohighlevel`, host `services.leadconnectorhq.com`, settings `locationId` (required), `pipelineId`, `pipelineStageId`, secret `token` as `Bearer {{secret:token}}`, header `version` = `GHL_API_VERSION` `v3`). Operations `upsert_contact`, `create_contact`, `update_contact`, `create_opportunity`, `update_opportunity`, `search_opportunities`, `location` (the test). Ids checked and `encodeURIComponent`-ed; `read` returns ids (and the boolean `new` of an upsert) only. Registered in `types/index.ts` and exported from `connectors/index.ts`.
- Adapter `packages/server/src/integrations/adapters/gohighlevel.ts` (objects `contacts`, `email_or_phone`, `maxCalls` 2; `opportunities`, `external_id`, `parent: { prefix: 'contact', object: 'contacts' }`, `maxCalls` 4), registered in `adapters/index.ts`. Uses `failureOf`, `outputOf`, `splitPrefixed`, `stringify`; `upsertByEmailOrPhone` does not fit (HighLevel's upsert matches), see DECISIONS.
- Feature key `integrations.gohighlevel` (off) in `packages/config/src/features.ts`, in the key list of `packages/api-contract/test/contract.test.ts`; labels `connectors:gohighlevel.*` in `packages/i18n/locales/en.json` (`ar-XB.json` regenerated with `pnpm i18n:test-language`); `registry.test.ts` updated for the fifth connector and its published file.
- Fake routes in `packages/server/test/integrations/fake-vendors.ts`; 14 cases in `adapters.test.ts`; live test `packages/server/test/live/integrations-gohighlevel.live.test.ts`; `.env.example`, `docs/HUMAN_TODO.md` (9.TINT-2), `THIRD_PARTY.md` (4 rows), `docs/DECISIONS.md` (6 lines, the first as the brief wrote).

## Source cases (connectors.test.ts lines 256 to 433) and the case that ports each

1. "recovering a lost push, adopts the note and the opportunity it made instead of adding more (C17)" -> `GoHighLevel: recovering a lost opportunity push adopts the one made instead of creating another` (opportunity part; the note part does not apply: notes dropped) and `GoHighLevel: a first push for a contact with an open opportunity creates its own`.
2. "upserts the contact with source and tags, adds the note and opens an opportunity once" -> `GoHighLevel: upserts the contact with the mapped fields, source and tags included` (body, `version` and bearer headers asserted), `GoHighLevel: creates an opportunity for its contact, upserted first, and a later push updates it` (the opportunity once, the later push makes no second one). The note and `externalUrl` assertions do not apply (notes and `recordUrl` dropped).
3. "sends custom fields by key and leaves unknown targets out" -> `GoHighLevel: sends custom fields by key and leaves unknown targets out` (now `field_value`; `customFieldId.<id>` is dropped and left out of the body).
4. "creates (not upserts) a lead with neither email nor phone, and reports failures" -> `GoHighLevel: creates (not upserts) a contact with neither email nor phone` and `GoHighLevel: maps HighLevel's failures to lasting or passing codes, never its text` (401, 403, 404, 422, 429 with `retry-after`, 500, 503, offline; the source's `validation` and `rate_limited` codes become `http_422` and `http_429`).
5. "tests the location and refreshes a single-use refresh token" -> `GoHighLevel: tests the connection with the location call`; the OAuth refresh half does not apply (TOAU).

New cases (the source has nothing): registration and mapping issues, a later push and a known id answered 404, opportunity settings and contact rules, the longest opportunity push (4 calls), `maxCalls × policy.timeoutMs ≤ 15000`, ids encoded and refused inputs. Every request case asserts method, path, body, the `version` header and the bearer the gate filled in, and that the token is in no result and no `connector_calls` row.

## Reuse and search (rules 14 and 15)

Checked main first: reused `callConnector`, `adapterConnection`, `failureOf`, `outputOf`, `splitPrefixed`, `stringify`, `defineAdapter`, `applyMapping`/`mappingIssues` and the fake harness (`startFakeVendors`, `failNext`, `seedExisting`, `setOffline`). No second copy was ported. No vendor SDK and no search: the step is platform-specific glue over a vendor's REST API (no npm package searched; builder rule 14 only asks for generic standards).

## Deviations

- Labels are in `packages/i18n/locales/en.json`, not `packages/server/src/connectors/locales/en.json` (the brief's path): the registry test reads the client catalog, as for HubSpot (DECISIONS, TINTS05 and TINTS06).
- Files outside "Owns" that wiring needed: `packages/server/src/connectors/index.ts` (exports), `packages/server/test/connectors/registry.test.ts`, `packages/api-contract/test/contract.test.ts`, `packages/i18n/locales/{en,ar-XB}.json`; the same as TINTS05.
- `tags` is an added mapped text field (comma separated, sent as an array), `status=open` is added to the opportunity search, the opportunity update is new; custom fields are `{ key, field_value }` as the brief says (the source had `fieldValue`). All recorded in DECISIONS.
- The connector `read` of `upsert_contact` also returns the boolean `new` (not vendor text) so `created` is truthful; `read` otherwise returns ids only.
- `version` is the source's `v3`; HUMAN_TODO says HighLevel's public examples use a date value (unverified here).

## Skipped

- Live check `pnpm test:live integrations-gohighlevel` against a real location: no account. Entry: `docs/HUMAN_TODO.md` 9.TINT-2 (variables `LIVE_GOHIGHLEVEL_TOKEN`, `LIVE_GOHIGHLEVEL_LOCATION_ID`).

## UI deferred

None: no screen built.
