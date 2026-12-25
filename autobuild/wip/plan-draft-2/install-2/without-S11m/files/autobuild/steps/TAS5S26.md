# TAS5S26 · A mail nobody answered for is never called "not sent"

## Outcome

When a call to the provider timed out, was cut off or got a 5xx, the mail may be out. Whatever a later attempt is told (429, a refusal, a pause of the workspace), that address then ends as `sent` or `unconfirmed`
("we do not know"), never as "not sent". Before this step the address said "not sent", the sender shared again, and the person got the mail twice, a copy with figures too.

## Read

- `packages/server/src/share/send.ts`: `sendTaken` and the table of kills at the head of the file
- `packages/server/src/share/store.ts`: `ShareRecipient`, `confirmedState`, `recipientTurn`, `takeRecipient`, `releaseRecipient`, `giveUpRecipient`, `endedRecipients`, `settled`
- `packages/server/src/email/tenant-mail.ts` lines 380 to 480 (a refusal writes its row before the provider is asked; `keyTaken`)
- `packages/server/test/share/crash.test.ts` whole, `send-support.ts`; in `send.test.ts` the case "goes on after the repeat of a mail whose log row is failed"

## Owns

- `packages/server/src/share/send.ts`: `sendTaken` and the head comment only
- `packages/server/src/share/store.ts`: the type `ShareRecipient` with the reader of its JSON, `takeRecipient`, `releaseRecipient`, `confirmedState`, `giveUpRecipient`, `endedRecipients` only
- `packages/server/test/share/crash.test.ts` (new cases only)

## Do not change

- The key, the message id, claim and lease, `keyTaken`, `SHARE_TRIES_MAX`, `SHARE_KEY_MS`, when a run may act at once and when it waits; `email/**`; the contract (`unconfirmed` is there already); the table (the flag stands in the JSON of the recipients, whose limit of 8,192 bytes it fits: 5 addresses); any case of today.

## Interfaces

- **One flag on a recipient, `unanswered: true`**, set at most once and never taken away; not in any answer of a procedure, audit row or event. It is set:
  (a) by `takeRecipient` on a `take_up` when the recipient still has a `leaseId` (the attempt before gave nothing back) and the message log has **no row** for its key, read in the same transaction under the lock;
  (b) by `releaseRecipient` after a 5xx. After a 429 it is not: the provider took nothing. An optional member says so, `o: { leaseId: string; tookNothing?: boolean }`: left out it counts as unanswered and sets the flag; `sendTaken` passes true after a 429 only.
  When there is a row at (a), the row is the truth, and the flag is not set.
- **What the flag does.** `sendTaken` records every outcome but `sent` as `unconfirmed` for a flagged recipient: `failed`, `held`, `limited`, `suppressed`, `paused`, `invalid`, 429 on the last attempt. `giveUpRecipient` and `endedRecipients` answer `sent` when the log says that the mail is out and `unconfirmed` otherwise: a row of refusal written by a **later** attempt that died before it could record says nothing about the first. One function of `store.ts` makes that choice for all three; `takeRecipient` hands the flag to its caller.
- Attempts that nothing stopped behave as today: only 429s on the way end `failed`, a refusal at the first attempt is what it is.
- The table of kills in the head of `send.ts` gets the row: killed or unanswered, then refused: `unconfirmed`.
- Lines for `docs/DECISIONS.md`: "an address whose mail was tried once without an answer (time out, a killed run, a 5xx) ends as `sent` or `unconfirmed`, whatever a later attempt is told: a refusal then speaks of that attempt only, and 'not sent' would make the sender share again and the person get the mail twice."; "the price: an address nobody mailed, because the run died between the claim and the call, and whose next attempt is refused, is `unconfirmed` too; not knowing is said as not knowing."

## Done when

- `pnpm test packages/server/test/share/crash.test.ts` passes with `describe('a mail nobody answered for')`, at least 7 tests, each asserting how many mails the provider holds and the state in the row:
  the provider takes the mail and drops the connection, the lease ends, then 429 on the last attempt: one mail, `unconfirmed`; the same, then the address is on the list of suppressed ones, and then the workspace is paused: `unconfirmed` both times; the same, then a 422: `unconfirmed`; a 5xx, then 429 on the last attempt: `unconfirmed`; a flagged address whose next attempt writes its row of refusal and is killed before it records, then given up and, in a second share, ended by the daily job: `unconfirmed`;
  the first attempt itself is refused (`held`), its row stands, the run is killed before it records: `held` as today; 429 at every attempt: `failed` as today.
- Every case of today in `crash.test.ts`, `send.test.ts`, `store.test.ts` and `expire.test.ts` passes **unedited**. Taken out by hand (the flag never set), the first five kinds of case are red; the report has the line `Mutation: red`.
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts` passes with its line (0 twice, 0 lost; about 90 s); `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts` passes.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Asking the provider what became of a mail, other callers of `sendEmail` (F-TAS5-3), a new state. The words of the notice and of the badge, which count `unconfirmed` as not sent today: TAS5S25 and TAS5S19.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold; no screen belongs to this step (`apps` and `e2e` are protected). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- No change of a frozen file, no migration, no new dependency.
- A test of today is changed only where this brief names it, and the report says why; no limit, count or check is loosened. Where a name differs from this brief, the code wins and the report says so.
- **Other tracks' files** are used, never changed: TAS10 (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`), TAS8 and TAS9 (the rest of `packages/server/src/assistant/`).
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`): await it, or write `void` with the reason.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Every line for `docs/DECISIONS.md` this brief gives, and each choice it leaves to you: `- TAS5S26: ...` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 40 to 50 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
