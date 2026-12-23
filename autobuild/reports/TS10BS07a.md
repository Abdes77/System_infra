STATUS: DONE

`erp_admin` can no longer use `restore_stage_put` and `restore_swap` to write a table it may not write itself, except
the ten a restore needs; a tenant's record layout (`storage_state`) is compared and never written. The one hole the
brief leaves open on purpose (old record tables of a `split` workspace) is still open, for TS10BS09a.

## Why attempt 1 failed, and the fix

The gate failed twice on `definer-temp-types.test.ts`, "definer functions ignore the caller's temporary types":

    erp_test, erp_admin, form (a): feed.expire, the valid call: 55P03 canceling statement due to lock timeout in the
    baseline, success with the shadows

Not caused by 3811: a fault of the test that depends on timing. `feed.expire()` truncates the feed parts of the coming
days and hours when they have storage, and gives up after 1 s (its own `lock_timeout`). The restore tests that run
beside this file take snapshots with `pg_dump`, which holds a read lock on every table while it runs. The test compared
an outcome that depended on the locks of other sessions.

- Cause shown: during a `pg_dump` of `erp_test`, which held `AccessShareLock` on `feed_part.ticks_s1`, `select
  feed.expire()` as `erp_admin` ended with `55P03 ... truncate table feed_part.ticks_s1`; before and after the dump it
  succeeded. The dump of the failed gate runs itself was not observed: the first rerun of the gate command, with the old
  test and a watch on the locks, passed.
- Fix: a call that ends in 55P03 is made again, for at most 20 s, the same in the baseline and in both shadow forms.
  Shadows are counted over all tries; a lock that stays is compared as before. No assertion changed.
- Proof, with another session holding that read lock for 1.6 s at a time, 0.3 s apart: old test failed 2 of 2 runs, new
  test passed 2 of 2, and the whole gate command passed too.

## Done when

**1. Failed first.**

Failed first:

The nine failures on 3810, read in `autobuild/reports/TS10BS07.md`, not run again (9 of 9 failed):

- "the restore functions cannot change the record layout of a tenant": `another value: the row stays`; the row went
  from `records,legacy` to `records,split`
- "a layout that differs is refused before another table is touched": `expected 'accepted' to be
  'changed_since:storage_state'`
- "equal rows of the layout let the swap go on": `storage_state` answered deleted 1, inserted 1 instead of 0 and 0
- "a table erp_admin may not write is refused unless a restore needs it": the refused tables (`change_log`,
  `change_feed_epoch`, `design_settings`, `device_settings`, ...) answered `accepted`, `accepted`, `stage_missing`,
  `invalid_column`, `invalid_column` instead of five times `invalid_table`
- "every table of the manifest has the treatment its kind asks for": findings, with the text what to do for a new table
- "no table is named in the rule without need": `function "tenant_fn.rule_of_restore(text)" does not exist`
- "a table that is left alone keeps its rows": the `leave` table was written
- "a rule that answers nothing or an unknown word refuses the table": `accepted`, `stage_missing`, ...
- "no app role may run the rule": there is no such function

The new case of point 3, run by me in this attempt: the functions of the patch's 3811 put into `erp_test`, then
`pnpm test packages/db/test/restore/rule.test.ts -t 'the rule is asked behind the tenant of the call'`:

    AssertionError: main: a call for the tenant: expected { put: 'invalid_table', ...(3) } to deeply equal { put: 'accepted', ...(3) }
    -   "merge": "accepted",       +   "merge": "invalid_table",
    -   "put": "accepted",         +   "put": "invalid_table",
    -   "replace": "accepted",     +   "replace": "invalid_table",
    Tests  1 failed | 9 skipped (10)

Then the functions of the current 3811 were put back (same `md5` of all three definitions as before, same owner and
grants): 10 of 10 passed.

**2. Tests.** The gate's command (`ERP_CONTRACT=1`, `ts10b-tests.mjs`, all the files the brief names, every title, KR2
and U): `1729 tests passed, 0 skipped as on main`, exit 0; with the lock held beside it, the same, exit 0.
`pnpm test:contract packages/db`: 109 files, 2997 tests passed, exit 0. `swap.test.ts` has the hash the gate asks for
(`sha256sum -c`: OK); nothing else in `packages/server-admin/test/restore` differs from `ce54a0724`.

**3. Migrations.** `pnpm db:migrate` and `pnpm db:migrate --target test`: `migrate: ok, 0 file(s) applied` (3811 is in
since attempt 1); `pnpm check:migrations`: `migrations ok: 147 migration files`. All exit 0.

**4. verify.mjs.** `--only typecheck`, `--only lint`, `--only check`: exit 0. Then one full `pnpm verify`, in the
background to its end: 1536 files and 59316 tests passed, 48 skipped, `verify: ok in 1789.8 s`. Nothing but this report
changed after it.

Verify: exit 0

TS10BS07 had 59317: `rule.test.ts` has one case more here, and its own `errors.test.ts` (2 tests) is not here, because
the gate allows no new file in that folder. `changed_since:storage_state` as a run's code is covered by case U.

## What is in the tree

- The patch of TS10BS07 and `ts10b-kr2.diff`, applied in attempt 1; checked here against both.
- 3811 against the patch: only `app.tenant_id` set before the rule is asked, in both functions, and the comments on it.
- 3811 against 3810 by `diff`: new are the rule, the comparison, leaving out the tables that are not written, and the
  earlier `app.tenant_id`.
- `docs/DECISIONS.md`: the last sentence of the first TS10BS07 line is out, the KR2 line is in, and one line on the lock
  wait is added.

Searched and used: nothing (the brief says no package search).

Deviations:

- `packages/server/test/isolation/definer-temp-types.test.ts` is changed though it is not under "Owns": the gate runs it
  beside the restore tests, and it was wrong as described above (rule 4). It is a security test (finding F-17), so
  please review the change with the rest: `runCalls` alone.

Skipped: none.
