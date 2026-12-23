# TINB4S06b · Emergencies in the inbox's AI replies: after hours, and safety before the disclosure

**If you review this step: do not open `autobuild/reports/TINB4S06b.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

Read `autobuild/steps/TINB4-common.md` first.

## Outcome

Two defects of the merged reply engine (TINB3), found by TEVL2 and given to this track by chain
session A on 23 December 2026. Someone who writes about an emergency is never left with only a
closing-time notice, and reads what to do before anything else.

1. **An emergency outside office hours is answered.** Today `decideTurn`
   (`packages/server/src/inbox/ai/reply/generate.ts`) returns before any model call when
   `situation.afterHours` is `send_message` or `stay_silent`, although the prompt itself says
   "Emergencies are handled at any hour, whatever the rule above says" (`prompt/business-block.ts`)
   and "unless the newest messages describe an emergency" (`prompt/turn-context.ts`). The source calls
   the model first and falls back to the fixed result only without an emergency
   (`packages/ai/src/engine/engine.ts`, `afterHoursResult`, "unless it is an emergency"). The TINB3
   line in `docs/DECISIONS.md` ("both without a model call") dropped that exception. Restore it:
   - After hours the turn makes its one model call as in office hours (same prompt, tools, guard,
     daily limit, tenant's route).
   - **Emergency** means the model called `handoff_to_human` with urgency `high` in this turn (what
     the prompt asks for in an emergency). Then the reply goes out and the conversation is handed over
     with its notice to staff, in both modes, exactly as such a turn does in office hours.
   - An emergency whose reply the guard refuses, or that has no text, is handed over as in office
     hours; it never becomes only the after-hours message or silence.
   - **No emergency:** the result is what the business set, to the letter, whatever the model wrote or
     called: `auto_reply` sends the after-hours message as written, once per closed period; `silent`
     sends nothing and leaves the messages unanswered. No other action of the model is carried out.
   - **The model cannot be asked** (daily limit used up, or the call still fails on the job's last
     attempt): the same fixed result as today, never an error the customer notices and never less than
     today. Without a ready model (`stepsModelReady()`) nothing changes.
   - The same unanswered messages are asked about once: a later run for the same `seq` makes no
     second call.
2. **In an emergency the safety sentence comes first, the AI disclosure directly after it.** Today
   `guard/guard.ts` ("Mandatory texts") puts a missing disclosure at the very front, so the reply
   starts with "I'm Maya, the virtual assistant…". In an emergency turn the guard puts it directly
   after the first sentence the model wrote, in the same message, and leaves a missing opening message
   out (the source: "pleasantries such as the opening message are left out of it"). A disclosure the
   model wrote before the safety sentence is moved behind it. The disclosure is never dropped. When
   the first sentence cannot be told apart safely, it goes after the first paragraph. Outside an
   emergency the order is unchanged.

## Read

- `packages/server/src/inbox/ai/reply/{generate,job,commit}.ts`, `ai/guard/guard.ts`,
  `ai/prompt/{situation,turn-context,business-block}.ts`, `ai/tools/definitions.ts`, `ai/contract.ts` (how `handoff_to_human` carries urgency)
- `packages/server/test/inbox/ai/{reply,guard,takeover,hours}*.test.ts`, `ai/prompt/situation.test.ts`
- The source at 5e75fe36 (`TINB4-common.md` says where): `packages/ai/src/engine/engine.ts` lines
  270 to 430, `packages/ai/src/guard/guard.ts` lines 455 to 505
- `git fetch origin claude/final-build-tevl2`, then
  `git show origin/claude/final-build-tevl2:autobuild/reports/TEVL2S03b.review.md`, "Emergencies" and
  "After hours". What its `emergency_safety_first` check accepts must fit your order. Copy nothing.

## Owns

- `packages/server/src/inbox/ai/reply/generate.ts`, `job.ts` and `commit.ts` only as far as 1 needs;
  `ai/guard/guard.ts`; the comments in `ai/prompt/situation.ts` that say no model is asked
- `packages/server/test/inbox/ai/emergency.test.ts` (new); in `reply.test.ts` only the two cases named
  below; `docs/DECISIONS.md` (one line per part, naming the TINB3 line it corrects)

## Do not change

- Every other test of `packages/server/test/inbox/ai/**` and `packages/server/test/ai/**`; every frozen
  file; settings, prompt texts and catalog texts; the number of model calls in office hours; no new
  feature key, table, setting, screen or browser test.
- `reply.test.ts`: "after hours, silent: …" and "after hours, auto reply: …" assert `no model call`.
  That count is the defect. Change only the call counts and the word in the title; every other
  assertion in them (what is sent, the outcomes, `handled`, the leases, once per closed period) stays
  and must pass. The scripted reply in them is an ordinary one, so they then prove that it is not sent.

## Done when

- First show the defect: a case in `emergency.test.ts` that is red on the code before your change
  (say so in the report with its output).
- `emergency.test.ts` passes, through the real reply job with the scripted model: both modes with an
  emergency (reply sent, handover, staff notice); both modes without one (nothing the model wrote or
  called gets out, also with a handover of normal urgency); a second message in the same closed period
  that is an emergency is answered; the guard refuses the emergency reply; limit used up; the call
  failing on the last attempt; a second run for the same `seq`; draft mode; a conversation held by a
  member stays silent.
- Guard cases in the same file: disclosure missing, already behind, and written in front; one sentence
  only; with an opening message set; not an emergency (order as before); the limit of the channel's
  length still holds.
- The checks of `autobuild/plan.json` for this step pass, and the full verify of `TINB4-common.md`.

## Out of scope

- Safety instructions per emergency class, `escalate_emergency`, on-call contacts, and the follow-up
  when the office opens (the source has them; this inbox does not). Name them in the report as open.
- `inbox.leads` assessments: TINB4S07b.

## For the reviewer (independent: you did not see the work)

Read the diff before the report. Can a real emergency still end in silence or only the closing notice,
by any path (limit, failure, guard, lease, draft, second message)? Can a business that chose silence
send anything without one? Is every kept assertion of `reply.test.ts` really kept? A duplicate of
code main has is a MUST.

## For the orchestrator

After this review: tell chain session A the result (it reported both defects); no FABLE_OWED row
(no isolation, sign-in or permission change).
