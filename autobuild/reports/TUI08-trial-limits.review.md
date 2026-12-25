# TUI08, server repair: limits of trial offers and descriptions of plans (`git diff 8c14632a2 HEAD`)

The repair is right and was kept. One fault in the migration was repaired; missing tests and two documents were added. Product code outside the migration is unchanged.

## Found

| Severity | What | Done |
|---|---|---|
| Medium | 5984 locked offers, then plans. `trials.offers.save` locks the plan, then the offer. Tried with two connections: deadlock (40P01). The runner retries it, but the save could be the one that is ended. | The two statements are swapped (tried again: both end well), with a test of the order. 5984 was not applied in `erp_test` or `erp_dev`. |
| Medium | The new reader hides the fault from the tests: an answer looks right although the column holds a string. | The tests of `plans.save`, `trials.offers.save` and 5984 read `jsonb_typeof` in the database, for new and changed rows. |
| Medium | Nothing showed that `billing.plans` fails: 500 for every workspace with `billing.self_service`, also for an empty description. | Case in `packages/server/test/billing/self-service.test.ts`: the real procedure and output check, a filled and an empty description of the old statement. The schema is untouched. |
| Medium | Nothing showed that such a trial lost the offer's defaults too. | New `packages/server/test/billing-stage/trial-old-form.test.ts`: outside mail 0, 200,000 tokens, 1 GiB, 60 calls by key, before 5984 (reader) and after it, as mail and jobs read them and as the request path does. |
| Low | The runbook did not say what a customer in a running trial notices. | `docs/RUNBOOK.md`: the effects, and the query that lists the trials concerned before the migration (run on a real old row). |
| Low | "reaches the fields behind the features" timed out 3 of 3 alone (load 19 on 4 cores). | Walked in four quarters, each from where the one before ends; no stop dropped, no limit raised. 3 of 3 green under the same load. |

`docs/DECISIONS.md` has seven new lines, `TUI08S06 (review of the server repair)`.

## The conditions

1. **Migration.** Only strings that are the text of an object change. It cannot fail on bad text: `pg_input_is_valid` comes first; broken JSON, `\u0000`, a list, `null` and plain text stayed as they were. The old code always wrote a valid map (`storableText`), so none of its rows is left. Run through `pnpm db:migrate` on `erp_rev_t6`, migrated to 5983, rows written by the old statements on the platform pool (the runner sends the file without parameters, so its connection encodes nothing twice):

   | `jsonb_typeof` | before | after |
   |---|---|---|
   | plan, filled / empty description | string / string | object / object |
   | offers `{"email.external":25}`, `{}`, `{}` ended | string (3) | object (3) |
   | prospect offers, put in by SQL | 100,000 string, 100,000 object | 200,000 object |
   | plain text, broken JSON, `\u0000`, list, `null` | string | string |
   | sound objects | object | object |

   `billing_state` of a trial: before `"{\"email.external\":25}"`, after the object with all four guards and 25. The whole command took 4.2 s, a second run applied 0 files.
2. **Running trials.** True: `billing_state` reads the offer at every call; the request path keeps it 30 s, mail and jobs read it at once. Over a limit nothing is deleted or hidden. Outside mail is refused as `held` at once and never sent later, and no sending domain can be added. Files, AI and calls by key are refused only where limits are enforced; tokens already used this month count.
3. **Removals**, each red: old encoding in the offer's insert (6 cases), its update (6), the plan (1); no filling of guards (13), only for new offers (5); the constant changed (11); a string not logged (5); the value in the log (2); old reader of `plans_public` (status 500); old `applyTrial`; the reader without guards; the migration without guards, without the plans, without either validity check; the audit row without `stored`.
4. **Readers.** Every read of the two columns goes through `storedMap`, which logs before it parses, so every string that is read is logged: column and row id, no value, no address. Recovering is harmless: it gives what 5984 would store, and the version of an offer does not change by it. Both hold, so it stays. No flood: the request path logs once per 30 s, workspace and process, else once per mail, job or opened page, and only for a damaged row.
5. **The two changed expectations** are right: they asserted a trial without guards, and now assert `TRIAL_DEFAULTS`, which is compared with the database. Their DECISIONS lines say so correctly. The split of the slow cases lost no expectation (compared line by line).
6. **Other JSON writes.** Probe on the platform pool: text as `::jsonb` gives a string; `::text::jsonb`, an object, an array and `storeConn` arrive right. Read: `auth/signup-code.ts`, `auth/adapter-functions.ts`, `billing/store.ts`, `server-admin/src/audit.ts`, `config/change-sets.ts` (through `storeConn`). Also run with the pool's encoder logging: 1,759 values sent as objects and 15 as text, all 15 from the tests' copies of the old statement. The first part of that run was cut off after 10 minutes, so not every suite of `server-admin` and `server/test/auth` was covered.

