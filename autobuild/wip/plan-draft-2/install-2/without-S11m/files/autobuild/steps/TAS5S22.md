# TAS5S22 · The send job asks again before each mail

## Outcome

No mail leaves for somebody who is no longer a member, for a copy whose sender lost a right while it was being made, or for a
workspace that no longer has the feature. The job asks for the same two features the request asked for, less what a trial's offer or a read-only policy takes away.
While a share's row is locked, nothing outside the tenant's database is waited for.

## Read

- `packages/server/src/share/send.ts` whole; `endShare`, `writeEnd`, `takeRecipient` in `store.ts`; `copy.ts` (`exportsLess`)
- `packages/server/src/procedures/screens-shared.ts` (what the request asks: `assistant.share`, `assistant.screens`, `mayExport`, `mayExportTypes`, `permissionsVersion`)
- `packages/server/src/middleware/allowance.ts` (`tenantAllowance`), its use in `packages/server/src/email/tenant-mail.ts`; `packages/server/src/notifications/notify.ts` lines 100 to 140 (the platform call when no features are handed over); `notifications/recipient.ts`; `share/screen-types.ts`
- `packages/server/test/share/{send,crash,copy}.test.ts`, `send-support.ts`

## Owns

- `packages/server/src/share/send.ts`, `packages/server/src/share/copy.ts`, in `store.ts` the function `endShare` only
- `packages/server/test/share/{send,crash,copy}.test.ts`, `send-support.ts` (its workspace also gets `assistant.screens`)

## Do not change

- `packages/server/src/print/**`, `packages/server/src/notifications/**`, `middleware/**`, `packages/jobs/**`; the table of kills, claim, lease, key and message id; `LEASE_MS`, `COPY_MS`, `RESERVE_MS`, `MIN_LEFT_MS`; the rest of `store.ts` (TAS5S23).

## Interfaces

- **One question, asked at the start and again before each `takeRecipient`**: do the features still hold, is the sender still a member, and, for a copy, may the workspace still export and is `permissionsVersion` the one of the request? It answers null or how the share ends, reads with role and attribute caches made new for each time it is asked, and has no memory. The answers are those of today: `member_missing`, `no_export`, `rights_changed`; a link asks for features and membership only.
  At the start the features and the rights are asked only when a recipient is not final, as today (decision of TAS5S07r); membership is asked always, as today. A share whose mails are all out ends `done` whatever changed since.
  In the loop the question stands **before** the checks of `ctx.signal` and `MIN_LEFT_MS`, and these stand directly before `takeRecipient`: each of its reads may wait up to 2 s for a place of the tenant (`TENANT_WORK_WAIT_MS`), and a claim made with no time left would leave an address `unconfirmed` that was never mailed.
  **A run that never gets to a mail fails, it does not come again.** `again` puts a new job in the queue whose attempts start at one, so a question that is slow every time would come back every second for up to 90 days, a new PDF each time, and nobody would be told. So: when this run has claimed or given up nobody and less than `MIN_LEFT_MS` is left, the run throws and uses up an attempt; on the last attempt the share ends `failed`, code `too_slow`, and the sender is told. After at least one claim or one that was given up `again(1)` stays: that run got on.
  When `ctx.signal` is over the run answers `again(1)` as today: the runner fails such a run whatever it answers, so an attempt is used, and it can commit nothing any more. If that was the last attempt the daily job ends the share (`timeout`) and tells the sender. The case "claims nothing more once its signal is aborted" stays unedited.
  An error of the question itself is no answer: it is thrown on, `TenantBusyError` waits as ever (no attempt used), and any other on the last attempt ends the share `failed`, code `check_failed`, before it is thrown. Both codes stay in the row and the log; the sender reads the four words only.
  Whatever ends the share in the middle ends it through `endShare`: what was sent stays `sent`, the rest is `cancelled`, the sender is told with the numbers. The PDF is not made again for the second address.
