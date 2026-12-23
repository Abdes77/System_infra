# TEVL2S02: review

## Problems found

1. **SHOULD, fixed: a turn left behind by the run wrote its usage to the tenant.** The driver
   (`runConversation`, and `runSuite` at a conversation's ceiling) gives a conversation up as soon as
   its signal aborts and does not wait for the bot. `withInboxEval` then put `writeUsage` back while
   that turn was still ending, so `inboxModelTurn` wrote its `ai_requests` through the writer of
   before, against the brief's "writes nothing: an evaluation is no tenant's usage".
   Shown by a new case before the fix (the earlier writer was called once with `ai_requests`).
   - `packages/server/test/inbox-eval/bot.ts`: the running model turns are kept in a set, and
     `withInboxEval` waits for them before it puts the seams back. Each turn has the signal of the
     run and the budget of the reply job, so the wait ends when the model call honours its signal; a
     model that ignores it would hold the end of the run.
   - `packages/server/test/inbox-eval/bot.test.ts`: "waits for a reply the run left behind, so its
     usage is not written either".

No other problem found that needed a change.

## Checked

- The input of the turn against `readContext` and `runReply`: authors, `firstReply` from the uncut
  history, the history cut, the lead, the budget signal, the route.
- The opt-out walk against the ingest and `applyOptOutWord`: a repeated STOP, START while opted in,
  STOP and START in one customer turn, START with a question after it.
- The actions against every outcome of `decideTurn`; the category of `mark_not_a_fit` is that of the
  first valid call, as `turnTools` records it.
- Nothing of the inbox is rebuilt; nothing under `packages/*/src`, `test/inbox` or `e2e/` changed.
- No copied file, so no `THIRD_PARTY.md` row. No frozen contract file changed.
- The recorded deviations (one text for START and a question; the step listener ends as none; an
  after-hours silent message is history on the next turn) are acceptable and named in the code or in
  `docs/DECISIONS.md`.

## Commands

- `pnpm test packages/server/test/inbox-eval/bot.test.ts`: 26 passed, 7.93 s.
- `biome check` of the folder: clean. A one-off `tsc` over the folder: no error in it (the two in
  `test/inbox/support.ts` are not of this step). The four non-test files load under `tsx`.
- Full `pnpm verify`, detached, log `.tmp/tevl2-verify-TEVL2S02.log`. For its first seconds the `tsx`
  load check above ran beside it.

Verify: exit 0 in 1368 s
