STATUS: DONE

# TINB4S06d: when the AI cannot answer, a fixed safety notice, and staff are told

Verify: exit 0 in 1801 s

## Done when

- **The behaviour before.** `cannot-answer.test.ts` with the product code of HEAD: 42 failed, 4 passed. The four that
  were green already: an earlier failed attempt says nothing; a tenant without a ready model; a conversation held or
  taken over by a member (both causes). Red were all 12 cases of cause, hours and mode, the hour, the parallel runs,
  the numbers, opt-out, withholding, draft, the later answer and the cut-off runs.
- **`cannot-answer.test.ts` now: 46 passed**, through `runReply` and, for the withholding, `runSend`:
  - both causes, office open and closed, each in `normal`, `auto_reply` and `silent`; the website chats' share;
  - a second and third message, one 59 minutes later and one after the hour; the hour runs from the sending;
  - two messages and two runs at once, and a run whose lease ran out while another wrote the notice: one notice to the
    writer, one to staff;
  - no entity, US entity that is not the default, default without country, DE, US, CA;
  - opted out before and during the run (staff only); held, or taken over during the run; answered, or the AI turned
    off, during the run; draft mode; a notice queued before a takeover or a stop word;
  - the next working run answers the same message, with the disclosure (limit, a member's release, after hours in both
    modes); a run cut off after step 1 and after step 2 of the queueing repeats nothing.
- **The plan's checks**, with all of `packages/server/test/inbox` and `isolation/inbox.test.ts`: 112 files, 2,061 tests
  passed. `pnpm check:no-crm-code` ok. The `generateText` grep prints nothing. `pnpm kpi:ai --gate`: KX1 20 of 20,
  KX2 19 of 19, KX7 12 of 12. `verify --only typecheck`, `lint`, `check`: ok.

## How it works

- `reply/cannot-answer.ts` (new) holds the text, the number and the hour. The turn row that carries a notice has the
  code `safety_notice` in `guard_codes`; the hour is read from those rows under the thread's lock.
- Staff get the new kind `inbox.unanswered`. Its text depends on the cause in the stored subject (`bodyKeyOf`).
- A tenant without a ready model is not this case: the job stops before it, and nothing changed there.

## Changed assertions of older tests

`emergency.test.ts`, "the model cannot be asked outside office hours":

| Case | Old | New |
| --- | --- | --- |
| limit, `auto_reply` | `handled: 1` | `handled: 0` (see Deviations) |
| limit, `silent` | `out: []` | the notice |
| last attempt failed, `silent` | `out: []` | the notice |
| last attempt failed, `auto_reply` | `handled: 1` | `handled: 0` (see Deviations) |
| silent turn, later run finds the emergency | only the AI's reply | the notice, then the AI's reply |
| silent turn, later run finds none | `out: []` | the notice |

`reply.test.ts`, "past the daily AI limit": nothing sent, now one message by the `system` with the safety sentence; title
adapted. `takeover.test.ts`, "the daily AI limit notifies once a UTC day": now once an hour per conversation, by
`inbox.unanswered`, and no `inbox.handoff`; title and body rewritten for it.

## Deviations

- **Two changed lines go beyond what "Owns" allows**: `handled: 1` to `handled: 0` for `auto_reply` with the closing
  message due. "Owns" allows only assertions on "nothing is sent" and "staff hear once a day". Outcome 3 says the message
  stays unanswered and a later run answers it, and both cannot hold. I followed outcome 3: with `handled: 1` an emergency
  the model never saw is not looked at again. If the closing message should count as the answer, `advance: false` in
  `decideTurn` (`unanswered`) is the place.
- **Opted-out writers:** staff are told of every message of such a writer that stands unanswered, once an hour, also when
  the AI works. The model is never asked for them, so the job cannot know whether it was reachable. This is a third
  cause, `opted_out`, with its own text. A second stop word also counts as a message.
- **A failed model call sends `inbox.unanswered` instead of `inbox.handoff`**; the handover itself is as before.
- **Outside "Owns":** `inbox/send/job.ts` (the notice is withheld at send after a takeover or a stop word),
  `notifications/render.ts` (the text per cause), and one correcting paragraph in `docs/RUNBOOK.md`, whose text on the
  limit was wrong now. `pnpm kpi:ai` added its rows to `docs/KPI_LOG.md`.

No search for existing code: this is glue on the platform's own parts. The notice's wording follows the source's default.

## Open

- **Language:** the notice is English only, as the whole inbox catalog is.
- A failure that is not the model's (the context cannot be read, a reply cannot be stored) is handed over as before,
  without a notice to the writer.
- After an office-hours failure the conversation is handed over, so later messages start no run and get no further
  notice until a member gives it back, as before.
- When the notice cannot be queued (the channel's daily limit), the writer hears nothing; the job retries, then hands
  over, and staff are told. The same when the process dies between the row and the record of a notice on the last
  attempt in office hours: staff are told, and the sweeper drops the notice.
- In draft mode, approving the notice marks the messages answered, as approving any draft does (`drafts.ts`, not
  changed): the AI then does not answer them later.

Skipped: none.

FINDINGS: F-TINB4-S06d-1: `packages/server/test/inbox/ai/cannot-answer.test.ts` took 17.6 s in the full verify, near the
gate's 20 s for the step's own file (13 to 19 s in runs of its own on this container). Nearly all of it is some 100 runs
of the reply job at about 0.12 s each.
