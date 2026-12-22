STATUS: DONE

# TINB3S04 · The prompt: core, business and playbook blocks, turn context, build, fingerprint (ported)

## Done when

- **`pnpm verify` exits 0.** I ran it in full, in the background: `verify: pnpm typecheck ok in 26.6 s`, `verify: pnpm lint ok in 4.2 s`, `verify: pnpm check ok in 40.5 s`, `verify: pnpm test ok in 655.4 s`, `verify: ok in 655.5 s`, `EXIT 0`.
- **`pnpm test packages/server/test/inbox/ai/prompt` passes:** `Test Files 4 passed (4) · Tests 52 passed (52) · Duration 1.78s`. The four new files together run well under 20 s.
  - `render.test.ts`: 25 cases.
  - `playbook-block.test.ts`: 9 cases.
  - `prompt-versions.test.ts`: 3 cases.
  - `situation.test.ts` (frozen) still passes.
- **Cases added, all in `render.test.ts`:**
  - "changes the system text with a setting, but not the prompt version". It also holds for another tenant's business.
  - "changes the fingerprint with the core prompt or the rendering code". It covers the core text, one word of the business section and one word of the turn context; the same code gives the same fingerprint.
  - "lets customer text, names and history reach the model only inside data blocks". Marked texts never appear in `system`. Once the `<customer_message>`/`<team_member_message>` blocks and the `Customer: name "…"` data line are removed from the messages, no marked text is left.
  - "gives at most historyMessages history items, the latest, each with platform and time". It checks 30 by default and 10 when set, each tag with `platform="…" sent="…"`, from 40 messages on three platforms. The AI's own replies also count toward the limit.
  - "names the turn conversation and channel as the only place to answer".
- **`pnpm check:no-crm-code` passes:** `no-crm-code ok: 964 files`.

## Built

- `packages/server/src/inbox/ai/prompt/core/{index,reply-v1}.ts`
- `packages/server/src/inbox/ai/prompt/{business-block,playbook-block,placeholder-playbooks,turn-context,build,fingerprint,sample}.ts`
- `buildTurnPrompt(input: TurnInput, options?)` returns `{ system, messages, promptVersion }`:
  - `system` is a string for `inboxModelTurn`; `messages` are AI SDK `ModelMessage`s.
  - Options: `situation`, `core`, `playbook`.
- Also exported:
  - `renderTurnPrompt` and `buildSystemBlocks`.
  - `PROMPT_VERSION` (`reply-v1.r1`) and `turnPromptVersion()`.
  - `renderFingerprint(render)` and `corePromptHash`.
  - For the guard of TINB3S05: `allowedLinkDomains`, `linkAllowed`, `playbookPriceAmounts`, `visiblePriceNorms`, `effectivePlaybook` and `playbookPricesAllowed`.
- `settings.ts` gains one optional section, `playbook: { trade: '', usePriceNorms: false }`.
- `fixtures.ts`: `TEST_BUSINESS` is now `SAMPLE_BUSINESS` of `sample.ts`, with the same value, and `sampleTurnInput` is re-exported.
- 12 `THIRD_PARTY.md` rows and 4 `docs/DECISIONS.md` lines.

## Dropped source cases and where they went

- **Move to TINB3S05's `guard.test.ts`** (they call the guard's `allowedAmounts` or `reviewDraft`), all from `playbook-block.test.ts`:
  - "lets a reply quote a playbook range only when the settings allow it" (`reviewDraft`), the whole case.
  - "gives the guard exactly the figures the model was shown": its `allowedAmounts` half. The block-rendering half is kept.
  - "are not shown when %s": its `allowedAmounts(...).has(22_000)` assertion. The rendering assertions are kept.
