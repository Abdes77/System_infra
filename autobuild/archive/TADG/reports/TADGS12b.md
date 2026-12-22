STATUS: DONE

# TADGS12b · Lead forms, leads, notifications

## Done when

1. **The four folders of fixtures pass.** `pnpm test packages/ads-wire-google` → `Tests 2508 passed (2508)`.
   Every file of `listLeadForms`, `createLeadForm` and `listLeads` runs: `build*` through `expectRequest`, `answer*` and `error*` through `parse` with `toEqual`, and each
   request through `unknownNames` (empty) and `accountOf`. Every notification of `leadHookFixtures()` runs through `verify` and `read`.
2. **An answer's text changes nothing, and a member given twice counts as in `JSON.parse`.** Same command, `test/lead-hook.test.ts`: "what a visitor typed" (nine texts, among them
   `"form_id": 5` and `"google_key": "…"`, as value and as name of a member, before and after the real members) and "a member given twice" (also with an escaped name, and with a
   broken last one).
3. **300 generated notifications (seeded).** Same file: whole, cut, doubled, with changed bytes, and binary, 60 of each. None throws, none is taken with one of eight wrong keys.
   With the right key, `verify` is compared with what `JSON.parse` sees in each of them; where `read` gives a lead, so are its form and lead id.
4. **`pnpm verify` ran to its end.** One run. No code, test or document changed after it; only this report was written.

Verify: exit 0 in 1727 s

- That run: `Test Files 1495 passed | 26 skipped (1521)`, `Tests 58092 passed | 48 skipped (58140)`. This step's 188 tests skip nothing.
- The time is over the 1,000 to 1,400 s the brief calls normal (TADGS12a had 1750 s). No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before, passed (9 tests).

Further check: I broke the code on purpose in 14 places, one at a time, and put each back. 13 made tests fail. One did not: comparing 31 of the 32 bytes of the hashes. I added a test
that stands in for the hash and counts the bytes read; that change now fails too. Afterwards I only gave the hashing in `isSameKey` a small function of its own; the tests
passed again, the 14 changes were not repeated.

## What was built

- `packages/ads-wire-google/src/leads.ts`: `listLeadForms`, `createLeadForm`, `listLeads`. Tests: `packages/ads-wire-google/test/leads.test.ts`.
- `packages/ads-wire-google/src/lead-hook.ts`: `leadHook`. Tests: `packages/ads-wire-google/test/lead-hook.test.ts`.
- Not exported from `src/index.ts`; that is a later step, as for the operations before.
- `utcOf` was compared with OP16: it reads Google's form (`2026-12-01 12:32:45-08:00`) and the one without an offset. No correction was needed.

Fixture corrections: none.

Existing code: SHA-256 comes from `@noble/hashes`, which is installed; JSON is read by the language's own parser, also for `form_id` (every number is put in quotes as it was sent, then
parsed). The fixtures and the research document left no request shape open. So nothing was searched, no page was opened, nothing was copied and no dependency was added.

## Deviations:

- `read` of an operation returns a `WireAnswer`, as the brief's "From earlier reviews" says.
- `campaignId` is the full id, because OP16 says that budget and kind can be read with a lead; the stand-in `<campaign>~0~O` is not used. It is null when Google names no campaign.
- Checks the brief does not name: `createLeadForm` throws for an empty `notify.key`; `verify` refuses a key, sent or ours, with half a character pair; a page of leads that names itself as
  the next one, and a page of forms whose ids do not rise, are unreadable (class `unknown`).
- `form_id` must be a positive whole number of at most 19 digits, bare or in quotes, else `read` gives null. `lead_id` must be a text that is not empty.

The choices are four lines in `docs/DECISIONS.md`.

## For `WIRE_NOTES`

- **Leads are made only from `listLeads`, never from the id of a notification.** OP21 is not confirmed: no page says that `lead_id` of the notification and `id` of `listLeads` are equal, nor
  that `form_id` is the number of the form's asset. Both ids are given as Google gives them. This holds for `listLeads` and for `leadHook`.
- `read` of `leadHook` does not look at the key: ask `verify` first. Find the form by the address that was called and its key, too.
- A test notification is read like a real one; `listLeads` never has its lead.
- `listLeads` compares whole days in the account's zone, so it can give leads from some hours before `from`. The caller knows a lead by its id.
- Keep `now` and `from` of `listLeads` the same while going through the pages of one list. A `from` over 60 days old moves with `now`; past midnight the query would differ from the one Google's
  page token belongs to. The cursor holds only Google's token, as the fixtures want, so the wire cannot see this.
- One lead that cannot be read (no time, no form) makes its whole page an error, so that no lead is lost without a word.
- The request of `createLeadForm` holds the form's key in its body: never log it.

## Not proven here

- That Google takes a plain day in the condition on `submission_date_time` (OP16), and what `finalUrls` does on a lead form, is on no page. The fixtures say `confirmed: false`; only a live account
  can show it.
- That the time of `verify` does not depend on the key was shown by counting the bytes read, not by measuring time.

Skipped: none. This step has no live check of its own; the track makes no call to Google.
