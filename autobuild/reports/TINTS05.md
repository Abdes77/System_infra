STATUS: DONE

# TINTS05 · HubSpot connector and adapter (the exemplar)

## Done when

1. `pnpm verify` exits 0
   - Ran `pnpm verify` (in the background) on the finished work: `verify: pnpm typecheck ok in 46.6 s`,
     `lint ok in 3.1 s`, `check ok in 43.1 s`, `Test Files 894 passed | 18 skipped (912)`,
     `Tests 32531 passed | 31 skipped (32562)`, `verify: pnpm test ok in 682.7 s`, `verify: ok in 682.8 s`, exit 0.
     **Wall time: 683 s.**
   - One behaviour-identical edit came after verify had started: the 409 guard in `adapters/hubspot.ts`
     now also checks `error.code === 'http_409'`. I re-ran these after it: `tsc --noEmit -p packages/server`
     (exit 0), `pnpm lint` (warnings only, as before), and the two Done-when test files below (all pass).
2. `pnpm test packages/server/test/integrations/adapters.test.ts packages/server/test/connectors/registry.test.ts`
   passes, with at least 10 cases titled `HubSpot: …`
   - `Test Files 2 passed (2)`, `Tests 21 passed (21)`, and **15** cases are titled `HubSpot: …`:
     registered with host/key/settings/objects; creates a contact from the mapped fields; finds an
     existing contact by email and updates it; a 409 on create still updates the existing contact and
     never creates a second; a later push updates the same contact; a known id answered 404 falls back to
     search and create; the longest contact push makes exactly maxCalls calls; maps HubSpot's failures to
     lasting or passing codes, never its text; tests the connection with the account call; creates a deal
     from the mapped fields; updates a deal by its known id, and creates one when HubSpot lost it; adopts a
     deal found by name after a lost answer only when recovering; a first push with an existing deal of
     the same name creates its own; maxCalls × policy.timeoutMs ≤ 15000 for every operation of both
     objects; ids are encoded and checked, and a refused input sends nothing.
3. `pnpm check:no-crm-code` passes; `node tools/checks/egress-only.mjs` exits 0
   - `no-crm-code ok: 949 files`; `egress-only ok: 1937 files read, 633 server files checked for outward calls, 10 allowed` (exit 0).
4. `env -u LIVE_HUBSPOT_TOKEN pnpm test:live integrations-hubspot` exits 0 and says it skipped
   - Prints `live integrations-hubspot: skipped, LIVE_HUBSPOT_TOKEN is not set (docs/HUMAN_TODO.md section 9)`,
     `Test Files 1 skipped (1)`, exit 0.
5. `docs/HOWTO.md` has `## Add an integration adapter`; the report maps every source HubSpot case
   - `grep -n "## Add an integration adapter" docs/HOWTO.md` → line 387. The mapping is below.

## Source HubSpot cases (`packages/integrations/src/connectors/connectors.test.ts`, `describe("HubSpot")`) and their ports