## Running 5984 again later

Nothing in the file stands against running it at any time: it finds only strings, a second run changes nothing, and saves beside it are safe since the swap. For the named command: `pnpm db:migrate` will not run it again (the file is recorded as applied), so the command must run the statements itself, as the migrator, in one transaction with a `lock_timeout` and a retry, on the primary only. The file has the guards written out; if `TRIAL_DEFAULTS` ever changes, a later run would fill in the old ones.

## Run

- Final state, own database `erp_rev_t6`, one worker: 17 files, 305 tests passed (trials, plans, the migration, billing state and plans, self-service, change-preview, billing-stage, limits measure).
- `apps/admin` trials tests: 60 passed. `verify.mjs --only check`, `typecheck`, `lint`: exit 0.
- Browser with a faked API, 1440 and 390 px, English and ar-XB: list, drawer, and the line about the guards after "Remove"; focus right, no sideways scrolling, no serious axe finding.
- `server-admin/test/boundary/startup.test.ts` failed twice in the instrumented run under load and passed alone.
- Not run: the full `pnpm verify` (one shared run follows).

## Open, not changed

- The log line of a trial has no offer id; opening Trials logs it.
- "makes an offer and is back at the button" took 4.6 to 4.8 s of its 5 s at load 20.
- `autobuild/reports/TUI08S06.md` names the keyboard case by its old title.

No frozen contract file changed.

# Second part: `pnpm db:repair-5984` (commit 31421e5e4)

The command does what it should; two things in it, one test and the runbook were improved.

## Found

| Severity | What | Done |
|---|---|---|
| Medium | With no variable and no `--target` it took the local `erp_dev`. With a forgotten variable it could say "nothing left", exit 0, about the wrong database. | It refuses before it connects, with a test and a DECISIONS line. |
| Medium | It printed the database name only; two hosted databases often have the same one. | It prints host, port and database (`whereIs` of `migrate.ts`, now exported), never user or password. |
| Medium | No test noticed when the count of strings left was always 0, and the exit code rests on it. | Case with a trigger that puts the string back during the run: exit 1, then 0 without it. |
| Low | Exit 0 is true for that moment only. Beside a loop of old saves it came out in several runs. | The runbook says so: run it again the next day; if it repairs something then, an old server still runs. |
| Low | Runbook step 3 named no variables. | It has the lines to type, where the exit code is, and "check that host and database are the ones you mean". |

## Tried on `erp_rev_t6`

- Rows of the old statements after 5984: first run 2 plans and 1 offer repaired, second run 0 and 0, both exit 0.
- Beside saves in a loop (the locks of `plans.save` and `trials.offers.save`): two rounds of four runs, 1,356 and 1,723 saves, no error on either side. Beside old saves: 1,688 and 2,442, no error; exit 1 whenever a string was left at the count.
- Exit 1 and nothing written: `--target prod`, `--target` without a name, `--target=`, `-- --target dev`, a file name, `--extra=...`, a pooler host, `pgbouncer=true`, a wrong password, a broken URL, the client role. No value and no password was printed.
- It can run no other file: the name is fixed and every other argument is refused. The checksum comes from the function `db:migrate` uses (`readMigrationFile`), so "the applied file differs" means the same in both. The pooled address is refused by the same check.
- Checks taken out one by one, each red: standby role, not applied, checksum, no database named, lock timeout, retry, the lock of migrations (new test), arguments, exit code (its rule and its use), the count, the host. Two stay green and are harmless: a replica in recovery (PostgreSQL refuses the write itself; not tried on a real one) and a missing record table (the next query fails, exit 1).
- The change in `allowance.ts` (a JSON `null` as limits is logged and gives the guards) is right; it closes a point that stood under "Open".

The order in the runbook is right: new code everywhere, stop the old servers, run, look.

## Run

- `repair-5984.test.ts`: 8 passed. `packages/db/test/migrate`, `billing-stage` and `network/check`: 241 of 242 passed; `online.test.ts` "loads the step files" ran into 5 s under load and passed twice alone.
- `verify.mjs --only check`, `typecheck`, `lint`: exit 0. Not run: the full `pnpm verify`.

## Open, not changed

- Started by hand through a path with a symbolic link (not through `pnpm`), the file does nothing and exits 0. The start line is the same as that of `migrate.ts`; through `pnpm`, as the runbook says, it works from such a folder too.

The review's database is dropped.
