# TSCH2S05c · Booking part of the prompt, the prompt-version rule, the reply-job run of the tools

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

When the booking tools of TSCH2S05b are in a turn, the system prompt tells the model how to use them, each turn records
which prompt it ran on, and one scripted conversation proves the whole path through the reply job (`autobuild/SPEC.md`
Q37.53). Without the tools the prompt and its version are exactly TINB3's.

**Reuse first** (builder rule 15): `buildTurnPrompt` and `turnPromptVersion` (`packages/server/src/inbox/ai/prompt/build.ts`,
`PROMPT_VERSION` of `prompt/core/index.ts`, `renderFingerprint` of `prompt/fingerprint.ts`); the provider list of TSCH2S05b
(`packages/server/src/inbox/ai/tools/providers.ts`); `runReply` (`inbox/ai/reply/job.ts`) and the test support of
`packages/server/test/inbox/ai/reply.test.ts`. Port the booking guidance of the source's core prompt only where it still
applies (https://github.com/Abdes77/customer-support, branch `claude/autobuild`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`, `packages/ai/src/prompt/`; clone at `/tmp/claude-0/s/951955551850/scratchpad/cs/src`
or `git clone --depth 1 --branch claude/autobuild https://github.com/Abdes77/customer-support <your scratch dir>/cs`); header
and `THIRD_PARTY.md` row if you port text.

1. **Optional prompt parts.** A provider of TSCH2S05b may name a prompt part (`promptPart: { name, text }`, `name` matching
   `^[a-z][a-z0-9]{0,15}$`). `buildTurnPrompt` appends the parts of the providers that gave tools, in name order, after the
   core text and before the data blocks; customer text stays data. The `schedule` part, a few sentences: offer only times
   `offer_times` returned, as written; book only a time the customer picked; confirm a meeting only after `status:
   applied`; one meeting per customer (cancel first to change it); never promise a time in a draft (in draft mode only
   `offer_times` exists).
2. **The prompt-version rule.** A turn's `promptVersion` is the base version (`turnPromptVersion()`, unchanged) followed,
   per part present in name order, by `:` + the part's name + `.` + the first 8 hex of `renderFingerprint` of its text,
   e.g. `<base>:schedule.1a2b3c4d`; at most 64 characters (`PROMPT_VERSION_ID` of `reply/generate.ts`; fail loudly in a test
   if a part would exceed it). A changed part text changes the version; no part keeps the base.
3. **Byte-identical default.** With no provider giving tools, `buildTurnPrompt` returns exactly what it returns today:
   `packages/server/test/inbox/ai/prompt/prompt-versions.test.ts` and `render.test.ts` pass unchanged (they assert the
   default prompt names no `offer_times` or `book_meeting`).
4. **The reply-job case.** One scripted conversation through `runReply` (the claim, `readContext`, `decideTurn`, the
   commit): a tenant with `schedule.core` and `inbox.ai.reply` on, the schedule bound, a channel in `auto` mode; the
   customer asks for a time, the model calls `offer_times` and writes the times; the next message picks one, the model
   calls `book_meeting`; `tenant.schedule_offers` holds the offer under the conversation, the booking exists with source `ai`
   and the lead as its hold's caller, both turn rows carry the `:schedule.` version, and a turn of a tenant without `schedule.core` carries the base version.

Tests `packages/server/test/schedule/ai-prompt.test.ts`: the part present only with the tools; its position after the core
text; the version rule (present, absent, changed text, the 64-character bound); the reply-job case. Scripted models, one
tenant pair per file.

No screen, no browser test. Flakes and timings near a limit: a line in `autobuild/FINDINGS.md` (id `TSCH2-05c-<n>`) and your report.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `packages/server/src/inbox/ai/prompt/build.ts`, `prompt/core/index.ts`, `prompt/fingerprint.ts` lines 1–40
- `packages/server/src/inbox/ai/tools/providers.ts`, `tools/schedule.ts` (TSCH2S05b); `inbox/ai/reply/generate.ts` lines 225–333; `reply/job.ts` lines 96–200
- `packages/server/test/inbox/ai/prompt/prompt-versions.test.ts` lines 40–90; `packages/server/test/inbox/ai/reply.test.ts` lines 1–80; `packages/server/test/schedule/ai-tools.test.ts` lines 1–80

## Owns

- `packages/server/src/inbox/ai/prompt/build.ts`, `inbox/ai/tools/providers.ts`, `tools/schedule.ts` (the part), `inbox/ai/reply/generate.ts` (the version)
- `packages/server/test/schedule/ai-prompt.test.ts` (new); `THIRD_PARTY.md` (a row if text is ported)

## Do not change

- Every frozen file; TINB3's tests (`packages/server/test/inbox/**`, the prompt tests included); `ai-tools.test.ts` and the other tests of TSCH2S01–S05b; TSCH's tests; `packages/server/test/procedures/schedule.test.ts`, `isolation/{jobs,procedures}.test.ts`, `billing-stage/{read-only-display,unclassified}.test.ts`; migrations; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/schedule packages/server/test/inbox/ai` passes, `ai-prompt.test.ts` and TINB3's unchanged prompt tests among them
- `pnpm check:no-crm-code` passes
- your report has `New test time: <n> s` (vitest JSON reporter, files you added; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- The tools themselves (TSCH2S05b); procedures (TSCH2S06).

## For the reviewer (independent: you did not see the work)

The part shapes what the AI says about meetings. Check that the default prompt is byte-identical; that the part never asks
the model to write out its reasoning, keeps customer text as data, and matches the tools' rules (auto mode only for booking
and cancelling); that the version rule is deterministic and bounded; that the reply-job case runs the real job. A duplicate
of existing code (a second prompt builder or version scheme beside TINB3's) is a MUST finding: replace it with the existing
code. Do not read `autobuild/reports/TSCH2S05c.md` before you have formed your own findings. Write only your review report.

## Out of scope, added after the review of TSCH2S05b

- What a handover says about a live booking (TSCH2S06b). Do not change `reply/job.ts` or `reply/commit.ts`.
