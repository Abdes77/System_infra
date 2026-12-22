One problem fixed, one note completed.

## Found and changed

1. **Serious (personal data): the plain number or address of a person could leave through two fields that are sent as they are.**
   `lead.lead_id` took any digits, so a telephone number written as digits only (`46701234567`) in `platformLeadId` went to TikTok in the clear. `event_id` took any `key`, so a key holding the person's address or number did too, also without consent. The test "gets out by another field" tried neither the digits-only form nor the key.
   - `src/hash.ts`: new `holdsPlain(text, email, phone)`. It compares without the country code and without separators, so other spellings are found.
   - `src/results.ts`: a lead id of at most 15 digits that holds the result's own number is `no_match_key`; a key that holds the result's own address or number is `id_invalid`, field `key`. Only that result is left out, the others go. A lead id of 19 digits is never taken for a number.
   - `test/results.test.ts`: one more left-out case (alone and among good ones), four keys for both event sources, a test that ids which only look like a number still go, and the search for plain data now covers `key` and the digits-only forms.
   - A line in `docs/DECISIONS.md`, and `id_invalid` in the `sendResults` note.
   - Limit: a number or an address of somebody else, or one in the key or lead id when `email` and `phone` are null, cannot be recognised. The caller must make keys from our own ids. `sendResults.parse` returns the key as it came, as the contract says.
2. **Minor:** the `sendResults` note said only that no page names an age. Doc 1835052398174274 says that a CRM event later than the attribution window (by default 7 days after a click) is matched to no ad, so a result that TikTok accepts can still show nothing. Added to the note. The 28 days stay our own limit and not confirmed.

Frozen contract files changed by the step: none.

## Checked without a finding

- Pages 1771101303285761, 1780896521680898, 1861366342223874, 1765596808589313, 1835052243486786 and 1771100965992450 read in full or in the parts used, 1771101186666498, 1835052338764993 and 1835052398174274 searched: paths, methods, field names, the 40 characters, 1,000 events, 48 hours and both hash pairs agree with the fixtures and the code. The 62 currencies were compared with the page by a script: no difference.
- Every fixture of the three operations against those pages; made-up codes and messages are marked `confirmed: false`.
- Refusals and errors made by the wire name a field and never a value; an error from an answer quotes only TikTok's own message, and TikTok gets only hashes.
- Consent: anything but `granted` gives no hash, for `crm` only the lead id, for `offline` nothing goes.
- `build` and `parse` decide with one function; order, repeated keys, 20001 and 40002.
- `maxResults` 650: the test measures real bodies; keys, hashes and values are filled.
- `readInstant` moved out of `leads.ts` with the same rule.

## Commands

- `pnpm test packages/ads-wire-tiktok`: 43 files, 1949 tests passed.
- `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- The full `pnpm verify` was not run again, as the brief says. The builder's run (`.tmp/tadt/verify-TADTS12.json`) is older than these changes; TADTS15 runs it on the final code.
- The line for this review stands in `autobuild/FABLE_OWED.md`.
