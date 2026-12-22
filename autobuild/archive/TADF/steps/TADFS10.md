# TADFS10 · Lead forms, leads, hook

## Outcome

The wire makes and lists lead forms, reads leads, and checks and reads Meta's lead notification. The notification
arrives on an open address, so its signature check is a security boundary.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 707 725 listLeadForms createLeadForm subscribeLeads listLeads getLead "Lead notification"`
- packages/ads-wire-meta/src/wire.ts (the types of these operations); the exported signatures of src/{request,errors,money,time,json,tables}.ts
- test/fixtures/ of listLeadForms, createLeadForm, subscribeLeads, listLeads, getLead

## Owns

- src/{leads,lead-hook}.ts and their tests
- src/registry.ts (own entries), test/conformance/open.json (own names leave `code`), test/fixtures/ (own operations: adding, correcting by the common file's section 4)

## Do not change

- the runner (`test/conformance.test.ts`, `test/conformance/{run,context}.ts`), `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Interfaces

`src/lead-hook.ts` exports `leadHook: WireLeadHook`; TADFS12 puts it into `wire`. `verify` uses HMAC of `@noble/hashes`
over the raw bytes and compares all bytes in constant time.

`src/leads.ts` exports `OPEN_QUESTION_LABEL = 'Message'`: the text people read at the open question, because the contract has
no field for it. One line `- TADFS10: ...` in `docs/DECISIONS.md` says so and calls it a gap in the contract.

## Rules

Builder rule 14: this step holds generic code. One short search (installed packages, then npm) before you
write it; the only dependency allowed stays `@noble/hashes`; `Rule 14:` says what was searched and used.

- createLeadForm: `thank_you_page` with `title` (the `headline`), `button_type` `VIEW_WEBSITE` and `website_url`; `postal_code` is
  `POST_CODE`.
- subscribeLeads is proven by `success` `true` or `"true"`. A form with an absent or unknown `status` is not active.
- No field marks a test lead: `test` is false, and a missing `ad_id` proves nothing.

## Tags

- `form-label:` the open question holds `OPEN_QUESTION_LABEL`; the thank-you page has title, button and address
- `forms-status:` only `ACTIVE` is active
- `form-throws:` `notify` not null, an unsafe address, no question, or a name without the marker
- `leads-from:` a UTC instant, and a day counted from 00:00 in the account's zone; `formId` null throws
- `lead-absent:` 803 gives null, 100/33 is an error; `clickId` null; an answer without id or time is `unknown`
- `leads-no-success:` a form without id, or a subscription without `success`, is `unknown`, `unknown`
- `hook-forged:` another secret, body or prefix, a changed last byte, an empty secret: false
- `hook-cut:` a missing, short, long, upper-case or non-hexadecimal header: false, never a throw; a right one (from `node:crypto` in the test): true
- `hook-read:` one entry per Page with all its leads; other changes ignored; no lead gives null; 1,000 broken bodies never throw

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s10`, `node autobuild/steps/tadf-checks.mjs open s10` and `node autobuild/steps/tadf-checks.mjs fixtures all` pass: listLeadForms, createLeadForm, subscribeLeads, listLeads, getLead are built and all their fixtures pass
- the report has the line `Verify: exit 0` and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:`

## Out of scope

- The route, the job and the store of leads (TADI); the Page's token (TADH, TADF2).

## For the reviewer

- Attack `verify`: forged, cut, doubled and folded headers, prototype names, empty and long secrets, invalid UTF-8.
- Attack `read`: huge lists, ids that are not digits, `__proto__`; check that no lead value stands in an error message.
