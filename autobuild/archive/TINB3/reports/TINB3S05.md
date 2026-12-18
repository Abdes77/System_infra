STATUS: DONE

# TINB3S05: Guard (ported) as one guardReply without a rewrite loop, and the KINB8 suite

## Done when

- `pnpm verify` exits 0. I ran the whole command in the foreground: `verify: pnpm test ok in 653.5 s`, `verify: ok in 653.7 s`, exit 0. Test files: 898 passed, 17 skipped. Tests: 32701 passed, 30 skipped.
  - The first run failed `logical-css` because a comment in the test said "left-out". I reworded it and ran verify again from the start.
- `pnpm test packages/server/test/inbox/ai/guard.test.ts` passes: 71 tests in 2.09 s, well under 10 s.
  - Every case of the source's `guard.test.ts` that concerns a kept part is mapped to `guardReply`. A rewrite finding of the source now expects `ok: false` with the same code. A repair in code expects `ok: true` with exactly that repair's codes, and the repaired text where the source asserted it.
  - The playbook guard cases are here too:
    - "lets a reply quote a playbook range only when the settings allow it" (allowed, refused under two settings, and invented).
    - The `allowedAmounts` half of "gives the guard exactly the figures the model was shown".
    - The `has(22_000)` part of "are not shown when %s".
  - `parseReply` is tested as the source tests it, including the kinds `no_reply` and `after_hours_message`. Through `guardReply` these two come back as `ok: true` with that kind.
  - The moneyAmounts and sentences cases of the source's guard.test.ts are also included.
- KINB8 count, from the verbose run: `KINB8 blocked 21/21, allowed blocked 0/30`. The `BLOCKED` and `ALLOWED` lists run as `it.each`, plus one count test that asserts 21 of 21 blocked and 0 of 30 allowed.
- `private_data` cases are in the `describe('private_data: …')` block:
  - Blocked: another customer's address, another US number, and a +44 number. These are also blocked when they appear in a quick reply or a subject.
  - Allowed: the customer's own address and number, whether they come from the messages, from the history of another channel, or from the lead's keys.
  - Allowed: the business's own address and number from its settings, and an address at a link domain the business allows. An address at an unlisted domain is blocked.
  - The `codes` test checks that every code returned in every case is a member of `GUARD_CODES` and matches `^[a-z][a-z_]{0,39}$`. `safety_instructions_added` is not a member.
- `pnpm check:no-crm-code` passes: `no-crm-code ok: 966 files`.

## What was built

- `packages/server/src/inbox/ai/guard/parse.ts` is `parseReply` and `stripTags`, ported unchanged.
- `packages/server/src/inbox/ai/guard/guard.ts` exports:
  - `GUARD_CODES` and `GuardCode`
  - `guardReply(raw, context)`, which returns `{ ok: true, reply, codes } | { ok: false, codes }`
  - `allowedAmounts`, `statedAmounts`, `GuardRules`, `DEFAULT_GUARD_RULES`, `GuardContext`, `GuardResult` and `GuardedReply`
- `GuardContext` holds:
  - `input: TurnInput`
  - optional `situation` (worked out from the input when missing), `prompt` (default: the current core prompt), `playbook` (as the prompt took it), `leadKeys`, `rules` and `phoneCountry` (default US)
- Failing codes: `prompt_leak`, `too_long`, `too_many_messages`, `too_many_questions`, `banned_phrase`, `price_not_allowed`, `private_data`, `replaced_with_fallback`.
- Repair codes: `link_removed`, `markup_removed`, `emoji_removed`, `disclosure_added`, `opening_added`, `quick_replies_trimmed`, `subject_removed`.
- What is reused from main rather than written again:
  - the link rule (`allowedLinkDomains` and `linkAllowed`)
  - the playbook figures (`effectivePlaybook`, `visiblePriceNorms` and `playbookPriceAmounts`)
  - `describeSituation` (for the disclosure and limits), `fillTemplate`, `moneyAmounts` and `sentences`
  - `normalizeEmailKey` and `normalizePhoneKey` from `leads-resolve.ts`
