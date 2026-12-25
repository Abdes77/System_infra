# Review of TIMPAS04: The call (proposeWithModel)

One problem found and repaired, in the log only. No result of the call changes.

## Found and changed

1. **Minor: the log named two failures wrongly.** With `maxRetries: 0` the AI SDK passes a lost connection on as an `APICallError` without a status. The adapter returns that unchanged, so an ordinary network outage was logged as `unexpected`, like a fault in our code. An answer with status 200 that is no JSON was logged as `refused_request`. Both were seen on the live path with a stubbed `fetch`.
   Now: no status is `unavailable`, 400 and above is `refused_request`, a status of success with an unreadable body is `unexpected`. The plan, `stillToAsk` and `dropped` (`not_asked`) are as before.
   Changed: `packages/server/src/intake/ai-map.ts` (`callFailure`). New test in `packages/server/test/intake/ai-map.test.ts`: "live: a lost connection and an answer nobody can read are told apart in the log".

## Seen and left

- An answer with status 200 that cannot be read may have cost tokens, and none are counted: the SDK's error has no usage and the brief names no estimate for it.
- With `goOn: { plan, stillToAsk }` alone, the returned `open` can differ from the one passed along in two cases. Neither changes what is asked or the plan:
  - a file with two tables of one name: `settleTypes` puts its items in another order;
  - a currency column whose money field the answer replaced: read off the plan it is open again, while `mergeProposal` does not add it back.
- The limits of the usage estimate named in the step's report are real. They come from the adapter, which is frozen for this step.

## Checked

- **Correctness.** Read `ai-map.ts` and `ai-map-open.ts` against the endings table, the order of steps 1 to 8, the request, merge and type files, the adapter, credit, allowance and usage. Two temporary random tests, removed again:
  - `openOf` against `proposePlan` on 400 made-up files (repeated and empty headers, `__proto__`, repeated table names, given types, with and without new fields): no difference.
  - 250 files taken to the end twice, with and without `open` and `source`, on random answers and refusals at all three `samples` values: every run ended, no column was asked twice, every plan passed `planSchema` and had no error in `planIssues`. 8 files differed, in `open` only; the six printed in detail are the two cases above.
- **A reply whose body never ends** (8 runs): `not_finished`, input counted by estimate.
- **Security.** State, credit and allowance are read by `tenantId` alone. A tenant of the `eu` route cannot be taken off it. No name, cell, answer or SDK error reaches the log or the result. `userId` goes nowhere.
- **Tests.** Each "Done when" item has a test that asserts it; the tenant test uses the real database, credit, allowance and usage writer. None was weakened.
- **Scope.** Only files under "Owns" changed in the step. No frozen contract file changed, nothing was copied, so `THIRD_PARTY.md` needs no row. No stubs.

## Run after the change

All checks of the step in `autobuild/plan.json` exit 0: 91 tests in `ai-map.test.ts`, 50 in `ai-map-open.test.ts`, `pnpm test packages/server/test/intake/`, typecheck, lint, check and the greps. The full `pnpm verify` was not run again, as the brief says for the reviewer.