- **Features**: `tenantAllowance` of the row of `tenant_runtime`, so what a trial's offer or the `readonlyFeatures` of a policy takes away is missing here too. The payment stage itself (`stageRefusal`) is not asked, as in no job today: with a policy without `readonlyFeatures`, and in `shut`, a share queued before still goes out. `assistant.share` or `assistant.screens` missing: `failed`, code `feature_off`, for a link and a copy, before anything is cut or made. That the runner skips a job whose own feature is off, and the share then waits for the daily job, stays. `cut`, `mayExport` and `makeScreenCopy` get the same reduced features.
- **`endShare(commit, actor, id, end, o?: { features?: readonly string[] })`** hands the features of `tenant_runtime` (not the reduced ones: who is told does not depend on the bill) to `writeEnd`, as `expireShares` does. Every caller in `src` passes them, so `notify` makes no platform call inside the transaction that holds the row lock.
- **The sentence "Records you may not export are not in this copy"** (`exportsLess`) looks at the types that can show in this copy: `screenTypeIds` of the screen, and the types its reference fields point to, as their labels are read by the same right. Rules for all types count for each of them. When in doubt the sentence stands: it may never be missing where something was left out.
- `recipientAccess` and `accessFor` get no `fromRequest` here: it opens stored totals and the shared memory of totals, and a copy is counted on the records.
- Between this question and the provider's answer a change can still slip through: that is one call, not eighteen seconds. Write it down, do not try to close it.
- Lines for `docs/DECISIONS.md`: "the job asks for `assistant.share` and `assistant.screens` as `tenantAllowance` leaves them (`feature_off`): Q46.100 and Q46.104 speak of the moment of sending, and nobody could open the link. The payment stage itself is not asked, as in no job today: with a policy without `readonlyFeatures`, and in `shut`, a share queued before still goes out."; "membership and rights are read again before each address, not once a run; what changes during the call of the provider itself is accepted."; "`endShare` gets the tenant's features from its caller, so no call to the platform database is made under the lock of a share."; "the line on records that may not be exported speaks of the types of the screen and of those its reference fields name, no others."; "a run of the send job that claims nobody because less than 5 s are left fails and uses an attempt (`too_slow` after the last) in place of `again`: `again` starts the count of attempts anew, so a slow question would make PDFs without end and tell nobody."

## Done when

- `pnpm test packages/server/test/share/send.test.ts` passes with `describe('asked again before each mail')`, at least 13 tests, 0 mails or exactly the ones named: `assistant.screens` off after sharing, for a link and for a copy; `assistant.share` taken by a trial's offer or by `readonlyFeatures` only (the raw row still has it); `records.csv` and `reports.export` taken in the same way, for a copy; the sender removed while the PDF is made (the stand-in renderer does it before it answers): `member_missing`; their role changed at that moment: `rights_changed`; an attribute changed between the first and the second of three addresses: one mail, two `cancelled`, told `sent: 1, notSent: 2`; the sender of a link removed between two addresses; nothing changed: all mails out and one PDF made; all addresses `sent` and the share still `queued`, then the role changed and `assistant.screens` off: ends `done`, code null, nobody told; **a question that is slow every time** (until less than 5 s are left), through the queue: five attempts and no sixth job, 0 mails, at most five PDFs, `failed`, `too_slow`, the sender told; slow only after the first of two addresses: the run comes again and the second gets its mail, once; an error of the question: thrown on, and on the last attempt `failed`, `check_failed`, the sender told, 0 mails.
- One case more in `describe('the send job')`: from the lock of the row to the end of `endShare` no `tenant_runtime` is called (count the calls of the platform while the commit runs).
- `crash.test.ts`, the case of a run that dies after the claim: `leaseUntil` less the moment of the claim is above `RUN_LIMIT_MS`, with the job's own lease and not one the test wrote. With `LEASE_MS` at 10,000 it is red (tried by hand and put back; the report has the line `Mutation: red`).
- `copy.test.ts`: two cases more in `describe('the copy')`: a sender whose right is narrower for a type that is not on the screen gets no such sentence; one whose right is narrower for the type of a reference on the screen gets it.
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts` passes with its line (0 twice, 0 lost; about 90 s), and `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts` passes. The only change to a case of today is the feature `assistant.screens` in the set-up.
- `pnpm verify` exits 0 (last section).

## Out of scope

- The daily job, the columns the store reads (TAS5S23), the texts of the notifications (TAS5S25), a limit of mails to one address (a question to the owner).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold; no screen belongs to this step (`apps` and `e2e` are protected). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- No change of a frozen file, no migration, no new dependency.
- A test of today is changed only where this brief names it, and the report says why; no limit, count or check is loosened. Where a name differs from this brief, the code wins and the report says so.
- **Other tracks' files** are used, never changed: TAS10 (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`), TAS8 and TAS9 (the rest of `packages/server/src/assistant/`).
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`): await it, or write `void` with the reason.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Every line for `docs/DECISIONS.md` this brief gives, and each choice it leaves to you: `- TAS5S22: ...` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 40 to 50 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