| Source case | Ported as | What was left out |
|---|---|---|
| creates a contact from the mapped fields and adds the report as an escaped note | `HubSpot: creates a contact from the mapped fields` (the payload comes from `applyMapping` with the source's default mapping on a record type) | the note (notes are not ported) and `externalUrl` (`recordUrl` dropped) |
| finds an existing contact by email and updates it instead of creating one | `HubSpot: finds an existing contact by email and updates it instead of creating one` | nothing |
| with 'always create' still updates when HubSpot says the email exists (409) | `HubSpot: a 409 on create still updates the existing contact, and never creates a second` | the `duplicates` option does not exist here. The 409 is reached through a search that misses (HubSpot's index lag). The adapter searches again because it never sees the vendor's "Existing ID" text. Added: a 409 whose second search finds nothing stays the lasting `http_409` and creates nothing, and a 409 on an update is not treated as "already exists" |
| updates the contact and replaces the same note on a later update | `HubSpot: a later push updates the same contact` | the note |
| maps HubSpot's failures to the contract's codes | `HubSpot: maps HubSpot's failures to lasting or passing codes, never its text` | the source's codes (`rate_limited`, `auth_expired`, `validation`, `unavailable`) are `http_<status>` / `connect_failed`, lasting or passing, through `failureOf`. Covers 429 with `retry-after` 2, 401, 403, 404, 422, 503 with `retry-after`, a deal create refused with 403, and offline for a push and for the account call |
| tests the connection and refreshes an expiring token | `HubSpot: tests the connection with the account call` | OAuth refresh and `credentialsExpireSoon`: OAuth belongs to track TOAU |

These cases are new: the brief's "known id answered 404", the longest push, the four deal cases, the timeout bound, the encoding and refusal case, and the registration and mapping case.

Every push case checks what the fake received: method, path, JSON body, and `authorization: Bearer <token>` filled in by the gate (with the host and the idempotency key in the create case). `expectNoToken` checks that the token is in no result and in no `tenant.connector_calls` row of the connection.

## Deviations

- **Labels.** They are in the client catalog `packages/i18n/locales/en.json` (namespace `connectors`, `hubspot.*`, including the adapter's objects and fields), and `ar-XB.json` was regenerated with `pnpm i18n:test-language`. The brief named `packages/server/src/connectors/locales/en.json`, but the registry test reads connector labels from the client catalog, and the server file holds only texts the server sends itself (HubSpot sends none). Recorded in DECISIONS.
- **Contacts `maxCalls` is 6, not 5.** The brief's list leaves out the first update of a known id that answers 404, so the longest push makes six calls, and a test proves it. Contact operations wait 2,500 ms (6 × 2,500 = 15 s). Deal operations and the account call wait 5,000 ms (deals: `maxCalls` 3).
- **Deals: a known id answered `http_404` is treated as unknown.** The push creates the deal, searching first only when `recovering`, the same way contacts handle it. The brief only said "known → update_deal". Recorded in DECISIONS.
- **New feature key `integrations.hubspot`, wired into existing lists.** It is appended to `FEATURES`. Wiring it in needed edits outside "Owns", the same way T03S03 and T07CS02a did:
  - the key list and title of `packages/api-contract/test/contract.test.ts` (not a frozen `test/contract/**` file);
  - `integrations.*` left out of the test plans of `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts`.
- **`packages/server/test/connectors/registry.test.ts` updated.** Its exact list of registered connectors now includes `hubspot`, and its import scan covers `types/hubspot.ts`. Nothing was loosened. The test listed every connector exactly, so adding a connector must add it there.
- **`connectors/index.ts` exports more.** It exports `hubspot`, `HUBSPOT_HOST`, `HUBSPOT_PROPERTY` and `HUBSPOT_TIMEOUT_MS`, as it does for `slack`. The adapter takes its `customTargets` pattern from `HUBSPOT_PROPERTY`, so the connector's validation and the mapping use one pattern.
- **The fake answers `401` to a call without a bearer header.** The source's fake did not check this. It is added so that a missing gate injection fails the tests.
- **UI.** Nothing new to defer (rule 16). Connections are created and tested through the existing generic Connections screen and `connections.*` procedures, so this step adds no `autobuild/UI_DEFERRED.md` line.

## Reuse and search (rules 14 and 15)

- **Reused, not ported:**
  - the connection store, sealed secrets and `connections.*` procedures, including `connections.test` (DECISIONS line as written in the brief);
  - `callConnector` and the gate;
  - `upsertByEmailOrPhone`, `failureOf`, `outputOf` and `stringify` (TINTS02);
  - `applyMapping` and `mappingIssues` (TINTS03);
  - the fake-vendor machinery (TINTS02).
- **Ported from the owner's repository** at commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`: `connectors/hubspot.ts` (endpoints, search and write bodies, 409 handling, the default mapping as a comment), the HubSpot part of `testing/fake-crms.ts`, and the HubSpot cases of `connectors.test.ts`. There are four `THIRD_PARTY.md` rows.
- **New code:** all of the deal code, because the source has none (DECISIONS line).
- **No npm search.** The only generic candidate is HubSpot's SDK (`@hubspot/api-client`), and the brief rules out a vendor SDK because calls must pass the gate. The code was ported from the owner's source instead.

## Skipped

- **Live HubSpot check (`pnpm test:live integrations-hubspot`).** There is no HubSpot account or token in the build. `docs/HUMAN_TODO.md` item 9.TINT-1 covers it: a developer test account, a private app with the scopes `crm.objects.contacts.read/write` and `crm.objects.deals.read/write`, `LIVE_HUBSPOT_TOKEN`, the command, and a note that the endpoints come from the source and were not checked against HubSpot's documentation here. `LIVE_HUBSPOT_TOKEN=` is added to `.env.example`.

## Files

- New:
  - `packages/server/src/connectors/types/hubspot.ts`
  - `packages/server/src/integrations/adapters/hubspot.ts`
  - `packages/server/test/integrations/adapters.test.ts`
  - `packages/server/test/live/integrations-hubspot.live.test.ts`
- Changed:
  - `connectors/types/index.ts`, `connectors/index.ts`, `integrations/adapters/index.ts` (one line each)
  - `packages/config/src/features.ts`
  - `packages/server/test/integrations/fake-vendors.ts` (HubSpot routes)
  - `packages/server/test/connectors/registry.test.ts`
  - `packages/api-contract/test/contract.test.ts`
  - `packages/server/src/testing.ts`
  - `packages/server/test/billing/support.ts`
  - `packages/i18n/locales/{en,ar-XB}.json`
  - docs and records: `docs/HOWTO.md`, `docs/HUMAN_TODO.md`, `docs/DECISIONS.md`, `THIRD_PARTY.md`, `.env.example`
