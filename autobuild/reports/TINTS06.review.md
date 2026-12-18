# TINTS06 review: GoHighLevel connector and adapter

## Problems found

1. **Recovery could adopt a closed opportunity (medium, fixed).** The source's recovery
   (`findWhatALostPushMade`) only adopts an opportunity whose `status` is `open`, and it checks
   this on the answer. The port moved that check into a `status=open` query parameter of
   `GET /opportunities/search`, which is new code that nobody has checked against HighLevel
   (HUMAN_TODO 9.TINT-2). If HighLevel ignores that filter, a recovering push could adopt a
   won, lost or abandoned opportunity that is the contact's only one in the pipeline, and
   overwrite it with the mapped fields.
   Fix in `packages/server/src/connectors/types/gohighlevel.ts` (`readSearch`): an answer item
   whose `status` is set and is not `open` is now left out of `ids` and not counted in `total`.
   The read still returns ids only.
   New test: `GoHighLevel: recovering never adopts a closed opportunity, even when HighLevel
   ignores the status filter` in `packages/server/test/integrations/adapters.test.ts`. It sends
   a search answer holding one won opportunity, and the push creates a new one. It then sends
   an answer holding one lost and one open opportunity, and the push adopts the open one. The
   first half fails without the fix: the adapter tried to update `opp_won`.
   The source also checks `pipelineId` and `source` on the answer. Those checks were not
   restored: `read` cannot see the connection's settings, and `source` is not part of this
   design (DECISIONS records this). The `pipeline_id` query filter comes from the source itself.

2. **Small duplicated helper (low, not changed).** `answerOf` in the GoHighLevel connector is the
   same 8-line JSON-body reader as the private one in `connectors/types/hubspot.ts`. The brief
   says to copy the exemplar's shape, and `hubspot.ts` is frozen for this step, so a shared
   helper cannot be pulled out here. A later step that touches both files could merge them.
   This is not a duplicated feature (rule 15): `failureOf`, `outputOf`, `splitPrefixed`,
   `stringify`, the mapping and the fake harness are all reused. `upsertByEmailOrPhone` does
   not fit, because HighLevel's own upsert does the matching.

## Checked with no change needed

- Vendor shapes against the source (`packages/integrations/src/connectors/gohighlevel.ts` at
  5e75fe36):
  - Contacts: `STANDARD_FIELDS` match, `/contacts/upsert` when there is an email or phone and
    `/contacts/` otherwise, `locationId` on create, no `locationId` on `PUT /contacts/{id}`.
  - Opportunities: the body (`locationId`, `pipelineId`, `pipelineStageId`, `contactId`,
    `status: open`) and the search query `location_id` / `contact_id` / `pipeline_id` match.
  - Location: `GET /locations/{id}` is the test call.
  - Custom fields are `{ key, field_value }` as the brief says, a change from the source that
    DECISIONS records.
- The `version` header is `v3`, the source's `GHL_API_VERSION`. It is sent on every operation,
  and the tests assert it on every request.
- The token is only ever the `Bearer {{secret:token}}` placeholder. The tests plant a token and
  assert it appears in no result and no `connector_calls` row. Every id is checked against
  `^[A-Za-z0-9_-]{1,64}$` and passed through `encodeURIComponent`, and refused ids send nothing.
  `read` returns ids only, plus the upsert's boolean `new`.
- Recovery runs only when `recovering`. A first push never searches; a test proves that a first
  push for a contact with an open opportunity creates its own. If more than one opportunity
  matches, nothing is adopted.
- `maxCalls`: contacts 2 and opportunities 4, with 3,750 ms per call (4 × 3,750 = 15,000). The
  longest opportunity path makes exactly 4 calls, and a test asserts this. `settings_missing`
  is raised before any call is made.
- Rules: the feature key `integrations.gohighlevel` is new and off. The THIRD_PARTY rows cover
  every copied file. The DECISIONS line is word for word as the brief gives it. The
  HUMAN_TODO 9.TINT-2 entry and both `.env.example` variables are there. No UI was built.
  `e2e/**` and the frozen files are untouched: no `packages/*/test/contract/**` or
  `docs/contracts/**` file changed.

## Commands run after the fix

- `pnpm test packages/server/test/integrations/adapters.test.ts packages/server/test/connectors/registry.test.ts`:
  36 passed, including 16 `GoHighLevel: …` cases.
- `pnpm check:no-crm-code`: ok. `node tools/checks/egress-only.mjs`: ok.
- `env -u LIVE_GOHIGHLEVEL_TOKEN -u LIVE_GOHIGHLEVEL_LOCATION_ID pnpm test:live integrations-gohighlevel`:
  exit 0, prints "skipped".
- `pnpm verify`: exit 0 in 675.9 s.
