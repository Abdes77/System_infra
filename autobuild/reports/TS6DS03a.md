STATUS: BLOCKED

The code and tests of this step are complete, but `pnpm verify` ended red twice (exit 1 after 1843 s, exit 1 after
1950 s), both times on one hook of `tools/kpi/test/kpi.test.ts`, a file outside this step. The step's rule makes
red twice BLOCKED, so there is no green verify to report. No other test failed: 57,618 passed in both runs, 1,499
of 1,500 files that ran.

## What blocks

`runSuite` in `tools/kpi/test/kpi.test.ts:228`: `Hook timed out in 10000ms`. The hook starts a Vitest of its own,
with the whole global setup, inside the default hook limit of 10 s.

| Run | Time of the hook |
| --- | --- |
| Verify of TS6DS02, before this step (`verify1.log` in the scratchpad) | whole file 9.9 s, passed |
| Verify 1 of this step | over 10 s; global setup inside it 9.0 s |
| Verify 2 of this step | 10.2 s; global setup inside it 7.7 s |
| The file alone, three times | 8.5 s, 7.8 s, 7.7 s, passed |

This step is not free of blame: the global setup runs `tools/db/ensure.mjs`, which now asks the database one more
question. Measured over 20 runs each, it takes about 250 ms instead of about 182 ms, so about 65 ms more in that
hook. The margin before was already well under a second. I did not run the full verify without this change, so I
cannot say whether it would have been green.

I did not raise the limit, touch that test or run it a third time. Ways out, for the orchestrator to choose:

1. Give that `beforeAll` a limit that fits a nested Vitest. It loosens a limit, which this step may not do.
2. Make the global setup faster. In `ensure.mjs` the roles, databases and rights could be one `psql` call instead
   of three, which would save more than this step added; it would no longer use `missing()` of the frozen `lib.mjs`.

## Done when

- **Grants.** Holds. `node tools/db/ensure.mjs` on the old cluster: `db: missing the right of erp_migrator to set
  session_replication_role, erp_migrator in pg_read_all_stats; running pnpm db:setup`, then `db ok`. After it
  `pnpm db:setup` twice (`db:setup ok: 5 roles, 5 databases`) and `ensure.mjs` again: `db ok`, exit 0. Test "only
  the migrator may set replica mode and sees what other roles do": `erp_client`, `erp_admin`, `erp_dispatch` hold
  neither.
- **`pnpm test packages/db/test/copy`.** Holds: with `exports.test.ts`, `Test Files 4 passed (4), Tests 57 passed
  (57)`; `preflight.test.ts` again after its last edit, 13 passed; all green in both verify runs. Slowest case
  0.6 s. Covered:
  settings inside both transactions and none after them; a write in `readTenant` refused (`25006`); the guard
  trigger of the old records table and the foreign key of `portal_codes` fire in a plain transaction, not in
  `writeTenant`, and fire again on the same lane after it; a forged row of B refused with `42501`, nothing written,
  B unchanged; each of the 11 refusal codes with a planted cause, and none without.
- **`packages/db/test/write-path/exports.test.ts` unchanged.** Holds, same run.
- **Typecheck, lint, check.** Hold (`ok` in both verify runs).
- **The verify line.** Does not hold, see above.

## What the reviewer should know

- `session.ts` checks before each commit that the transaction is still open and still the tenant's. Without it a
  failed statement whose error `fn` swallowed would end in a silent rollback, and a connection lost and reopened
  in the middle would give empty reads. The runner given to `fn` refuses any statement after the end.
- One gap stays: a connection lost between that check and the `commit` can look like a commit, because
  `SqlRunner` does not return the command tag and a driver may reconnect. The verification of a move (TS6DS06) finds
  such a batch. TS6DS07a, which opens the lanes, could rule it out with a connection that does not reconnect.
- `databaseRefusals` answers one entry per code, with every place in `detail` and the first five in `message`.
- A role already named by `replica_refused` or `stats_refused` may not be able to read some tables; those are left
  out. For any other role such a read throws.
- `kit.ts`: lanes take a JSON value as `$1::text::jsonb`.

DECISIONS: TS6DS03a: `databaseRefusals` gives one refusal per code with all places in `detail`, so a caller can show the codes and still list everything.
DECISIONS: TS6DS03a: `storage_copying` looks at the source only; the target's state row is a copy the next catch-up round corrects, and refusing on it would block a resumed move.
DECISIONS: TS6DS03a: a table that exists on one side only is `policy_missing`, not also `columns_differ`; a column generated on one side only counts as another type.
DECISIONS: TS6DS03a: `storage_default_differs` compares every key of `storage.defaults`, not only `records`, because another track may add a key.

HUMAN_TODO: On each hosted database, as the owner role: `grant set on parameter session_replication_role to erp_migrator;` Check Neon's documentation that its owner role may grant it; if it may not, ask Neon support, because moves need it.
HUMAN_TODO: On each hosted database, as the owner role: `grant pg_read_all_stats to erp_migrator;` Check that the host's owner role may grant it; without it a move does not see how busy the other tenants are.

Deviations: none in the code. The report is BLOCKED because of the verify runs.

Skipped: none.

Existing code (rule 14): not searched; the step is specific to this platform.

Findings:

- Run 1 of `pnpm verify`: exit 1 after 1843 s. Run 2, no change to the code in between: exit 1 after 1950 s. Red in
  both: the hook of `runSuite` in `tools/kpi/test/kpi.test.ts`. Logs: `TS6DS03a-verify-run1.log` and
  `TS6DS03a-verify-run2.log` in the session's scratchpad.
- The scratchpad is shared with earlier steps. My first run overwrote an older `verify.log` and `verify.exit` there.
