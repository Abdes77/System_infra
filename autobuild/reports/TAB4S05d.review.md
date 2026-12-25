# Review of TAB4S05d · The loop that asks

Three faults in the code repaired, each with a test, and one line of `.env.example`. None was serious. No frozen contract file and no path the builder may not change was touched, by the step or by this review.

`runner.ts`, `choose.ts` and `home.ts` are in packages/server-admin/src/experiments/propose, `runner.test.ts` in packages/server-admin/test/experiments/propose.

## Found and changed

1. **Medium: one failure while saving threw away a version that was paid for** (runner.ts, `askHeld`, from line 262). The second try already saved a good answer as `refused` with `failed`, whatever the first error was. A lost connection for a moment cost the version, and the subject rested seven days. The builder's report says it is "tried once more". Now it is saved once more as it came, then given up. A value the database cannot store (`invalid`) is given up at once, as before. Test: runner.test.ts line 642. Line added to docs/DECISIONS.md.
2. **Low: a pass that was stopping still took the day's slot** (runner.ts line 344). When `stop()` came during tidying or entering, `askPlatform` went on to `chooseToday`. That asks every kind for its subjects, their versions and their figures (up to 5 s an answer), so it held up the end of the worker; a process killed in it loses the day's choice. Test: line 343.
3. **Low: a subject whose version in use is no JSON took a place every day** (choose.ts, `knownOf`, line 167). The runner looked at this only after the choice, dropped the row, and the subject, never asked, came first again the next day. The review of TAB4S05a closed the same gap for `current` and `facts` that throw. The check moved from the runner into `knownOf`, which both use. Test: line 331.
4. **Low: `.env.example`** did not name the new loop among those that `FLEET_TICKS=off` stops. It does now.

## Seen and left

- Facts that cannot be written as JSON (a `bigint`) are still found only by `askProposal`: `not_asked`, no cost, but the subject takes a place each day. This needs a fault in the code of a kind, and a case of this step fixes the behaviour (line 583).
- A failure of the database in `begin` drops the `due` row. The subject is chosen again another day, so nothing is lost.
- Until TAB4S04b fills `afterWritten`, a `written` row is handed on, and logged as `entered=1`, in every pass. No registered kind of the product has `propose` yet.

## The questions of the brief

- **Order of a pass, each part and row caught by itself:** holds (runner.ts, `runProposalTick` line 374, `caught` line 110, `goOn` line 177). Idle without a query: test line 151.
- **Nothing reserved before `current` and `facts`:** holds (`questionOf` line 209, before `begin` in `askNextDue` line 317).
- **No key, amount used up, AI off:** no slot, no row, the tenants' function is called (line 342; tests 409 to 423).
- **Asked once:** the claim is `begin`; two passes at once make one request (test 244); after `SIGKILL` the row becomes `lost` and nothing is asked again (test 786).
- **Attack 13:** holds (tests 701, 712, 718); the cost comes from `spent` alone.
- **Attack 18:** holds (test 724). Reports pass through `fleetErrorCode` and `reportableError`, which drop the message; the log line holds counts and codes.
- **Attack 19:** holds (test 748); the loop has its own timer and shares no lease with the fleet tick.
- **Tried before:** `sha256` null in both ways (home.ts, `answered`), so the unique index is not reached.
- **The guard packages/server-admin/test/tenant-access/logged.test.ts**, which the builder asked to have looked at: right. The list grew by `index.ts`, which the brief asks for. The added checks are stricter: only the four names of the runner leave that folder there, and no procedure names the runner.
- **Tests moved to `child.ts` and `support.ts`:** the same code, no case lost or weakened.
- **Stubs:** the empty functions are the ones the brief leaves to later steps, and the report names them.
- **Copies and licences:** nothing copied from elsewhere, no new dependency, no second copy of existing code.

## Commands run after the last change

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/tab4-checks.mjs tests --attacks '13,18,19' …` (the gate's command): `649 tests passed, with every story, attack and count asked for`.
- `pnpm test packages/server/test/experiments/propose packages/server-admin/test/tenant-access/logged.test.ts`: 165 passed.
- `tab4-checks.mjs names …`, `report …` and `verified TAB4S05d`: exit 0. The last lists the four code and settings files changed here as covered by the next full run.
- The full `pnpm verify` was not run, as TAB4-common.md says for reviewers.
