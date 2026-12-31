# TINB4S09: independent review, part C (what reviewer B left unread, and B's two repairs)

Two problems of medium severity found and repaired, each with a test that was red on the reviewed code, and two
attack cases that proved less than their titles, corrected. My findings were written down before any report was
opened.

## Found and repaired

1. **Medium, hidden field, F-TINB4-12** (`packages/server/src/inbox/leads.ts`, `unreadLeads`, `scanReturned`). The cursor of
   `inbox.leads.list` with `unreadOnly` held the time of the last message readable, also for a member from whom
   `last_message_at` is hidden, and a cursor with a time of their own choice found it out. Such a member's cursor
   names the lead alone; its time is read again, only for a lead they may read; a cursor that names a time is
   refused. Everybody else's cursor is unchanged. Test: `procedures/inbox-unread-cursor.test.ts`.
2. **Medium, lost work, F-TINB4-13** (`packages/server/src/inbox/ai/reply/job.ts`, `recordGivenUp` and the catch after
   the claim). The last attempt gave its lease back before it wrote its failure and told staff. When that write failed
   or the worker ended in between, nothing was left for `deadTurns` to find: no answer, no notice. The lease now goes
   back last, so the sweep tells staff. Test: `inbox/given-up.test.ts` (both places).
3. **Attack cases 7 and 8** (`isolation/inbox.test.ts`): tenant C had no assessment, no lead binding and no suggestion, so
   a job that followed an event into C found nothing to do there and the case stayed green for C. C can now do all that A
   does, both cases name a conversation or suggestion of C's own, and case 8 ends with C's own job merging that pair.
   Case 7 judges the leak before the outcome of the runs. Titles kept, nothing loosened.

## Attack cases, by mutation (each line restored)

| Case | Line changed | Result |
| --- | --- | --- |
| 7 | `leads/job.ts`, `assessAsked` takes its tenant from the payload | red: the model is asked with the words of B, and since the change of C |
| 7 | `leads/job.ts`, `leadAskedFor` believes the request without a row | green: `wordsThatCount` asks for the tenant again |
| 8 | `leads/jobs.ts`, `mergeSuggested` takes its tenant from the payload | red: suggestions, audit and outbox of B changed |
| 8 | the same, without the event that names B | red: the same of C |

The guard of both is that the job works on `ctx.db`, the runner's tenant, and never on a tenant the event names.

## B's repairs

- **`InboxRecords.keeping`: holds.** The wider schema adds one option to one field of one type, in the same tenant and
  under the same restriction to the bound types. `save` asks for it only when the status it sends is the one it read
  from the lead, so it lets through nothing but the lead's own value; a status changed since is a conflict. Its only
  caller is `leads/write.ts`; no procedure or event reaches it. The loop on refused values ends: each round adds a
  field to `refused`, and a status refused twice ends it.
- **The request that stays open: holds.** Nothing is queued by it. Only an event that exists already runs again, one run
  a minute at most, each behind the AI limit; a finished run closes the request, after which later events count as answered.

## Read without a defect

`claim.ts`, `meeting.ts`, `unsent.ts`, `commit.ts`, `job.ts` whole; of `handoff.ts` who is told, and once; the meeting part of
`sweep.ts`. Two runs: the claim and the commit both hold the thread's row lock, and the second commit for the same messages
writes nothing. A meeting notice is raised once per booking and state under the same lock.
`leads.ts` and `procedures/inbox.ts` whole: `assertMaySendAs`, `retryMessage` (read, update, create right, the day's limit, all
before a write), lists bounded, `NOT_FOUND` for what may not be read, no hidden value in an error.

## Open

F-TINB4-C-1 (AI replies, low), F-TINB4-C-2 (list of leads, low), F-TINB4-C-3 (AI replies, low).

## Checks

`pnpm typecheck`, `pnpm lint`, `pnpm check` and `findings.mjs --schema`, `--report`, `--closed TINB4S09` exit 0. Tests after the repairs:
`given-up`, `lost-turn`, `cannot-answer`, `emergency` (120); `stranger-in-thread`, `takeover`, `reply`, `unsent-meeting`, `notice-cap`,
`procedures/inbox*` of the leads and `inbox` (155); `isolation/inbox` whole with the new files, `stale-status`, `late-proof` and
`inbox-leads` (95). No full `pnpm verify`.

Not reviewed: `generate.ts`, the tools of a turn, `leads/merge.ts`, matching and identities. Of the earlier reports only
`TINB4S09.review-b.md` was read whole.

SHARED WITH TEVL2: none (`extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext` are unchanged).

FINDINGS: F-TINB4-12 (medium, closed), F-TINB4-13 (medium, closed)
