STATUS: DONE

## Done when

- `pnpm verify` exits 0: `verify: ok in 723.7 s` (wall time 12 min 4 s, on a loaded machine; an earlier run stopped at `pnpm lint` after about 40 s, because of two lint errors, now fixed).
- `pnpm test packages/server/test/integrations/adapters.test.ts packages/server/test/connectors/registry.test.ts`: 2 files, 49 tests passed. Eleven cases are titled `Housecall Pro: …` (the brief asks for at least 6).
- `pnpm check:no-crm-code`: `no-crm-code ok: 949 files`. `node tools/checks/egress-only.mjs`: `egress-only ok: 1943 files read, 637 server files checked for outward calls, 10 allowed`.
- `env -u LIVE_HOUSECALL_PRO_API_KEY pnpm test:live integrations-housecall-pro`: exit 0, prints `live integrations-housecall-pro: skipped, LIVE_HOUSECALL_PRO_API_KEY is not set (docs/HUMAN_TODO.md section 9)`; 1 test skipped.

## What was built

- Connector `packages/server/src/connectors/types/housecall-pro.ts`: key `housecall_pro`, feature `integrations.housecall_pro` (new, off), fixed host `api.housecallpro.com`, no settings, secret `apiKey` sent as `Token {{secret:apiKey}}`. Operations `search_customers`, `create_customer` (`notifications_enabled: false`, addresses as `addresses[]`), `update_customer` (no addresses), `create_lead`, `search_leads`, `company` (the test). Query values and ids are encoded and checked. Reads return ids only; a customer search hit also returns its email, numbers and first address id; a lead search returns the open leads' ids and creation time.
- Adapter `packages/server/src/integrations/adapters/housecall-pro.ts`: `customers` (`email_or_phone`, `upsertByEmailOrPhone` with `exactSearch: false`, so a loose hit is reused only on an exact email or number; maxCalls 4) and `leads` (`external_id`, parent `customer.` with `splitPrefixed`, maxCalls 5). The lost-lead recovery runs only when `recovering` and only for a customer that existed before the attempt; it adopts the newest open lead made within 24 hours. A first push never adopts. Every operation waits 3,000 ms (5 × 3,000 = 15 s); company waits 5,000 ms.
- Fake routes `HOUSECALL_PRO_FAKE_HOST` in `fake-vendors.ts`; tests in `adapters.test.ts`; live test `packages/server/test/live/integrations-housecall-pro.live.test.ts`; `.env.example` (`LIVE_HOUSECALL_PRO_API_KEY`); `docs/HUMAN_TODO.md` item 9.TINT-3; four `THIRD_PARTY.md` rows; DECISIONS lines, including the required `reuse existing upsertByEmailOrPhone …` line.
- Wiring: `connectors/types/index.ts`, `connectors/index.ts` exports, `adapters/index.ts`, `packages/config/src/features.ts`, the key list in `packages/api-contract/test/contract.test.ts`, `registry.test.ts`, and the catalog `packages/i18n/locales/en.json` (`ar-XB.json` regenerated with `pnpm i18n:test-language`).

## Source Housecall Pro cases (connectors.test.ts lines 595 to 720) and the cases that port them

1. "creates a customer (no notifications) and a lead carrying the report" is ported by `Housecall Pro: creates a customer (no notifications) and a lead, searched first by email then phone`. The report note part does not apply (a mapped `note` replaces it; the case asserts the note from a mapped field).
2. "recovering a lost push, adopts the open lead it made instead of creating another" is ported by `Housecall Pro: recovering a lost push adopts the open lead made instead of creating another`. The `isKnownRecord` half does not apply (the journal's stored vendor id, TINTS09). It is replaced by the cases for the newest of several open leads, a closed or too old lead, another customer's lead, and a customer just created. `Housecall Pro: a first push for a customer with an open lead creates its own` covers the first push. `Housecall Pro: the longest lead push makes exactly the object's maxCalls calls` covers the longest path.
3. "never reuses a customer the loose search found for another email or number" is ported by `Housecall Pro: never reuses a customer the loose search found for another email or number`.
4. "finds the customer by email, updates it later, and reports a refused key" is ported by `Housecall Pro: finds the customer by email, updates it later, and reports a refused key as lasting`. The `testConnection` half (401 then the label) is covered by `Housecall Pro: tests the connection with the company call`.

New cases: registration and mapping; customers (create, known id, 404 fallback); failure codes (401, 403, 404, 422, 429 with `retry-after`, 500, 503, offline); `maxCalls × policy.timeoutMs ≤ 15000`; encoding, the placeholder and refused inputs; a known lead without email or phone. Every case asserts the requests (method, path, query, body) and the `Token` header the gate filled in, and that the key is in no result and no `connector_calls` row.

## Deviations

- The brief names `packages/server/src/connectors/locales/en.json` for the labels. The registry test reads the client catalog, so the labels are `connectors:housecall_pro.*` in `packages/i18n/locales/en.json` (and `ar-XB.json`), as TINTS05 and TINTS06 did. I also edited `packages/api-contract/test/contract.test.ts`, `registry.test.ts` and `connectors/index.ts`, which the brief's Owns list does not name, because the HOWTO requires it and the tests fail without it. The contract change only adds the new key to the feature list.
- "The last attempt window": the adapter receives only `recovering`, not the time of the first attempt, and a row is retried for 24 hours, so the window is 24 hours (`HOUSECALL_RECOVERY_WINDOW_MS`). A lead whose answer names no `created_at` is adopted, as the source did. Recorded in DECISIONS. This is a point for the reviewer.
- There is no `lead_source` match in the recovery (the source had one), since reads return ids and times only. There is no lead update call in Housecall Pro, so a known lead's push updates its customer only when an email or number is mapped, and returns the known id with `created: false`.
- No search `page_size` on the lead list (the brief's URL has none).

## Reuse search (rule 14)

Housecall Pro has no usable MIT SDK that fits (rule 14: no vendor SDK in the brief). I used `failureOf`, `outputOf`, `upsertByEmailOrPhone`, `splitPrefixed`, the mapping, `defineConnector` and the fake harness already on main. No second copy was written; the source's `mappedText`, `sameEmail` and `samePhone` are replaced by the existing normalizers.

## Skipped

- The live check `pnpm test:live integrations-housecall-pro` needs a Housecall Pro MAX plan company and its API key. HUMAN_TODO entry: `docs/HUMAN_TODO.md` 9.TINT-3. The endpoints come from the source's November 2026 reading of the OpenAPI file and were not checked here.

UI_DEFERRED lines: none (no UI was built).
