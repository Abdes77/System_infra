# TINTS07 review: Housecall Pro connector and adapter

Reviewed: git diff 200e0104..cd14d31e (the connector, the adapter, the fake routes, the tests, the live test, the wiring and the docs), compared with the source's `packages/integrations/src/connectors/housecall-pro.ts` at 5e75fe36, `common.ts` and the HubSpot and GoHighLevel exemplars.

## Problems found

1. **Lead recovery adopted a lead whose time was unknown. Medium (correctness, against the brief).**
   `lostLeadOf` adopted the newest open lead of the customer when the list answer named no `created_at`. The brief allows adopting only a lead "made in the last attempt window". The port also dropped the source's `lead_source` match, so an undated open lead could be one a person made long before. A recovering push would then take that lead over and never create its own.
   Changed: `packages/server/src/integrations/adapters/housecall-pro.ts` `lostLeadOf` now adopts only a lead that has a time and falls inside `HOUSECALL_RECOVERY_WINDOW_MS`, picking the newest. Test added to `Housecall Pro: recovering a lost push adopts the open lead made instead of creating another`: a lead with no `created_at` is not adopted, the push searches and then creates its own lead, and no key appears. I appended a `TINTS07 (review)` line to `docs/DECISIONS.md` and corrected the matching sentence in `docs/HUMAN_TODO.md` 9.TINT-3 (that sentence was written in this step).

## Checked, no change needed

- Exact-match rule: `upsertByEmailOrPhone` is called with `exactSearch: false`. Each hit's values are its email and numbers, and a hit that holds neither has `values: []`, so it is never reused. The test with a loose hit for another address covers this.
- Recovery runs only when `recovering` and only for a customer that existed before the attempt. A first push never searches the leads, and closed leads, too-old leads and another customer's leads are left out. All of these are tested.
- The `Token {{secret:apiKey}}` header is only a placeholder that the gate fills in. Tests check the header that reaches the fake and that the key appears in no result and no `connector_calls` row.
- Ids are checked against `[A-Za-z0-9_-]{1,100}` and passed through `encodeURIComponent`. `q` and `customer_id` are encoded.
- `maxCalls` (customers 4, leads 5) × 3,000 ms is at most 15 s. I traced the longest paths by hand and they match.
- `PUT /customers/{id}` sends no addresses. A create sends `notifications_enabled: false`.
- Reads return ids and, for searches, the email and numbers of each hit. The builder also returns the first address id and the open lead's time, which `address_id` and the recovery window need.
- Reuse: `failureOf`/`outputOf`, `upsertByEmailOrPhone`, `splitPrefixed`, the mapping and the fake harness are used. No second copy of the matching or normalizing code exists. Two small helpers, `hasText`/`identifies` and `answerOf`, look like the GoHighLevel ones. They are a few lines of glue, and `common.ts` is frozen for this step, so I did not flag them as a duplicate implementation.
- No HubSpot or GoHighLevel case or file was changed. No frozen contract file was changed (`packages/api-contract/test/contract.test.ts` is not under `test/contract/`; the builder only added the new feature key there). `e2e/**` was not touched and no UI was built.
- `THIRD_PARTY.md` has rows for all four ported files (source URL, branch, commit, owner's own code, changes made). Nothing was copied from n8n or the SPEC section 4 projects.
- Left as is (low): a `search_leads` 4xx is a lasting failure, where the source fell back to creating a lead on a validation error. A known lead whose customer's email changed creates a new customer and does not update the old one, because no customer id is stored, as with GoHighLevel. The adapter only receives the `recovering` flag, so the 24-hour window is the closest correct reading.

## Commands run after the fix

- `pnpm test packages/server/test/integrations/adapters.test.ts packages/server/test/connectors/registry.test.ts`: 2 files, 49 tests passed.
- `pnpm check:no-crm-code`: ok. `node tools/checks/egress-only.mjs`: ok.
- `env -u LIVE_HOUSECALL_PRO_API_KEY pnpm test:live integrations-housecall-pro`: exit 0, printed that it skipped.
- `pnpm verify`: `verify: ok in 698.3 s`, exit 0.
