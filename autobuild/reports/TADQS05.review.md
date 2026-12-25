# TADQS05 · Review

The code was right and is unchanged. Three of its rules had no test that would notice their loss; each has one now, in `packages/server/test/advertising/business-profile/read-job.test.ts`.

## Found and changed

Each gap was shown by breaking the rule in `read-job.ts` (undone afterwards): all 202 tests of `read-job.test.ts` and `states.test.ts` stayed green. With the new tests each break turns exactly one test red.

1. **Medium: a write of a run that goes on uses `commitChange`, not `ctx.commit`.** With `ctx.commit` the event counts as done and the continuation of L1, R4 or C5 is skipped. The handler tests give a `commit` of their own and could not see it. New, through the registered job and the real runner: "a run that goes on leaves its event open, or the continuation would be skipped".
2. **Medium: a run whose row changed between two requests ends.** Without the check it goes on with the list of the old connection and can write it into a new row. New: "between two requests: the old run asks nothing more, and its list is in no new row".
3. **Low: a second or third retry that fails queues the next one only while the row stands.** New: "asked again while a retry waits for Google: it queues no other, the new request reads". It is also the order `refresh` while the old run waits, which only the attack case `attack-stale-version` came near.

Changed after the full run: packages/server/test/advertising/business-profile/read-job.test.ts

No code file, frozen contract file, frozen case or plan file was changed.

## Also checked

- `states.ts` against each line of the table "States" and the text above it; `store.ts` against the checks of migration 4195; the codes and `transient` of `callConnector` and `refreshConnection` against C1 to C4.
- **The order nobody planned.** A simulation, not kept, ran the handler against the fake Google and the database with 260 seeds of 25 days each: random failures of Google, and `refresh`, `remove` and new sign-ins between runs and in the middle of requests, with the clock of the sign-in up to 50 ms off. No run threw; no facts or candidates of another sign-in stood in a row read or listed after the current one; after Google was well again every row that was not removed, `choose` or `lost` had fresh facts. `remove` and `refresh` were direct changes of the row there, since TADQS08 does not exist yet, and runs did not overlap.
- A retry after a newer try, a 404 then a success then a 404 a week later, a request at the 59th minute: covered by the builder's tests and cases, and right.
- The queue's key (`<job>:<tenant>#<n>`): a waiting continuation of yesterday's daily run can hold the key of today's only when both are due at about the same time, and then the waiting one does the work.
- Tenants: row, connection and token come from the job's tenant alone; the payload is read only as `{ try, of }`. The isolation entry would show another tenant's token, location or connection.
- No text of a profile in audit rows, events, call records or errors. Nothing was copied from outside, so `THIRD_PARTY.md` needs no row.

## For later steps (nothing changed here)

- TADQS08: `refresh` and `choose` have to raise `version` with `asked_at` or the picked location. Then a run that is out writes nothing over them; without it that run could set a `tried_at` later than `asked_at`, and the request would count as answered.

## Runs

- `node autobuild/steps/tadq-checks.mjs tests TADQS05 packages/server/test/advertising/business-profile packages/server/test/isolation/jobs.test.ts packages/jobs`: exit 0, 23 files and 542 tests passed, 1 file and 3 tests skipped (in `packages/jobs`, as before), 72 cases asked for
- `node autobuild/steps/tadq-checks.mjs scope TADQS05`: exit 0
- `node tools/verify.mjs --only lint`, `--only typecheck`, `--only check`: each `verify: ok`
- The whole `pnpm verify` was not run again: only a test file changed, and by TADQ-common section 1, point 10, the full run of the next step covers it. The builder's full run ended with exit 0.