- **Dropped from `playbook-block.test.ts`:** "pinned facts: are in the business section whatever their category". Knowledge facts are left out.
- **Dropped from `prompt-versions.test.ts`:** "keeps the text of the photo prompt". Photo analysis is left out.
- **Dropped from `render.test.ts`:**
  - "sends the tools sorted by name, strict, with closed schemas": the source's 11 strict tools. The three kept AI SDK tools are covered by `tools.test.ts`.
  - "gives the system blocks the one-hour lifetime…": there is no `model.cache_ttl` setting, and `system` is a string.
  - The three `withOperatorNote` cases: the engine loop is not ported, and the last-step note is the adapter's (TINB3S02).
  - "shows a photo as what an earlier analysis recorded about it" and "keeps text read off a photo inside its attachment": attachments and photos are left out.
  - "neutralizes tags in imported facts…": knowledge is left out. It is replaced by the same check on the texts the business typed (description, price labels, extra rules, holiday names).
  - "shows only the facts of the categories kept in every reply": knowledge.
  - "states how meetings are confirmed, moved and cancelled, and allows Calendly links": scheduling. A configured-domain link case replaces it.
  - "lists the emergency classes…": emergency settings.
- **Adapted rather than dropped:**
  - Four cache breakpoints became one: the end of the history.
  - System channel vs inline became always last in the user turn.
  - Segment presets became varied settings.
  - Voice/persona became persona only.
  - The photos/routing parts of "covers photos, handoff, routing and after-hours rules" are dropped; its handoff and after-hours parts are kept.
  - The lead-field part of "labels and shortens what a customer controls" is dropped (lead fields come in TINB4); its name part is kept.

## Reuse and search (rules 14 and 15)

- **Reused from main, not ported:**
  - From TINB3S03: `prompt/{text,conversation,situation}.ts`, `hours.ts` and `guard/money.ts`.
  - `TURN_TOOLS` of TINB3S02, with zod v4's `z.toJSONSchema` for the fingerprint.
  - From `@erp/money`: `amountText`, `currencyDigits` and `isCurrency`.
  - `inboxText` channel names.
  - `Intl.DisplayNames` for language names.
- **Searched:** nothing generic qualified. This is the owner's own prompt code, ported per rule 15.
- **Ported:** from the source at commit 5e75fe36, the files listed in `THIRD_PARTY.md`.

## Deviations

- **The core prompt text "reply-v1" is adapted, so its hash differs from the source's:**
  - Left out: the lead record, `update_lead_fields`, routing, booking, photo and `escalate_emergency` parts.
  - Emergencies get safety first plus `handoff_to_human` at urgency "high", the only escalation the kept tools have.
  - Replies are in the customer's language when the business works in it, instead of "You always write in English".
  - The prompt says the reply goes to one conversation and channel (QINB.53).
- **Settings key added:** the playbook needs a trade, and the price norms need the source's `pricing.use_playbook_ranges`. I added an optional top-level `playbook` section. It is not in `business`, because the frozen `settings.test.ts` pins `business` exactly.
- **Price norms are in minor units with a currency** and are stated as "USD 1,500". `playbookPriceAmounts` returns major-unit figures from the numbers and the notes. The test reads both "$350" and "USD 1,500" figures out of the block.
- **`promptVersion`** is `reply-v1.r1.<first 12 hex of the fingerprint>`, e.g. `reply-v1.r1.059091294767`. It fits migration 3621's 64-character check.
- **Message layout:**
  - The turn context is the last text block of the final user message, never a system message: the AI SDK's Anthropic provider refuses system messages mid-conversation.
  - `system` has no cache breakpoints, because `inboxModelTurn` takes a string. The history keeps its breakpoint.
- **Left out with their settings:** the voice, follow-up, qualification, photo, emergency and routing sections of the business block. Links are the configured domains only.
- **Sample location:** the source's fixture sample moved to `src/inbox/ai/prompt/sample.ts`, as the brief says.

## UI deferred (for `autobuild/UI_DEFERRED.md`)

- TINB3, TINB3S04: the inbox AI settings screen also edits `playbook.trade` (a trade name: roofing, hvac, plumbing, electrical, remodeling or other) and `playbook.usePriceNorms` ("let the AI quote the trade's typical price ranges"). It reads and writes `tenant.inbox_settings.ai` through the inbox AI settings procedures, once they exist.

## Skipped

- None. No live check applies to this step: no model is called.
