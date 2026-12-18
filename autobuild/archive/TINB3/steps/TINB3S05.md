# TINB3S05 · Guard (ported) and the KINB8 suite

## Outcome

A reply the model wrote is checked in code before anything is stored for sending (QINB.45; the
spec's *guard*: no price the business did not give, no promise, no link that is not the business's,
no private data of another customer). Ported from the source's `packages/ai/src/guard/guard.ts` and
`parse.ts` to `packages/server/src/inbox/ai/guard/guard.ts` and `parse.ts`, beside `money.ts`
(TINB3S03), on the prompt blocks of TINB3S04.

The source works in two passes because its own engine loop asks the model for one rewrite
(`reviewDraft`) and then repairs the rest (`finalizeDraft`). There is no such loop here (owner,
14 December 2026), so the port has one entry point, `guardReply(raw, context)` →
`{ ok: true, reply, codes } | { ok: false, codes }`:

- `parseReply` (`parse.ts`) reads the model's final text into the draft (messages, quick replies,
  subject) as the source does;
- every finding the source sends back for a rewrite (for example `prompt_leak`, `banned_phrase`,
  `price_not_allowed`, `too_long`, `too_many_messages`, `too_many_questions`,
  `replaced_with_fallback`) makes the reply fail: `ok: false` with its codes, and the reply job
  (TINB3S06) sends nothing and hands over with the codes in `inbox_ai_turns.guard_codes`;
- every repair the source makes in code (`link_removed`, `markup_removed`, `emoji_removed`,
  `disclosure_added`, `opening_added`, `quick_replies_trimmed`, `subject_removed`) is applied and
  the reply passes, with those codes;
- one rule the source does not have, for "no private data of another customer": an email address
  or phone number in the reply that is neither in the turn's context (the lead and its messages)
  nor in the business's settings fails with code `private_data`. Compare with
  `normalizeEmailKey` and `normalizePhoneKey` of `packages/server/src/inbox/leads-resolve.ts`
  (reuse; do not write a second normalizer).

Emergency and safety-instruction parts of the source are left out (out of scope), with their
codes. `codes` are only members of the exported `GUARD_CODES` (bare names such as
`price_not_allowed`): no address, number, price, link or reply text is ever part of a code; what
the guard found goes nowhere but the decision. Migration 3621 refuses anything else in
`inbox_ai_turns.guard_codes`, and the reply job inserts only members of `GUARD_CODES`.

## Read

- `autobuild/SPEC.md` QINB.45 and KPI KINB8
- `packages/server/src/inbox/ai/prompt/{business-block,playbook-block,build,situation,text}.ts`, `packages/server/src/inbox/ai/guard/money.ts`, `packages/server/src/inbox/ai/contract.ts` (TINB3S02 to TINB3S04)
- `packages/server/src/inbox/leads-resolve.ts` lines 60–112
- Source: `packages/ai/src/guard/{guard,parse}.ts`, `packages/ai/src/guard/guard.test.ts`, and the guard cases of `packages/ai/src/prompt/playbook-block.test.ts` (those calling `reviewDraft` or `allowedAmounts`; TINB3S04's report lists them)

## Owns

- `packages/server/src/inbox/ai/guard/guard.ts`, `packages/server/src/inbox/ai/guard/parse.ts` (new)
- `packages/server/test/inbox/ai/guard.test.ts` (new)
- `THIRD_PARTY.md` (rows)

## Do not change

- `packages/server/test/inbox/ai/prompt/**`, `hours.test.ts`, `model.test.ts`, `tools.test.ts`;
  every frozen file; `e2e/**`.

## Interfaces

- Consumes the prompt's block helpers (TINB3S04), the situation and money helpers (TINB3S03) and `InboxAiSettings`.
- Provides `guardReply` and the guard codes (a string union exported as `GUARD_CODES`) to TINB3S06.

## Reuse and port (builder rules 14 and 15)

- Reuse before port (rule 15, owner, 15 December 2026): use or extend what main has (named under
  Interfaces), never write a second copy; port from the owner's Customer-Support code only what main
  lacks. Source, read-only: `/tmp/claude-0/s/440333273814/scratchpad/cs/src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if that folder is gone, read a file with `gh api
  'repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1' --jq
  .content | base64 -d`. Each copied or adapted file gets a `THIRD_PARTY.md` row: file,
  `https://github.com/Abdes77/customer-support` branch `claude/autobuild` and the source path, that
  commit, licence "owner's own code", changes made. Rename the source's `contact` to `customer` or
  `identity` (`pnpm check:no-crm-code` also refuses `deal` and `company`).
- Existing code (rule 14): for a generic piece (URL or emoji detection), installed packages first,
  then the npm registry, then GitHub; MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL
  only; nothing from n8n or the projects of `docs/SPEC.md` section 4. Say in your report what you
  searched and used.
- The reviewer treats a duplicate of something main already has as a MUST fix.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/inbox/ai/guard.test.ts` passes: every case of the source's
  `guard.test.ts` that concerns a kept part, mapped to `guardReply` (a case the source expects to be
  sent back for a rewrite now expects `ok: false` with the same code); dropped cases named in your
  report with the left-out part they test; the guard cases of the source's
  `playbook-block.test.ts` are here too, mapped to `guardReply`; `parseReply`'s kinds `no_reply`
  and `after_hours_message` are tested as the source does
- the same file holds the KINB8 count: it runs every blocked case and every allowed case of the
  source's suite as two lists and asserts 100 % of the blocked ones fail and 0 of the allowed ones
  fail, printing `KINB8 blocked <n>/<n>, allowed blocked 0/<m>`
- cases for `private_data`: another address or number blocked; the customer's own and the
  business's allowed; every code returned in any case is a member of `GUARD_CODES` and matches
  `^[a-z][a-z_]{0,39}$`
- `pnpm check:no-crm-code` passes; the file runs in under 10 s

## Out of scope

- What happens after a failed guard (TINB3S06, TINB3S07); emergency handling; no screen and no
  browser test (rule 16).

## For the reviewer

Check, case by case against the source's `guard.test.ts` and the guard cases of its
`playbook-block.test.ts`: the blocked and allowed lists of the KINB8 count hold exactly the source's
cases of kept parts, each dropped case really tests a left-out part, and a rewrite finding of the
source never became a pass. Codes hold no value. Do not read `autobuild/reports/TINB3S05.md` before
you have formed your own findings.
