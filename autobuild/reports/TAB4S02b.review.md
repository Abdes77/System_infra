# Review of TAB4S02b

One problem found and repaired. No further changes needed.

I did not see the work before. I read the brief, the common page, the diff and the builder's report.

Frozen: none. No file under `packages/*/test/contract`, `docs/contracts`, `autobuild/steps` or `packages/db/migrations` changed in the range, and I changed none.

## Repaired

1. **Medium: a usage that contradicts itself could be booked too low** (`packages/server-admin/src/experiments/propose/money.ts`, `costInBooks`). `ModelUsage.input` includes the cache reads and writes, and `costOf` prices `input - cacheRead - cacheWrite`. With more cache tokens than input that difference is negative and takes money off the output. The code left the dollar only when the whole cost came out below 0. Example: input 1, output 1,000, cache write 1,000 on `claude-opus-5-5` was booked as 21,004 millionths, although output and cache write alone cost 25,000. `docs/DECISIONS.md` already says that figures which contradict each other leave the dollar.
   - Now the dollar stays whenever the cache figures together are more than `input`. This replaces the check for a cost below 0, which it covers.
   - New case in `money.test.ts`: "of a usage that contradicts itself and would still cost something: the dollar". I worked out by hand, and did not run, that it fails on the old code.

## Checked, by point of the brief

- **`begin`** (`store.ts:136`): settings lock, sum, use and row are one transaction. The row is taken with `state = 'due'` and its `rev`; when it is gone, the reservation is undone too.
- **`finish`** (`store.ts:168`): only the holder with a running lease writes. The money is settled in the month of the reservation. A repeat on the unique index undoes the first transaction and runs once more as `tried_before`, so it is settled once.
- **Order of locks.** `finish` takes the proposal's row before the money, against rule 8 of the common page; the builder names this. I looked for a circle with `begin`, `addDue`, `dropDue`, `closeLost` and `move` and found none: `begin` waits for `due` rows only, `finish` for its own `asking` row.
- **`reserve`** (`money.ts:52`): the sum is read in a statement after the lock, so it sees what the reservation before it committed. The tenants' half is compared without rounding.
- **`move`** (`home.ts:257`): the arrows are those of the common page. `waits_since`, `enter_after`, `decidedBy`, `testId` and `testRev` follow the brief; a null is SQL null.
- **Errors** (`home.ts:318`): only the SQLSTATE and the name of the rule get out, no `cause`. The case with the planted mark covers seven calls, one in a transaction of the caller.
- **Scope.** `addDue`, `begin` and `finish` refuse a tenant kind and an unknown kind before any SQL.
- **The clock.** The source test covers all of `propose/`; the one clock is in `proposalClock`.
- **The other members** (`toEnter`, `expired`, `lastAsked`, `testsOf`, `versionsTried`, `chosenOn`, `nextDue`, `dropDue`, `closeLost`) do what the brief says.
- **Tests.** Real database, no mock of what they claim to prove. The killed process is a real one, killed while its second write waits. The exact list in `kinds.test.ts` grew by the two names of the brief and lost none.
- **Second copies.** `proposalHash` computes the same line as `definitionHash` (`packages/server/src/workflows/runs.ts:200`). The brief asks for `hash.ts` with exactly this, and importing the other would load the workflow runs. Left as it is.
- **Licences and secrets.** Nothing in the diff is marked or recognisable as copied from elsewhere; no secret in it.

## Commands I ran, after the repair

- `tab4-checks.mjs tests --attacks '12' …store.test.ts …money.test.ts`: 71 tests passed, with every story, attack and count asked for
- `tab4-checks.mjs names docs/DECISIONS.md …`: pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `tab4-checks.mjs verified TAB4S02b`: pass; it names the two files I changed as "changed by the review, covered by the next full run"
- `tab4-checks.mjs report TAB4S02b …`: pass

Not run: the full `pnpm verify`, as the common page says for reviewers. The builder's run (exit 0 in 3,466 s) did not see the repair.

## Notes, nothing changed

- For TAB4S04 and later: a caller of `move(…, tx)` that catches a refusal of the database and goes on gets the driver's own error at the end of the transaction, and that error holds the row. The builder's report says so too; end the transaction with the error of `move`.
- Low: `holdAiSettings` empties `platform.experiment_proposals`, as the brief asks. If that falls between the commit and the check of the second writer in "of two written at once one wins" (`packages/db/test/experiment-proposals-tables.test.ts:393`), that case could go red. I read this in the code and did not see it happen; the window is very short.
