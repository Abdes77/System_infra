STATUS: DONE

Track TS7A is not merged (`tools/standby/` does not exist), so this is the variant without a standby.

## Done when

**1. `pnpm verify` exits 0.**
Verify: exit 0 in 1683.4 s
(`.tmp/ts6bs08-verify.log`: `Test Files 1542 passed | 26 skipped`, `Tests 58115 passed | 48 skipped`.)
This was the fourth start. The code was the same in all four; the three before it failed:

| Run | Result | Log in `.tmp/` |
| --- | --- | --- |
| 1 | exit 1 after 1,647.8 s, one file failed | `ts6bs08-verify-1.log` |
| 2 | exit 1 after 1,841.9 s, the same file | `ts6bs08-verify-2.log` |
| 3 | the same file failed; I stopped the run early | `ts6bs08-verify-3-stopped.log` |
| 4 | exit 0 | `ts6bs08-verify.log` |

The one failure each time was `tools/kpi/test/kpi.test.ts`, `runSuite`: `Hook timed out in 10000ms`. It is the known finding TS6B-F3 (for the
keeper), and it can fail the reviewer's full run too. See "For the reviewer and later steps".

**2. `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/migrate/versions.slow.test.ts:11 packages/db/test/migrate/all.slow.test.ts:9`**
`ts6b tests: ok, 30 test(s) of 2 file(s) passed, none skipped` (15 and 15).

**3. `pnpm db:migrate`, then `pnpm db:versions --gate` on `dev`.** Both exit 0:
```
migrate: ok, 0 file(s) applied
platform kind=platform state=- status=ok
main kind=shared state=active status=ok
```

**4. CI.**
- `node autobuild/steps/ts6b-checks.mjs ci`: `ok, the release waits for every database, and the check has its three fixtures`.
- `pnpm test tools/checks/test/ci-workflow`: exit 0, 43 passed (14 new).
- `pnpm check`, inside verify, ran the check and its self-test. Each new fixture fails with exactly one line. The output of the 19 existing
  fixtures is the same before and after, and none of their `expect.txt` changed.

**5. KDB3 and what the job does.** `all.slow.test.ts` takes 26.4 s wall time (29.4 s in an earlier run). From the workflow text, job `migrate`:
- **No secret:** the gate step prints "migration skipped" and every later step is skipped. The job is green, `ran` is empty, and `deploy` refuses
  when the Vercel secrets are set. As before.
- **The migrator's URL only:** it migrates the platform, `main` and what the registry holds, then runs the gate. While the registry holds no
  other database in use, an empty `DATABASE_SECRET_KEYS` changes nothing. A further database in use has no URL there, so `pnpm db:migrate --all`
  already exits 1, the job is red and `deploy` does not run.
- **The key too:** the sealed credentials open, those databases are migrated, and the gate reads each one. One that is behind, changed or
  unreachable makes the job red.

**6. docs/DECISIONS.md** has the line that TS6A-F2 is answered by the two commands, and two more: what `missing` holds for `changed`, and what
happens when the platform database cannot be read.

## Choices the brief left open
- `changed`: `missing` names the changed files only, not also the absent ones.
- When the platform database cannot be read there is no list of databases: `databaseVersions` rejects with a fixed sentence and the command
  exits 1, also without `--gate`.
- The 10 seconds are a limit for the whole attempt. The driver's own limit counts per attempt, and a server that hung up each time took 23 s.
- A statement over 10 s or a missing right is `unreachable` as well. Sessions are read-only.

Deviations:
- `packages/db/test/migrate/databases.ts` (TS6BS07, outside "Owns") got `holdMulti()`: the lock `ts6b:multi`, the file's id, the deletion of old
  rows and the release. Later steps with a `--target multi` case can use it instead of a copy.
- A workflow without job `migrate` gives two messages: the new one, and the existing one about the shared concurrency group, which I left as it is.

Plan changes needed: TS7A came after this step: job migrate, ci-workflow.mjs and `standby:migrate --all` are still to be joined.

## For the reviewer and later steps
- **TS6B-F3 is worse than recorded:** the hook failed 3 of my 4 runs, and 5 of the last 8 with TS6BS07's. It starts a nested Vitest, whose setup
  took 7.0 to 8.5 s of the 10 s beside `pnpm check`. The file passed each time I ran it alone, and this step is not on its path. I changed no
  timeout, test or setup for it. Before run 4 I ran `tools/db/prune-test-tenants.mjs --all` and a vacuum on the local `erp_test`; the file's time
  alone did not change noticeably, so I do not count that as a repair. The setup also loads the tenant deletion code before it finds the
  delete lock taken (that step took 2.6 s alone); a keeper could start there.
- `ci-workflow.mjs` does not refuse `continue-on-error` or another `if:` on the two steps of job `migrate`; the brief did not ask for it.
- The gate says whether the files match, not whether a URL reaches the right database; `pnpm db:migrate --all` checks that by the database's own id.

Rule 14: no search; this is platform code and small glue. Rule 16: no screen left out.

Skipped: none. Nothing was created at a real host and no live key was used. GitHub has not run the changed workflow yet.
