# TINB4S09: independent review, part E (commit 263047c811, F-TINB4-C-1, the join 0213d39ea7)

Verdict: PASS. No defect of medium or higher. One low finding repaired, one low finding open.

## 1. Commit 263047c811

- **Cursor of the unread leads (F-TINB4-12): the repair holds.** No cursor of such a member names a time, and one that names a
  time is refused. A lead they may not read and one that does not exist are refused alike. Between two pages: a lead
  whose record or state is gone ends the paging with `invalid_cursor` (422) and the list has to be opened anew; one with a
  new message makes some leads appear twice, and the paging still ends; one that was read or merged goes on as before.
  F-TINB4-E-1 (list of leads, low) is open; it may be the same as F-TINB4-C-2.
- **The lease given back last (F-TINB4-13): holds.** `recordFailure` clears the lease in the change that tells staff, so
  being told and giving it back cannot come apart. When that change fails, the next message of the customer waits for
  what is left of the 60 seconds and is then answered. No attempt meets its own lease: every attempt but the last gives
  it back first, and after the last none comes. Nobody is told twice: `deadTurns` asks for a lease that is ten minutes over, no hold
  and something unanswered, and a notice of the same cause or of an emergency within the hour stands for the sweep's.

## 2. F-TINB4-C-1, low: closed

`leftUnanswered` (`packages/server/src/inbox/ai/reply/job.ts`) asks the gate again once it holds the lease, and gives the lease back
without a notice when nothing waits any more. The first question stays: without it a conversation that is held elsewhere
would lose the lease by which a later sweep finds it. Test, without a sleep: `packages/server/test/inbox/given-up.test.ts`, "nobody
is told of a message that a run answers while the sweep turns to it", red without the line, green with it.

## 3. The join 0213d39ea7

Every added and removed line of both parents under `packages` and `docs` is there; the count of findings in
`docs/BUILD_REPORT.md` alone differs, as it must (125, 115 closed). No file under `packages` was changed by both sides. Together: a
merge that waits for a lead write (`waitsForWriteSql`) goes on after a write that ends as `refused` too, because that also clears
`writing_seq`; the merged lead keeps its time of the last message, so a cursor that names it still works.

## Checks

21 test files, 341 tests, green: `isolation/inbox`, `inbox/{sweep,dead-run,given-up,leads-merge-shut,leads-merge-refused,unsent-meeting}`,
all of `procedures/inbox-*`, `inbox/leads/{late-proof,stale-status}`, `inbox/ai/lost-turn`, `inbox-tables` of `@erp/db`. `pnpm typecheck`,
`pnpm lint` and `pnpm check` exit 0. No full `pnpm verify`.

SHARED WITH TEVL2: none (`extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext` are unchanged).

FINDINGS: F-TINB4-C-1 (low, closed), F-TINB4-E-1 (low, open)
