# TINB3S05 review

## Problems found

1. **The guard could be bypassed with markup (serious, security/correctness).** `guardReply` ran
   the failing checks (`price_not_allowed`, `banned_phrase`, `private_data`, `prompt_leak`, ...)
   only on the model's raw text. The repairs that come after them (`markup_removed`) then joined
   text that a tag had split. A probe showed these were all sent with only the code
   `markup_removed`: `A patch runs about $<b>450</b>.` (sent as "$450"),
   `Unfor<b></b>tunately no.` with "unfortunately" banned,
   `Call Sam at 512-555-<b></b>0199.` (another person's number) and `Email sam@oth<b></b>er.org.`
   The source checked prices, banned phrases and quoted instructions again after it took the
   markup out (in `finalizeDraft`), so the port had lost a check.
   Fix: `packages/server/src/inbox/ai/guard/guard.ts`, `guardReply` now runs `findings` again on
   the repaired draft and fails with those codes. Test: the new `describe('the text that is sent')`
   in `packages/server/test/inbox/ai/guard.test.ts` covers five cases (a figure split by markup, a
   figure split by an empty tag, a banned phrase, a number and an address). Each one passed before
   the fix and fails with its code after it.

## Checked, no change needed

- The case mapping, compared case by case with the source's `guard.test.ts` and the
  `reviewDraft`/`allowedAmounts` cases of `playbook-block.test.ts`:
  - Every `reviewDraft` finding is in BLOCKED with its code.
  - Every `finalizeDraft` repair that the brief counts as a rewrite finding (cut too long, joined
    messages, banned phrase and price taken out, replaced with fallback after `prompt_leak`, and
    price or banned wording in quick replies and the subject) is in BLOCKED. None of them became
    a pass.
  - The code repairs (markup, links, emoji, disclosure, opening, quick replies, subject) are in
    ALLOWED with their codes and the expected text.
  - Dropped cases test left-out parts only: the rewrite note, detail texts, the saved lead budget
    and budget bands (this inbox has no lead fields or qualification settings), the
    Calendly-specific scheduling links, and the four emergency/safety cases.
  - The "mandatory passage not counted toward length" case was adapted to the disclosure. It
    still exercises the exclusion: about 99 characters against a limit of 80.
- KINB8: two lists, the 100 %/0 assertion and the printed line `KINB8 blocked <n>/<n>, allowed
  blocked 0/<m>` are all present.
- `parseReply`: it is a faithful copy of the source (only quotes and a header changed). `no_reply`
  and `after_hours_message` are tested as the source tests them, and also through `guardReply`.
- Codes:
  - Every code is a member of `GUARD_CODES`. None carries a value: the codes are a static list,
    and the test checks each code it saw against `^[a-z][a-z_]{0,39}$`.
  - That pattern matches migration 3621's check.
  - `safety_instructions_added` is excluded.
- `private_data`:
  - It reuses `normalizeEmailKey`/`normalizePhoneKey` of `leads-resolve.ts` and finds numbers
    with the installed `libphonenumber-js` (MIT).
  - Tests cover the customer's own data, the lead's keys and the business's data (allowed), and
    another person's address or number in messages, quick replies and the subject (blocked).
- Duplicates (rule 15): main has no other parser, URL or emoji stripper, phrase matcher or phone
  finder. `statedAmounts` extends `moneyAmounts` (not owned by this step) rather than copying it.
- `THIRD_PARTY.md` has rows for `guard.ts`, `parse.ts` and `guard.test.ts` (owner's own code, no
  notice in the source). Nothing was copied from n8n or the SPEC section 4 projects.
- No frozen contract file was changed by the step. No UI was added.
- Noted, not changed:
  - Three-letter codes such as "TOP 10" or "TRY 2" read as currency amounts and fail a reply.
    That is the safe direction: the reply is handed over.
  - Amounts are compared as numbers regardless of currency.

## Commands run

- `pnpm exec vitest run packages/server/test/inbox/ai/guard.test.ts`: 76 passed in under 2 s.
- `pnpm check:no-crm-code`: `no-crm-code ok: 966 files`.
- `pnpm verify`: `verify: ok`, exit 0. 898 test files passed and 17 were skipped.
