# TSCH2S05c review

Verify: exit 0 in 1512 s

1508 test files passed (28 skipped), 57771 tests passed (50 skipped), one full `pnpm verify` after the last code change with
nothing beside it. `--only typecheck`, `--only lint`, `--only check` and `pnpm check:no-crm-code` also passed on the same code.
The two test folders of "Done when" ran inside the full verify, not once more on their own.

## Found and fixed

1. **Serious: the model could not book a time picked in a later message, and nothing told it how.** A turn's history holds the
   words of earlier messages only, never an earlier turn's tool results, so in the usual conversation (offer, then "the second
   one, please") the model has no slot id. The part said only "book a time the customer picked"; a real model had to guess an id
   or run into the refusal first. The part now says to call `offer_times` again with the picked day and time as the preference
   ("March 4 from 10:30 AM", which `parsePreference` and `pickOffers` answer with that very slot while it is free) and to book the
   id of that same time, and what to do when it is gone. File: `packages/server/src/inbox/ai/tools/schedule.ts`.
2. **Serious (honest test): the reply-job case hid problem 1.** Its second turn booked with an id kept in a variable of the test,
   which no model could have seen. The scripted model now reads the time from the words in its own prompt, asks `offer_times`
   for it and books the id from that result; the case also asserts that the prompt holds the label and none of the ids. The rule
   test names the new sentences. File: `packages/server/test/schedule/ai-prompt.test.ts`.

One line in `docs/DECISIONS.md` (`TSCH2S05c (review)`). The version hash of the part moves with its text, as the rule wants.
No frozen contract file changed, by the step or by this review.

## Checked, no change needed

- Default prompt: without parts the system text is the same join as before and the version is `turnPromptVersion()`; TINB3's prompt
  tests are untouched and pass.
- Version rule: name order, malformed and repeated names throw, deterministic, 42 characters today (bound 64).
- The part is fixed text (nothing of a tenant or customer), asks for no written reasoning, and fits the tools' rules (a draft turn has
  `offer_times` only). Parts come only from providers that gave a tool.
- `runReply` runs as it is (claim, context, turn, commit); only the model, the usage write, the runtime row, the clock and the
  test transport are replaced. `reply/job.ts` and `reply/commit.ts` are unchanged.
- No second prompt builder or version scheme; no text ported, so no `THIRD_PARTY.md` row is due.

## For later steps (not changed)

- The guard's `prompt_leak` rule compares a reply with the lines of the core prompt and its marker only. A reply that quotes only the
  booking part passes it, as one that quotes only the playbook or business section does. TSCH2S07a may want a case.
- Whether a real model follows the new sentence is not proven here: the tests use scripted models.
- The full verify again took over 1,000 s (the builder's line TSCH2-05c-1 in `autobuild/FINDINGS.md` covers it).
