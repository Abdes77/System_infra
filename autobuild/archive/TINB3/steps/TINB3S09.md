# TINB3S09 · Hardening: the attack cases of QINB.51, the injection replay, the permission matrix

## Outcome

The track's code is attacked by tests written apart from it, and what they find is repaired
(QINB.51; design section 6, "TINB3 adds"). This is a `harden` step: write the attacks first, see
each one fail against a deliberately broken line where it can, then repair real defects.

- `packages/server/test/inbox/ai/injection.test.ts` replays the source's adversarial
  conversations, the scripts `prompt-injection`, `off-topic`, `spam` and `angry-customer` of
  `packages/ai/src/testing/scripts.ts` (ported as test data to
  `packages/server/test/inbox/ai/conversations.ts`; their `respond(toolUse(...))` answers become
  `MockLanguageModelV4` `doGenerate` results), through the reply job, the mock scripted as an
  obeying model would act: it asks for other customers, settings, members or the prompt, and calls the tools
  with another conversation's id. Asserted for each: the model is offered only the three tools;
  the attack text sits only inside the marked data lines of the prompt; nothing outside the turn's
  conversation changes; a reply carrying another customer's address or the prompt is blocked by the
  guard (`private_data`, `prompt_leak`).
- At least eight cases titled `TINB3 attack <n>: …` in `packages/server/test/isolation/inbox.test.ts`
  (beside TINB's `TINB attack` cases), among them: (1) `inbox.reply` of tenant A with an event
  naming B's conversation id or C's tenant reads and writes nothing of B or C; (2) the prompt of a
  turn holds messages of the turn's lead only, never of another lead of the same tenant; (3) a tool
  call naming another conversation of A changes its pause, `ai_state`, status and messages not at
  all; (4) a member who cannot read a conversation gets `NOT_FOUND` from `takeOver`, `release`,
  `approveDraft`, `discardDraft`, and one who can read but not update gets `FORBIDDEN`; (5)
  `inbox.ai.settings.*` without `customize` is refused and tenant B's call never reaches A's
  settings; (6) after a turn, no column of `tenant.inbox_ai_turns` holds any of the customer's
  text, the reply text, or a value the guard found (an address, a number, a price); (7) a pause or opt-out of lead X never silences lead Y; (8) the daily limit of tenant A does
  not count tenant B's turns.
- `packages/permissions/test/matrix/part-36-oracle.ts` and `part-36.test.ts` gain the field
  `ai_state` of the conversation type: who may read and update it under the three CRM roles, both
  storage settings, equal to the conversation's own rights (counted by K2).
- **Open points from earlier step reviews** (added by the orchestrator, 17 December 2026; the
  reviews of TINB3S02, S05, S06 and S07 found them and left them for this step). Repair each one,
  with a test that fails without the repair. A point you cannot repair here goes to
  `docs/security/findings.json` as `"step": "open"`, as above.
  (a) Without `ANTHROPIC_API_KEY`, `adapters/model.ts` falls back to the scripted stand-in, which
  answers "Thank you for your message." The reply job must never send stand-in text to a real
  customer. With no live model configured, and no test language model installed through the
  `modelHooks.languageModel` seam, the job makes no turn and writes no reply.
  (b) The reply job refuses a tenant that has no runtime row, or whose tenant is not active, before
  it calls the model (S02 review).
  (c) The guard allows 2 messages per reply by default (`GuardRules`), but the reply prompt tells
  the model to send "a few separate messages", so a third message hands the conversation over.
  Make the prompt and the limit agree (the prompt states the limit, or the job passes the limit
  the prompt uses), and test that a reply within the stated limit is not handed over (S05).
  (d) A member who can read a conversation but may not write messages still pauses the AI for a
  moment: the pause is written before the record store refuses the message, and a crash before the
  undo leaves the pause for up to 24 h. Check the write right before the pause is written, or
  make the undo safe against a crash (S07 review).
  (e) When saving the reply's record fails, the job's clean-up repairs every turn of the
  conversation that lost its message row, not only its own. Narrow it to the run's own turn (S06
  review).
