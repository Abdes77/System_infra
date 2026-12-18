# TINTS05 review: HubSpot connector and adapter

Reviewed: `git diff c93b1706 19579e23` against `autobuild/steps/TINTS05.md`, and the source at commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1` (`connectors/hubspot.ts`, `testing/fake-crms.ts`,
`connectors.test.ts`).

## Problems found and fixed

1. **A 409 whose second search misses failed as lasting (medium, correctness).**
   `pushContact` in `packages/server/src/integrations/adapters/hubspot.ts` threw the lasting `http_409`
   when the search after HubSpot's "already exists" found nothing. The usual cause of that 409 is the
   same as the cause of the miss: HubSpot's search index lags behind a recent write, and the second
   search runs milliseconds after the first. So a push for a contact HubSpot already holds failed for
   good and was never retried, even though a later attempt would find the contact.
   - Fix: that case now throws a passing `http_409` (`lasting: false`). No second contact can be
     created either way, because HubSpot refuses a duplicate email.
   - Test: the 409 case in `packages/server/test/integrations/adapters.test.ts` now asserts the
     passing code. A retry then finds the contact by its first search and updates it, with one
     contact in the fake.
   - Line added at the end of `docs/DECISIONS.md`.
2. **Where the endpoints came from was misstated (low, documentation).** The connector header and
   the step's line 9.TINT-1 in `docs/HUMAN_TODO.md` said all contact and account endpoints were read
   from HubSpot's documentation. The source says only the contact create and update were read from it
   (2026-11-12); the search and account-info endpoints were written from memory. Both texts now say
   this, so the person running the live check knows which endpoints to compare first.

## Checked, no change needed

- **Token.** It is only the placeholder `Bearer {{secret:token}}`. The gate fills placeholders in
  headers and URL, never in a body, so a record value of `{{secret:token}}` cannot pull the token in.
  Tests assert that no token appears in a result or a `connector_calls` row.
- **Ids.** Each must match `^[0-9]{1,30}$` and is put in the path with `encodeURIComponent`. Answers
  are read as `{ id }` or `{ total, ids }` only.
- **Values sent.** Every value comes from the mapping. Property names are checked against
  `^[a-z][a-z0-9_]{0,99}$` and objects are built with `fromEntries`. Values are capped at 10,000
  characters and 200 properties.
- **No second object from the 409 and deal recovery paths.**
  - The 409 path runs only for a 409 that answered `create_contact`.
  - A deal is adopted only when `recovering` is set and the search answers `total` 1 with one id.
  - A first push never searches.
  - Mapping trims text, so the trimmed search name is the same as the name that was sent.
- **Call budget.** `maxCalls` × timeout: contacts 6 × 2,500 ms and deals 3 × 5,000 ms, so each is at
  most 15 s. The gate applies each operation's `policy.timeoutMs`. Six contact calls (not the brief's
  five) is correct: the known-id update answered 404 is also a call. This is recorded in DECISIONS.
- **No duplicate code.** The step reuses connections, sealed secrets, `callConnector` and the gate,
  plus `upsertByEmailOrPhone`, `failureOf` and `outputOf`, the mapping, and the fake-vendor machinery.
  It adds no HTTP helper, normalizer or connection store and no vendor SDK.
- **Brief items.**
  - The feature key is off.
  - Labels are in the client catalog. This deviates from the brief, is recorded in DECISIONS, and is
    what the registry test reads.
  - There are 15 cases titled `HubSpot: …`.
  - The report maps all 6 HubSpot cases of the source.
  - The HOWTO section matches the code.
  - The live test skips without `LIVE_HUBSPOT_TOKEN`.
  - `.env.example` has the new line.
  - There are 4 `THIRD_PARTY.md` rows in the TINTS02 format.
  - The reuse line is in DECISIONS.
  - No UI was added and `e2e/**` is untouched.
- **Frozen files.** None changed. `packages/api-contract/test/contract.test.ts` is not under
  `test/contract/`. The step did not touch `tools/checks/**` or the TINTS02 integration files.
- **Copied code.** Everything copied is the owner's own code. Nothing comes from n8n or from the
  projects listed in SPEC section 4.

## Commands run after the fixes

- `pnpm verify`: exit 0 (`Tests 32531 passed | 31 skipped`, `verify: ok in 699.7 s`).
- `pnpm test packages/server/test/integrations/adapters.test.ts packages/server/test/connectors/registry.test.ts`: 21 passed.
- `pnpm check:no-crm-code`: ok.
- `node tools/checks/egress-only.mjs`: exit 0.
- `env -u LIVE_HUBSPOT_TOKEN pnpm test:live integrations-hubspot`: printed the skip line, `1 skipped`, exit 0.
