# TS6BS14d: early independent review (step, repairs F1 to F4, merge of main b7b7de539b)

Read from the code before the reports. No critical or high finding. Two repaired, the rest are minor points.

## Repaired

1. **Medium: one database that hangs held up the whole fleet tick** (part c). The hourly pass of `automations.results` now opens the tenant's own database, and waited without a limit of its own: 30 s to connect (the driver's), against pg-boss's 10 s before the merge. The parts after it in the same tick are `revenue`, `health` and `sweep`, so the health pass came late or, in the cron, not at all. Now `answerOf` (5 s) stands around it, as in the experiments' walk; the database is passed over for that call.
   - `packages/server-admin/src/automations/queue-results.ts`. `answerOf` and `NoAnswer` moved unchanged from `experiments/walk.ts` to `fleet/budget.ts`, because the source guard of `logged.test.ts` rightly lets nobody else import the walk.
   - Case: `queue-results.test.ts`, "waits 5 seconds for a database that hangs, not longer, and once for all its tenants". On the old code: `Test timed out in 20000ms`.
   - A write that lands after the 5 s stands; the next pass sees its event and writes no second one.
2. **Low: the mark could strand a creation without a way out** (F4). A creation given up after its roles were made leaves its mark. Another id on that empty server is refused, which worked before F4, and the sentence named neither this case nor what to do (only docs/DECISIONS.md did). The refusal stays, because the code cannot tell the two cases apart. The sentence in `packages/db/src/hosts/roles.ts` now says "another row of a registry" and gives the owner's command.
   - Case: `create.slow.test.ts`, "a creation that was given up leaves its mark: another id gets no password until the owner takes it away". It covers both the refusal and the way out. The expected sentence of the two older cases changed with the text.

## Minor, not changed

- **F3, one bad role stops everyone.** One unsafe role on one registry database refuses all client processes of its region, and all staff processes. That is recorded in DECISIONS and matches tenancy.md 4.3. The runbook's "within a minute" is short: the list (60 s) and the health answer (60 s) add up to two minutes, and after a new `set-credential` the old opened URL is checked for up to 5 minutes.
- **F3, what is not seen.** A dedicated database that is only read, or was never written to, is not looked at. One that the environment names is still asked at every check and woken, as before.
- **F3, load.** Each new process and each uncached health answer opens one connection to every shared registry database, all at once. No matter at today's number; to be limited when there are many.
- **F4, removal.** The mark is read before the drop, without a lock over the call to the host. Another platform can take an unmarked project in between; TS6B-F24 covers unmarked projects.
- **F4, lock.** The wait for the advisory lock has no time limit of its own.
- **Merge, a job that failed for good** holds back the hourly pass of that tenant for up to a day; before the merge it was tried hourly. I left it: otherwise each hour would leave one more open event, and a day with an open event is never dropped. The daily schedule still runs. The comment in `queue-results.ts` speaks only of an event that "waits".
- **Merge, audit rows.** A tenant with a due total and without the feature `automations.trials` gets a row without a user each hour, for a job that is then skipped. No tenant has such a trial today.
- **Step.** A key in both rings stops every subcommand of `db:databases`, `reseal` too; the sentence says what to do.

## Right as it is

- **Rings.** `dispatch` opens with its own ring only, in the reader, the cache key, the gate and the commands. The one exception is `reseal`, which moves an old row. No code of the APIs outside the two cron routes opens the queue. A missing or malformed ring stops no process, and the line about it names no value. `migrate-targets.ts` does not carry the variable.
- **`reseal`.** One transaction for each ring; "done" is judged by opening the row.
- **F1, F2.** The deploy check runs between pull and build for all three projects. The note is refused before the audit row.
- **F3.** A list, a key, a credential or a database that fails is a log line and not a refusal. `preparing`, `disabled` and restored databases are left out. A client reads and opens credentials of its own region only; staff see every region, as elsewhere. Idle dedicated databases of the registry are not woken.
- **F4.** The lock lives in the transaction that sets the passwords, with no call to a host inside. The mark holds an id and a time, no secret; writing it needs the right to manage that role. It survives a restore of the platform database, and a rerun of the same row passes.
- **Merge.** The event is written through `getTenantDb` and `commitChange`, into the tenant's own database, and that region's worker takes it. A failed job still gets its row in `jobs.failures`, now with the event's id. One tenant that is moving no longer stops the others. The guard in `logged.test.ts` got one entry and was not loosened. In the merge commit only FINDINGS.md and DECISIONS.md were joined by hand.

## Run

- `ts6b-checks.mjs tests` with the gate's 29 files and 11 neighbours: all passed but two cases, both caused by my own first version (the import the guard forbids, and a credential my new case left behind). After the correction the two files and 11 more: 330 tests of 13 files passed, none skipped. The other files were not run again after it.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`, `ts6b-checks.mjs ci`, `frozen` and `hourly`: ok. After the typecheck only the formatter changed one file.
- Not run: the full `pnpm verify` (as told), the browser suites, anything against real Neon, Vercel or GitHub.
- No frozen contract file was changed.