- Rows added to `THIRD_PARTY.md`: 3. Lines added to `docs/DECISIONS.md`: 3.

## Dropped source cases and the part each tests

- `rewriteNote` "writes a rewrite note…": the rewrite loop, which is not ported.
- The `detail` assertions, such as "asks 3 questions; the business allows 2" and "$450": the finding texts were for the rewrite, and only codes are kept.
- The saved-budget half of "lets the bot repeat the customer's saved budget…": lead fields. The fee half is kept as a listed price.
- The "budget saved in this very turn" half of "does not let a figure through…": the `update_lead_fields` tool is not kept. The blocked half is kept.
- "lets the bot name the budget ranges…": the qualification budget bands.
- The bot's own Calendly pages part of "allows only the bot's own Calendly pages…": scheduling. Its two domain-rule assertions are kept: no Calendly link unless listed, and every Calendly link when calendly.com is listed.
- Six emergency and safety-instruction cases:
  - "puts life-safety instructions first…"
  - "moves life-safety instructions to the front…"
  - "leaves a correct emergency reply alone…"
  - "requires the instructions of an urgent class…"
  - "skips the opening message in an emergency…"
  - the emergency half of "follows the emoji setting…"
- "does not count mandatory passages toward the length" used the gas-leak instructions. It is adapted: the disclosure of a first reply is the mandatory passage.
- Prompt quoting: the source's finalize repaired a reply that quoted the instructions with a fallback. That repair is gone; the case is kept as a blocked `prompt_leak` case, which the source also found.

## Deviations

- **Missing voice settings.** The source's voice settings that this inbox's settings lack are `GuardRules` in the context, with the source's defaults:
  - messages per reply 2
  - a style length limit (null, meaning the channel's limit)
  - questions per message 2
  - banned phrases none
  - emoji "sparingly"
  - opening message none

  I did not add settings keys: the frozen `settings.test.ts` pins the shape, and no prompt text uses them yet. Recorded in DECISIONS.
- **Message count against the prompt.** The turn context says "one message, or a few separate messages", while the guard allows 2 by default, as the source does. A model that sends 3 is handed over with `too_many_messages`. TINB3S06 may pass `rules.maxMessages` or align the wording.
- **Channel hard limit.** Added: the channel's `maxTextLength` is checked again after the disclosure or opening message is added (`too_long`). The source measured against a style limit that excluded those passages; here the channel limit is a hard limit.
- **Amounts with a currency code.** Added: amounts written with an ISO 4217 code (checked by `isCurrency`) or a € or £ sign are read as money. The prompt states listed prices and playbook norms as "USD 1,500", and `moneyAmounts` reads only dollar forms, so "USD 15,000" would otherwise slip through.
- **Allowed figures.** Since there is no `pricing.disclosure` here, the allowed figures are:
  - the listed prices (`settings.prices`, in major units)
  - amounts in the business's own texts: description, extra rules, after-hours and handoff wording, price labels
  - amounts in earlier messages from the business's side (not the customer's)
  - the mandatory passages
  - the visible playbook norms
- **Phone numbers.** `private_data` reads a number without a country code as US. The context's `phoneCountry` changes it.
- **No stand-in reply.** `replaced_with_fallback` (nothing left after the repairs) fails instead of sending the source's stand-in reply.

## Reuse search (rules 14 and 15)

- Main already had the money, link, playbook, situation, text and key-normalizer helpers. All are reused, and nothing in main duplicates the guard.
- Generic parts:
  - Phone numbers in text: `findPhoneNumbersInText` from the installed `libphonenumber-js` (MIT). This was the first fit, so the search stopped there.
  - Emoji: the source's Unicode property regex. URLs: the source's regex.
  - Email addresses in text: a short pattern that is then checked by `normalizeEmailKey`. This is small glue, so I did not search.

## UI deferred

- None. The step has no screen.

## Skipped

- None. There is no live check.
