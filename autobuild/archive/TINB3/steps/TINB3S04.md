# TINB3S04 · The prompt: core, business and playbook blocks, turn context, build, fingerprint (ported)

## Outcome

The reply turn has its prompt: the system text built from the tenant's AI settings, and the
conversation given to the model as data, never as instructions (QINB.43, QINB.53). Ported from the
source's `packages/ai/src/prompt/` onto TINB3S03's foundations, into
`packages/server/src/inbox/ai/prompt/` (same names):
`core/{index,reply-v1}.ts`, `business-block.ts`, `playbook-block.ts`, `placeholder-playbooks.ts`,
`turn-context.ts`, `build.ts`, `fingerprint.ts`.

Adapted: settings from `InboxAiSettings` (TINB3S01); `fillTemplate` from `prompt/text.ts`
(TINB3S03); prices the business gave are `settings.prices` (minor units and a code) beside the
playbook's; the knowledge, booking, scheduling, photo, emergency, follow-up and integration parts
are left out with the code that reads them; the tool list is `turnTools` of TINB3S02 (three tools).

- The entry point is `buildTurnPrompt(input)` (the turn types of `inbox/ai/contract.ts`) →
  `{ system, messages, promptVersion }`, `messages` in the AI SDK's form for `inboxModelTurn`.
  Customer text, names and lead fields reach the model only inside `dataLine`/`dataText` data lines.
  The context is the lead (name, channels used) and its last `historyMessages` (at most 30)
  messages across all its conversations, each marked with its platform and time, then the
  unanswered messages of the turn's conversation; the prompt says the answer goes to that
  conversation and channel only (QINB.53).
- `promptVersion` is code-level, the same for every tenant: the core prompt's version and the
  fingerprint of `fingerprint.ts`, which renders one fixed sample request. That sample lives in
  `packages/server/src/inbox/ai/prompt/sample.ts` (source code cannot import test fixtures), and the
  test fixtures reuse it. TINB3S06 writes it to `inbox_ai_turns.prompt_version`. The prompt is
  English instructions, not catalog text (part 13's rule); replies are in the customer's language.

## Read

- `autobuild/SPEC.md` QINB.43, QINB.53; `docs/design/part-36.md` 13 L6
- `packages/server/src/inbox/ai/{contract,settings}.ts`, `ai/tools/definitions.ts`, `ai/prompt/{text,conversation,situation,hints}.ts`, `ai/hours.ts`, `ai/guard/money.ts`; `packages/server/test/inbox/ai/fixtures.ts`
- Source: the files listed above; `packages/ai/src/prompt/{render,playbook-block,prompt-versions}.test.ts`

## Owns

- `packages/server/src/inbox/ai/prompt/{core/index,core/reply-v1,business-block,playbook-block,placeholder-playbooks,turn-context,build,fingerprint,sample}.ts` (new)
- `packages/server/src/inbox/ai/settings.ts` (optional keys added only if a kept part needs one)
- `packages/server/test/inbox/ai/prompt/{render,playbook-block,prompt-versions}.test.ts` (new); `packages/server/test/inbox/ai/fixtures.ts` (additions); `THIRD_PARTY.md` (rows)

## Do not change

- `packages/server/test/inbox/ai/{settings,model,tools,hours}.test.ts`, `prompt/situation.test.ts`;
  every frozen file; `e2e/**`.

## Interfaces

- Consumes TINB3S01 to TINB3S03. Provides `buildTurnPrompt`, `PROMPT_VERSION`, the fingerprint,
  and the block helpers the guard of TINB3S05 imports (`allowedLinkDomains`, `linkAllowed`,
  `playbookPriceAmounts`, `visiblePriceNorms`, `effectivePlaybook`), under the
  source's names.
- Reuses (rule 15): TINB3S03's foundations; nothing of this exists on main.

## Reuse and port (builder rules 14 and 15)

- Reuse before port (rule 15, owner, 15 December 2026): use or extend what main has, never a second
  copy; port from Customer-Support only what main lacks. Source, read-only:
  `/tmp/claude-0/s/440333273814/scratchpad/cs/src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if gone, `gh api
  'repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1' --jq
  .content | base64 -d`. Each copied or adapted file gets a `THIRD_PARTY.md` row (file,
  `https://github.com/Abdes77/customer-support` branch `claude/autobuild` and path, that commit,
  licence "owner's own code", changes). Rename `contact` to `customer` or `identity`
  (`pnpm check:no-crm-code` also refuses `deal` and `company`, in strings too). Rule 14: allowed
  licences only, nothing from n8n or `docs/SPEC.md` section 4.
- The reviewer treats a duplicate of something main already has as a MUST fix.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/inbox/ai/prompt` passes: the ported `render.test.ts`, the
  block-rendering cases of `playbook-block.test.ts` (its cases that call the guard's
  `reviewDraft` or `allowedAmounts` belong to TINB3S05's `guard.test.ts`; list them in your report by name) and
  `prompt-versions.test.ts` (photo prompt cases dropped); every other dropped case named in your
  report with the left-out part it tests
- cases added: a change of a setting changes `system` but not `promptVersion`; a change of the core
  prompt or of the rendering code changes the fingerprint; customer text appears only inside data
  lines, never in `system`; at most `historyMessages` history items, each with platform and time;
  the prompt names the turn's conversation and channel as the only place to answer
- `pnpm check:no-crm-code` passes; the new tests run in under 20 s together

## Out of scope

- The guard (TINB3S05); reading the lead's timeline (TINB3S06); knowledge and booking blocks; no
  screen and no browser test (rule 16).
