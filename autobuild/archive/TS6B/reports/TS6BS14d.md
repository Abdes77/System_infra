STATUS: DONE

Verify: exit 0 by GitHub's run 52706154893 in place of the local run (order 1031): every job green at the first try on head 80b4efde5 of draft pull request 303 (static, 8 test parts, second-factor, 3 browser parts, verify, e2e), main b7b7de539b joined.

The commits after the step's own (repairs of the security review on Fable, of the early review, the merge of main b7b7de539b) are in that head: autobuild/reports/TS6B-security-review.fable.repairs.md, TS6BS14d.early-review.md, TS6BmergeMainb7b7d.md.

The credential of `dispatch` is sealed under a ring of its own, `DATABASE_DISPATCH_SECRET_KEYS`. It never opens with `DATABASE_SECRET_KEYS`; only `reseal` still opens such an old row, to move it. No frozen contract file, no migration and no workflow changed.

**The consequence, while the workers are not hosted:** a hosted database that only the registry knows has no background work, whatever is sealed, until `DISPATCH_TENANT_DATABASE_URL_<ID>` is set in the client and staff projects. The scheduled calls of the two APIs do not hold the ring. That ends at go-live (docs/RUNBOOK.md, "When no worker is alive").

## Done when

1. **The red tests**, run on the unchanged code before any product change (`vitest run -t "dispatch-own-ring|only-workers"`):
   - packages/db/test/registry/dispatch.test.ts, "dispatch-own-ring: a process that holds DATABASE_SECRET_KEYS only cannot open a dispatch credential": `Error: expected a rejection` (at `databaseUrl(O, 'dispatch', app)`)
   - packages/server/test/isolation/dispatch-role.test.ts, "only-workers: with a sealed dispatch row and DATABASE_SECRET_KEYS neither a client nor a staff process can become erp_dispatch": `AssertionError: promise resolved "'postgres://erp_dispatch:trap@127.0.0.…'" instead of rejecting`
   - Both pass now. **The further tests were written after the code they test, so I did not see them fail first** (the brief wanted each failing before its part).
2. **The searches.** `loadSecretKeys(` outside tests:
   - packages/db/src/seal.ts: the definition, and `loadKeyRings`
   - packages/db/src/create.ts (twice, the removal) and migrate-targets.ts: for the `migrator` credential; `openCredential` asks `ringOf`, and a plain list of keys never opens `dispatch`
   - packages/server/src/routes/health.ts: whether a regional project has the databases' ring; opens nothing
   - tools/backup/databases.mjs: `backup`, stays; tools/db/regions-target.mjs: seals `client`, `admin`, `migrator` only

   `openCredential(|openSecret(|sealSecret(`:
   - seal.ts: the definitions; registry.ts `credentialOf`: keys from `loadRoleKeys(role)`
   - registry-write.ts `setCredential`, `openCredential`, the gate and the two reseals: keys from `ringOf(role, …)`; `migratorUrl`, create.ts and migrate-targets.ts through `openCredential`
   - tools/backup/databases.mjs: `backup`; packages/server/src/advertising/transport/managers.ts: a function of its own, nothing to do with this
3. `ts6b-checks.mjs` on the final code: `frozen: ok, every frozen contract file is reviewed`; `ci: ok`; `hourly: ok`; `static: ok, typecheck, lint and check passed`.
4. **The gate's files:** `ts6b tests: ok, 652 test(s) of 29 file(s) passed, none skipped`.
5. `For HUMAN_TODO:`, `For THREAT_MODEL:` and `For FINDINGS:` are below.
6. `pnpm verify`: not run by me, by the rule of the chain (order 1031).

## Also run, with the slow tests on

packages/db, packages/jobs, packages/server-admin, tools/db, tools/standby, tools/deploy, tools/backup, tools/dev, tools/regions, and health, isolation, background and regions of packages/server: 15386 passed, 12 failed, 8 skipped.

- Two were this step's: `remove.slow.test.ts` (its gate context lacked the second ring) and `queue-contract.test.ts` (the new export was not in the header of queue.ts). Repaired, green since.
- Nine are older: `delete-all.slow.test.ts` (1) and `stack.slow.test.ts` (4 cases, twice), the same ones autobuild/reports/TS6BmergeMain13d89.md, item 3, names as main's own. I ran `delete-all` with the product code of HEAD: red in the same case. `stack.slow` I did not run that way.
- One, alert-rules.test.ts "rulesPart > evaluates the rules …", saw an extra `billing_event_open`, a key this step does not make. It passed in the gate runs. I take it for another file's row in the shared database; not proved.

