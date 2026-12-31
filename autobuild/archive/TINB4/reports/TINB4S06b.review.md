# Review of TINB4S06b

Four problems found and fixed, each with a case in `emergency.test.ts` that was red on the reviewed code. My findings were written down before I opened the builder's report.

1. **Medium: a silent turn that never reached the model counted as "asked".** After hours, a turn that stayed silent for the daily limit or a failed last attempt was recorded `silent`, and `stayedSilent` then kept every later run for the same messages from asking. Two messages in quick succession give two events for the same `seq`, so an emergency could end in silence although the second event's run could have reached the model. Now only a silent turn whose row names a model counts (`reply/commit.ts`, `reply/job.ts`). The first run whose model answers is recorded beside the earlier row; after that the model is not asked again. Lines added to `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`.
2. **Low: an emergency named only in a second handover call was lost when the model call then broke off.** The tool refuses the second call, so it was not in `actions`; on the last attempt the turn ended in the closing message or silence. `decideTurn` (`reply/generate.ts`) now sees every handover call.
3. **Low: the disclosure stayed in front of a short safety sentence that begins like a greeting** ("<disclosure> Hey get out of the house now!"). It is moved behind it now (`guard/guard.ts`).
4. **Low: moving a disclosure whose wording has no closing mark left loose punctuation** at the start of the reply (". Leave the house now."). It goes with the disclosure now (`guard/guard.ts`).

## Can a real emergency still end in silence or only the closing notice?

Yes, in these cases, which the brief sets or leaves out of scope:

- The daily limit is used up, or the model is unreachable to the last attempt (`F-TINB4-S06b-1`). With `auto_reply` the closing message then answers the messages, so no later run asks.
- The model does not call the handover with urgency `high`.
- No model is ready, or a member holds the conversation.
- In draft mode a refused or empty emergency reply sends the customer nothing; the member is told.

Without an emergency, a business that chose silence sends no message: nothing the model wrote or called gets out, no typing is shown, and the read receipt is as before.

## Known limit, not changed

- A model that introduces itself in its own words first ("I'm Maya, an AI assistant. Leave the house now.") keeps that sentence in front, with the disclosure behind it. The guard only recognises the business's wording; the brief defines the place as "after the first sentence the model wrote".

## Checked, no change needed

- `reply.test.ts`: only the call counts and title words of the two named cases changed; every other assertion is kept.
- The source's `engine.ts` and `guard.ts` at 5e75fe36; the examples of TEVL2's `emergency_safety_first` test, read and not run here.
- Lease, lost race, draft mode, second message in the closed period, `maxBotReplies`, the model's refusal.
- No duplicate of code on main, no new feature key, table, setting or screen. No frozen contract file changed. The two `THIRD_PARTY.md` rows match the code.

## Commands

- `emergency.test.ts` with the reviewed source: 4 failed, 36 passed. With the fixes: `emergency`, `reply` and `guard` tests, 154 passed.
- `pnpm check:no-crm-code`: ok. The `generateText` grep prints nothing. `pnpm kpi:ai --gate`: KX1 20 of 20, KX2 19 of 19, KX7 12 of 12 (three more rows in `docs/KPI_LOG.md`).
- Full `pnpm verify` on the final code, with typecheck, lint and check in it: one run, green. The plan's existing test files ran in it, not separately.

Verify: exit 0 in 1683 s
