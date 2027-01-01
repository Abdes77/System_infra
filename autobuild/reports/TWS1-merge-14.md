STATUS: DONE

Merge: 2a4770d587, main a41261b5da (bundle 23) into 8fff824b76; common base 2efc83bb8f. One commit after it holds the repairs below and this report. Nothing is pushed.

The full `pnpm verify` was not run.

## Look at these first

No independent reviewer has seen any of these; points 1 to 5 touch tenant isolation, the role check or the sign-in.

1. **Why `packages/server/src/auth/instance.ts` had to change (sign-in).** The whole sign-in had come into the bundle of the websites' server: `custom-domains.ts` loads main's `domain-proof.ts`, which took `authSecret` from `auth/instance.ts`. `pnpm check` (`deploy-build`) refused it, rightly. `authSecret` and `LOCAL_ENVS` moved, word for word, into the new `packages/server/src/auth-secret.ts`; `auth/instance.ts` imports them and gives them on, so every other caller is as before, and `domain-proof.ts` takes the small file. No file of the sign-in is left in that bundle. Nothing of how the sign-in works changed.
2. **Why `packages/db/src/role-safety.ts` had to change (isolation).** Since bundle 23 main's check of the database role also looks at every database only the registry knows, all side by side, each on a connection of its own: a new way round the limits of a process that called `setDbLimits`. In such a process it now looks at `tenantConnections` databases at once. Every database is still looked at, and what makes a role unsafe is untouched; without limits it is as main has it. To weigh: with limits and several silent databases the check takes longer, and a website's page waits for it 1 s at most, as before. New case in `packages/db/test/db-limits.test.ts`: 8 at once without the repair, 2 with it.
3. **`packages/server/src/sites/serve.ts`: a company that cancelled.** TUI26 had not added it. Where the stage is `shut` and staff chose `keep`, the gate asks `workspace_end(tenant).cancelled`; true is offline with the why `closed`, false leaves the choice. The answer is kept 20 s, as the choice is, for `open` and `live`; an error is an error and is not kept. Five new cases in `packages/server/test/sites/unpaid.test.ts` (seven with one for each choice); without the question four of them are red.
4. **`packages/db/src/platform-api.ts`, in the merge commit:** main built it anew (`apiOver`, `platformApiIn`). Our limits stand in `platformApi`'s `send` and `alone`. Inside an open transaction (`platformApiIn`) `tenant_runtime` does not note a tenant's database.
5. **`docs/DECISIONS.md`: two old merge lines of ours (29 and 31 December) are change records now.** Main has merge lines with the same parents, and a hash can be a parent once. Done as at merge 4 and as main's own tracks did it; hashes and review unchanged.

## The six points

1. **Names of websites and migration 2090: no migration of ours is needed.** 2090 keeps a name by a keyed hash and asks no table of names, so it holds for a third kind as it stands. Websites call main's `requestDomainOn`, `verifyDomainOn` and `removeDomainOn`; no rule is copied. The `record` of `hostname_proof` reaches the caller of `siteDomains.request`. `list` and `remove` need `core` and `customize`, `request` and `verify` need `sites.domains`. The job passes main's time budget on to websites' names (`DomainRules` has a third, optional argument). New: `packages/server/test/sites/names-change-hands.test.ts`. Two old cases expected a returned name to be free for the next company at once; they expect main's rule now.
2. **The company that cancelled:** above. `THREAT_MODEL.md` (WS-7 and "What remains"), `RUNBOOK.md` and the help text of the setting say so.
3. **Limits:** above. Nothing else new in `packages/db/src` goes round them: `queue-figures.ts` uses the shared pools; `create`, `versions`, `hosts/*`, `registry-write` and `migrate-targets` are commands of the operator. No new platform function gets an array or an object as a parameter.
4. **Deletion and restore:** our seven tables and `platform.site_domains` are in every list (kinds of tables, export columns, `PLATFORM_TABLES`, `RESTORE_OUTSIDE`, the deletion, the isolation world). `purge_tenant_batch` as `erp_admin` is refused for all seven tables of a tenant in use (`not_closed_for_deletion`) and empties `site_flags` and `site_approvals` once the tenant is closed for deletion: new case in `packages/db/test/sites-tables.test.ts`.
5. **Variables:** the websites' server refuses main's two new secrets, `HOSTNAME_HASH_KEY` and `DATABASE_DISPATCH_SECRET_KEYS`. `tools/dev` and `deploy-config.mjs` know the portal app and the websites; no port is used twice.
6. **Checks:** `deploy-build` (above), `frozen` (above) and `env-example` (a variable named in our new test) were red and are green. No check was changed.

## Migrations

- No function, table, trigger, policy or index is defined by both sides (the statements of main's 45 files name 119 of them, those of ours 38).
- A new database took all 363 files; another took our 318 first and then main's 45. `pg_dump -s` of both: no difference in 50,912 lines. Both are dropped.

## Conflicts (46 files)

- Main's entries, then ours, in the lists and documents. `FABLE_OWED.md`: main's moves kept, our lines beside them. Run files of `autobuild` are ours; `ab.mjs validate`: valid. `ab.mjs` and `archive` equal main's.
- `kpi.json`: joined, each KPI with its newest reading. `count-baseline.json`: joined test by test, 176,416 tests, 92 skipped, 3,940 files; new files of this commit are not in it.
- Made by their commands: `ar-XB.json`, `contract-frozen.json`.
- `tenant-tables.test.ts`: 72 restore, 88 keep in all, eleven transient, eight guard.
- `suites.json`: `test:e2e` 297, main's 296 and one. `--list` names 326 tests; the only one that is ours is `e2e/sites.spec.ts`.

## By script, on the merge commit

- The 4,420 files only main changed equal main's, except `packages/server/test/assistant/support.ts`: main moved `idsOf` there, and our line for `siteVersionSha` went with it. The 326 only we changed equal ours.
- In the 90 files both changed no added line is missing except joined or reworded ones: a sentence of `.env.example`, `lib.mjs`, `testing.ts` and `billing/support.ts`, the joined functions of `platform-api.ts`, titles and counts of three tests, our older K1 reading, `minPassed`, the hash of `tenancy.md`, a comma.
- No file of TWS7 or TWS18 was changed by hand. No exported signature of `sites/*.ts` or `apps/site/server` changed.

## What was run

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 0 | |
| drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate` | 0, 0, 0 | 45 files to the development database; the test databases were migrated by the test run |
| `verify.mjs --only typecheck`, before the merge commit and on the final code | 0, 0 | 66 tasks |
| `verify.mjs --only lint` | 0 | |
| `verify.mjs --only check` | **1**, then 0 | red first: point 6 |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | 54 frozen files; 0 exceptions |
| `packages/db`, `api-contract`, `config`, `module-registry`, `i18n` | 0 | 9,285 passed, 1 skipped |
| `packages/server-admin`, `apps/site`, `apps/admin`, `tools/checks`, `tools/test`, `tools/dev`, `tools/accept` | 0 | 8,073 passed, 4 skipped |
| `packages/server/test/` `sites`, `isolation`, `isolation-jobs`, `images`, `tenant-payments`, `billing-stage`, `assistant`, `settings-module`, `procedures`, `domains`, `auth` | 0 | 12,701 passed |

The last two ran side by side.

Not run: the browser suites, every `kpi:` command, `*.slow.test.ts`, `*.replica.test.ts`, and the test folders not named above.

Deviations: the notes of the chain session in `autobuild/handoff/TWS1/HANDOVER.md` go with this commit, as it asked; `packages/server/test/domains` and `auth` were run beside the named folders, because of the first point above. Skipped: none.