After the repairs: packages/db/test/hosts, packages/jobs, the queue tests, tools/kpi/test/jobs, tools/rehearse and packages/server/test/portal: 1087 passed, 0 failed, 3 skipped. The whole wide run was not repeated.

## What was built

- **One place:** `ringVariable(role)` in seal.ts; `loadRoleKeys` for readers, `ringOf` for commands. A key in both rings: commands refuse it, readers count the ring as malformed.
- **Reader:** the cache key of `dispatch` holds the digest of both ring texts, because a key that turns up in the other ring ends its own. Without a usable ring: one line `db.credential_unusable {"ids":[…],"role":"dispatch","code":"NO_KEY_RING"|"BAD_KEY_RING","message":…}`, only for databases with such a row.
- **`dispatchConfigured`, `dispatchUrl`** ask for the new ring. `dispatchLogin` still counts no ring as a login; it now also reports the ring for the note.
- **Commands:** `set-credential`, the gate, `reseal`, `db:create`. Both refusals of TS6BS14b are out. A creation without the ring goes on, and its line gives the order: ring, password, `set-credential`, `set --state active`.
- **A ring in the wrong place:** the note `dispatch-login-left`, and `region-env.mjs` for a regional project.
- **Who calls the queue in the APIs:** no code of packages/server/src or packages/server-admin/src calls `queueDatabases()`, `openQueue` or `dispatchCredentialOpens`. `drainOnce` is called by the two cron routes only.
- **`backup`** stays under the old ring. `database_endpoint` answers its row to the login `erp_backup` alone; the migrator can read the table.

## Deviations:

1. `queueDatabases` reads the registry also for a regional process with `DATABASE_SECRET_KEYS` alone, though that is no longer "configured". Else a regional worker without the new ring would wait without a word.
2. `reseal` tries the queue's ring also when the other one failed, and "unchanged" is judged by opening for both rings. New for the old ring: a row that names the first key but does not open with it stops that ring; before it was counted as done.
3. `reseal` still needs `DATABASE_SECRET_KEYS` in the shell; without it nothing is done, as before.
4. A key in both rings is refused by every subcommand of `db:databases`, `list` included, as a malformed `DATABASE_SECRET_KEYS` is today. A merely malformed new ring stops only what needs it; `db:create` refuses it at its start.
5. `db:create` without the ring refuses at its start to go on with a database that already has a `dispatch` credential.
6. tools/db/databases.mjs needs no carried variable: it reads both rings from the caller's environment.
7. A creation that goes on with the ring and the owner's access gives the role a new password and stores it, also when the owner had set one by hand since.
8. The case "dispatch-no-key" names the new variable in its title, and two cases of TS6BS14b that expected the refusals are replaced. tools/test/count-baseline.json, which only the comparison by hand reads, still has the old title of the first.
9. Files outside the gate's list changed in their setup only: `remove.slow.test.ts` and the fixture of packages/db/test/hosts.

Existing code searched (rule 14): not applicable, platform-specific code only; no dependency added.

NOT FROM BLOCKS: none, no screen was built or changed.

## Skipped:

No live check. No hosted project was touched and no key was made for one.

## For HUMAN_TODO:

- Before the first hosted `dispatch` credential: make the ring with `openssl rand -base64 32`, set `DATABASE_DISPATCH_SECRET_KEYS=k1:<value>` for the two job workers and on the operator's machine, in no project (docs/RUNBOOK.md, "Rotate DATABASE_DISPATCH_SECRET_KEYS").

## For THREAT_MODEL:

Written: a second row CF-TS6C-3 (TS6BS14d) and a second row HS-5. With the environment of a client, portal or staff project nothing is gained any more; what remains is the environment of a worker or the operator's machine and, until go-live, a `DISPATCH_TENANT_DATABASE_URL` a project still holds. Nothing looks by itself whether the staff project has the ring.

## For FINDINGS:

- TS6C-L2-1 is closed by "dispatch-own-ring: a process that holds DATABASE_SECRET_KEYS only cannot open a dispatch credential" (packages/db/test/registry/dispatch.test.ts) and "only-workers: with a sealed dispatch row and DATABASE_SECRET_KEYS neither a client nor a staff process can become erp_dispatch" (packages/server/test/isolation/dispatch-role.test.ts).