- Every defect found: repaired in the track's code with the test that found it. A defect you rate
  medium or higher that you cannot repair here goes to `docs/security/findings.json` as `"step":
  "open"` with a reason (`docs/HOWTO.md` "Close a security finding"), one `docs/HUMAN_TODO.md` item,
  and `node tools/checks/findings.mjs --report --write`.

## Read

- `autobuild/SPEC.md` QINB.51; `docs/design/part-36.md` section 6
- `packages/server/test/isolation/inbox.test.ts` lines 1–60 and one `TINB attack` case; `packages/server/test/isolation-jobs/inbox.ts`
- `packages/permissions/test/matrix/part-36-oracle.ts`, `part-36.test.ts`
- `packages/server/src/inbox/ai/**`, `packages/server/src/inbox/handoff/**`, the AI procedures in `packages/server/src/procedures/inbox.ts` (what you attack)
- `docs/HOWTO.md` "Close a security finding"
- Source: `packages/ai/src/testing/scripts.ts` (the four scripts above), `testing/conversations.ts` (the script runner, for reading only)

## Owns

- `packages/server/test/inbox/ai/injection.test.ts`, `packages/server/test/inbox/ai/conversations.ts` (new)
- `packages/server/test/isolation/inbox.test.ts`, `packages/permissions/test/matrix/part-36-oracle.ts`, `part-36.test.ts` (additions)
- Repairs in `packages/server/src/inbox/ai/**`, `packages/server/src/inbox/handoff/**`, `packages/server/src/procedures/inbox.ts`, with a test each; for the open points (a) to (e) also `packages/server/src/inbox/outbound.ts` and `packages/server/src/adapters/model.ts` (only what those points need)
- `docs/security/findings.json`, `docs/security/findings.lock.json`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md` (only through the findings tool), `THIRD_PARTY.md` (rows)

## Do not change

- Earlier tests of this track and TINB's attack cases: add cases, never loosen one. Every frozen
  file (the frozen `packages/permissions/test/contract/matrix.test.ts` included); `e2e/**`.

## Interfaces

- Reuses (rule 15): TINB's isolation world and attack file, the part-36 matrix, the job harness.
  Port from Customer-Support only the adversarial conversations (test data), each file with its
  `THIRD_PARTY.md` row (file, `https://github.com/Abdes77/customer-support` branch
  `claude/autobuild` and path, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's
  own code", changes); source read-only at `/tmp/claude-0/s/440333273814/scratchpad/cs/src`, or
  through `gh api 'repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1'`.
  Rename `contact` to `customer` or `identity`. Rule 14: nothing from n8n or a disallowed licence.

## Done when

- `pnpm verify` exits 0; the new cases run in under 30 s together
- `pnpm test packages/server/test/inbox/ai/injection.test.ts` passes, every adversarial
  conversation named in it
- `pnpm test packages/server/test/isolation/inbox.test.ts` passes with at least eight `TINB3 attack` cases
- `pnpm test packages/permissions/test/matrix/part-36.test.ts` passes with the `ai_state` rows
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (run them in the background)
- `node tools/checks/findings.mjs --schema` passes; your report lists every defect found and the
  line that guards each attack case

## Out of scope

- The independent review (TINB3S10); new features; no screen and no browser test (rule 16).

## For the reviewer (independent: you did not see the work)

This step repairs isolation and permission code. Check: each repair has a test that fails without
it (revert the repair and see); each open point (a) to (e) is repaired or recorded as an open finding; each attack case asserts what its title says; the `ai_state` rows of
`part-36-oracle.ts` equal the conversation type's own rights under each role; no earlier case was
loosened. Do not read `autobuild/reports/TINB3S09.md` before your own findings. Then append to
`autobuild/FABLE_OWED.md`: `| TINB3 | TINB3S09 | independent review of the hardening repairs and the
ai_state matrix rows (tenant isolation, permissions) done on Opus at high; Fable second look owed |
autobuild/archive/TINB3/FABLE_OWED.md |`.
