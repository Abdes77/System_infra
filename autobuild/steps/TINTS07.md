# TINTS07 · Housecall Pro connector and adapter, following the exemplar

## Outcome

A tenant can connect Housecall Pro with an API key and push mapped record fields to its
customers and leads (`autobuild/SPEC.md` Q37.71). Built exactly as `docs/HOWTO.md` "Add an
integration adapter" says and as the HubSpot files of TINTS05 do; read those first.

1. **Connector** `packages/server/src/connectors/types/housecall-pro.ts`: key `housecall_pro`,
   feature `integrations.housecall_pro` (new, off), fixed host `api.housecallpro.com`, no
   settings, secret `apiKey` (`authorization: Token {{secret:apiKey}}`, as the source).
   Operations: `search_customers` (GET `/customers?q=<value>&page_size=10`),
   `create_customer` (POST `/customers`, `notifications_enabled: false` as the source),
   `update_customer` (PUT `/customers/{id}`), `create_lead` (POST `/leads` with `customer_id`),
   `search_leads` (GET `/leads?customer_id=&sort_by=created_at&sort_direction=desc`),
   `company` (GET `/company`, the `test`). Query values and ids encoded; `read` returns ids and,
   for searches, each hit's email and numbers only (for the exact-match check).
2. **Adapter** `packages/server/src/integrations/adapters/housecall-pro.ts`: objects `customers`
   (match `email_or_phone`; the source's `CUSTOMER_FIELDS` plus the address fields; Housecall
   Pro's `q` searches loosely, so a hit is reused only on an exact email or number, through
   `upsertByEmailOrPhone`) and `leads` (match `external_id`; fields `lead_source`, `note`, `tags`
   (text, comma separated as the source); the customer fields as the object's `parent: { prefix:
   'customer', object: 'customers' }` (TINTS02), targets `customer.<field>`, split with
   `splitPrefixed`: the adapter upserts the customer first; a lost lead create is recovered as the source does, **only when
   `recovering`** (TINTS02): the newest open lead of that customer made in the last attempt window
   is adopted instead of a new one; a first push never adopts). Each object states `maxCalls`
   (leads include the customer search, create or update) and every operation asks the gate for
   `policy.timeoutMs` so `maxCalls × timeout ≤ 15 s`. `PUT /customers/{id}` takes no addresses: an update leaves them out, as the source.
3. **Fake** Housecall Pro routes in `packages/server/test/integrations/fake-vendors.ts`, from
   the source's `testing/fake-crms.ts`.
4. **Tests** (every case titled `Housecall Pro: …`, the plan counts them): in `packages/server/test/integrations/adapters.test.ts`
   porting the source's Housecall Pro cases that apply: creates a customer (no notifications) and
   a lead; recovering a lost push (`recovering: true`) adopts the open lead made instead of
   creating another, a first push for a customer with an open lead creates its own; a case
   asserting `maxCalls × policy.timeoutMs ≤ 15000` for every operation; never
   reuses a customer the loose search found for another email or number; finds the customer by
   email, updates it later, and reports a refused key (401) as lasting; plus 429 with
   `retry-after` and 5xx as passing; the company test call. Assert the requests (path, query,
   body, the `Token` header filled by the gate) and that no key is in a result or call record.
   Live test `packages/server/test/live/integrations-housecall-pro.live.test.ts`, skipped without
   `LIVE_HOUSECALL_PRO_API_KEY` (added to `.env.example`).
5. `docs/HUMAN_TODO.md` section 9 (added lines): a Housecall Pro account on the MAX plan with
   API access and "API Leads" on, its API key in `LIVE_HOUSECALL_PRO_API_KEY`,
   `pnpm test:live integrations-housecall-pro`, and that the endpoints come from the source's
   reading of Housecall Pro's OpenAPI file (November 2026), not checked here.

## Port (source: clone as in TINTS02, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`)

Copy and adapt `packages/integrations/src/connectors/housecall-pro.ts` (customer search with the
exact-match rule, create, update, lead, recovery), the Housecall Pro parts of
`testing/fake-crms.ts` and `connectors/connectors.test.ts`. Drop: `reportNote` and
`transcriptNote` in the lead's note (a mapped `note` target replaces them), the zod credential
schema (sealed secrets), `PushRecovery.isKnownRecord` (the journal's stored vendor id, TINTS09).
`THIRD_PARTY.md` rows for each copied file. Write
`- TINTS07: reuse existing upsertByEmailOrPhone and the moved normalizers (address-keys.ts) instead of port of the source's mappedText, sameEmail and samePhone matching in housecall-pro.ts`
at the end of `docs/DECISIONS.md`.

## Rules for this step

- Reuse before port (builder rule 15): use `failureOf`, `upsertByEmailOrPhone`, the mapping,
  `splitPrefixed` and the fake harness; a duplicate of existing code is a MUST finding for the
  reviewer. Builder rule 14: no vendor SDK. No own AI harness. No UI (rule 16); `e2e/**`
  untouched. Vendor words only in the two vendor files (TINTS04). In the report, list each
  Housecall Pro case of the source's test file and the case that ports it, or why it does not
  apply. Quote your `pnpm verify` wall time.

## Read

- `docs/HOWTO.md` "Add an integration adapter"
- `packages/server/src/connectors/types/hubspot.ts`, `packages/server/src/integrations/adapters/hubspot.ts` (the exemplar)
- `packages/server/src/integrations/{adapter,common}.ts`, `packages/server/test/integrations/fake-vendors.ts`, the `HubSpot: …` cases of `adapters.test.ts`
- the source's `connectors/housecall-pro.ts`, `connectors/connectors.test.ts` lines 595–720

## Owns

- `packages/server/src/connectors/types/{housecall-pro,index}.ts`, `packages/server/src/connectors/locales/en.json`, `packages/config/src/features.ts` (one key)
- `packages/server/src/integrations/adapters/{housecall-pro,index}.ts`; additions to `packages/server/test/integrations/{adapters.test,fake-vendors}.ts`; `packages/server/test/live/integrations-housecall-pro.live.test.ts`
- `docs/HUMAN_TODO.md` (added lines), `.env.example`, `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `tools/checks/**`; `packages/server/src/connectors/types/{hubspot,gohighlevel}.ts`,
  `packages/server/src/integrations/adapters/{hubspot,gohighlevel}.ts`,
  `packages/server/src/integrations/{adapter,common,registry,mapping}.ts`; the `HubSpot: …` and
  `GoHighLevel: …` cases; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/integrations/adapters.test.ts packages/server/test/connectors/registry.test.ts` passes, with at least 6 cases titled `Housecall Pro: …`
- `pnpm check:no-crm-code` and `node tools/checks/egress-only.mjs` pass
- `env -u LIVE_HOUSECALL_PRO_API_KEY pnpm test:live integrations-housecall-pro` exits 0 and says it skipped

## Out of scope

- Jobs and procedures (TINTS08 to TINTS11); Jobber and ServiceTitan (TINT2).

## For the reviewer

Check the exact-match rule (a loose search hit of another address is never reused), the lead
recovery, the `Token` header only as a placeholder, ids and query values encoded. Flag any
duplicate of existing code as a MUST. Always write `autobuild/reports/TINTS07.review.md`, even
with no findings.
