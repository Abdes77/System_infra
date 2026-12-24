STATUS: DONE

The audit found defects in items 1 to 4 and 6. Each is fixed with a test or, where it stays, has a line in `docs/DECISIONS.md`. KSB5 is 0: no command prints a URL or a password, on refused addresses and on a real pair.

Verify: exit 0 in 688 s

(One full `pnpm verify` after `prune-test-tenants.mjs --all`; output in `.tmp/verify.log`: 962 files, 33,873 tests passed. Nothing but this report and `autobuild/kpi.json`, which the rehearsal rewrites, changed after it.)

## Done when

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0, 0, 0.
- `pnpm test tools/standby tools/seed`: 18 files, 318 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test`: 23 files, 353 tests passed. Afterwards `.tmp/standby` is empty and `pgrep -fa '[.]tmp/standby/'` prints nothing.
- `pnpm rehearse:standby --gate`: exit 0; KSB1 0 s, KSB2 0.6 s, KSB3 0.2 s, no acknowledged write lost.
- `docs/THREAT_MODEL.md` has the section "Standby copy and switch-over (track TS7A)". `docs/DECISIONS.md` has 15 new lines. `git diff --numstat HEAD -- docs`: 15 and 30 added, 0 removed.
- `Plan changes needed:` is below.

## What the audit found and fixed

The first five matter most.

1. **The fence cannot work on a database `erp_migrator` does not own (item 1).** PostgreSQL then ignores the revoke of `CONNECT`. `docs/HUMAN_TODO.md` 3.1 says that at Neon the project's owner role owns the database, so this is the planned production layout. The fence failed closed, but a disaster switch would have been the first to find out. `standby:check` now names it on both sides, so `standby:init` and a planned switch stop on it.
2. **A wrong `STANDBY_SOURCE_URLS` was not noticed (item 4).** Two swapped entries would fill a standby with another database's tenants and still read `streaming`. `standby:init` now copies nothing until the slot is seen in the primary's own database. A planned switch checks the source before it starts and before the final beat.
3. **A forgotten watcher could fake the final beat (items 3 and 4).** With the variables of before a switch it went on beating on the old primary, now the standby. The switch back could then open before the last rows arrived. `erp_replicator` may no longer beat on a standby.
4. **A planned switch did not look for tables that are not copied (item 2).** The pair streams all the same, and their rows would be missing after the switch. It now refuses, also when the standby lacks a migration; a disaster report names the tables.
5. **`standby:migrate` would have migrated a live database of role `none` (item 4).** It now refuses one that holds a tenant.
6. **A connection the fence missed (item 3).** One that passed the server's check just before the revoke could write past the final beat. The final beat now ends such connections first.
7. **The opening trusted its grant (item 4).** It is now rolled back when the application roles still cannot connect.
8. **The publication kept tables that are not on the list (item 2).** `standby:init` takes them out.
9. **Secrets (item 6, KSB5).**
   - Messages that cut a pasted value at 20 or 40 characters showed the start of a password; `standby:check` also printed the start of a pasted URL. Values are no longer repeated.
   - `pnpm seed` and the rehearsal printed raw errors, which for an invalid URL include the whole URL.
   - `pnpm seed --urls-from-env` accepted a local URL with `?host=<elsewhere>`, which the driver follows.
   - A `SWITCH_` value that connects as `erp_replicator`, `erp_migrator` or `erp_backup` was accepted for a hosting project.
   - The build of the Vercel fallback ran with every secret of the operator's shell.
   - `COPY . .` of the watcher's image could take in `.env` from a working copy; `tools/standby/Dockerfile.dockerignore` keeps it out.

How far these were shown: for 2, 3, 5, 6 and 7 the new slow test fails when the fix is taken out, and thirteen KSB5 cases fail without the fix for cut values. The consequences in 2 (rows of another database) and 3 (a switch that opens too early) come from reading the code; I did not reproduce them.

## Settled without a change

Each has its DECISIONS line: `pg_monitor` stays required; `STANDBY_SKIP` is right; the cleanup reads both roles before it fences; `erp_migrator` keeps its access to a fenced database. **Restored nightly copy (item 5):** its role must be `none`, set by one statement before the application uses it.

**One leak no command can prevent:** when `create subscription` fails, PostgreSQL writes the statement with the password to the log of the standby's host. I tried it with an address that refuses. It is in the threat model with what to do.

## For the reviewer

- New slow tests: `order.slow.test.ts` (items 1 to 5 on one pair) and `no-leak.slow.test.ts`.
- `skipNotSetUp: true`: a primary, another pair's standby, a standby after `detach` and a cleaned old primary are each refused and unchanged.
- No assertion of an earlier test was changed or removed.

## Times

- `no-leak.test.ts`: 0.26 s, 87 tests (from `.tmp/verify/vitest.json`). All fast standby, seed and rehearsal test files together take 4.9 s; this step adds well under 1 s of it (estimate).
- Slow folder: 41 s wall time (42 s in TS7AS11a). Rehearsal: 57.5 s.

## Deviations

- **`no-leak.test.ts`** also searches for the start of the marker, not only the whole of it.
- **Outside "Owns":** none. `tools/standby/Dockerfile.dockerignore` is a new file inside it.
- **`tools/backup`** has the same cut of an unknown option at 20 characters and was left, being outside this step.

Rule 14: no search was made; this is platform-specific code. Nothing was copied.

Skipped: none.

UI deferred: none.

Plan changes needed:
- **TS7AS12:** its brief names the slow folder at 23 to 28 s; it now takes about 41 s. The suite's method (1.5 times a fresh measurement) needs no change. `kpi.json` was rewritten by this step's rehearsal.
- **TS7AS13, `docs/HUMAN_TODO.md`:** the line about `erp_replicator` must also ask for `ALTER DATABASE <name> OWNER TO erp_migrator` on the primary and on the standby, as the host's admin role. Whether Neon allows it is not checked.
- **TS7AS13, `docs/RUNBOOK.md`:**
  - Set up: `standby:check` names a missing ownership. After a failed `standby:init`, the log of the standby's host may hold the password of `erp_replicator`. After a wrong source, correct it and run `standby:init --rebuild`.
  - Restored nightly copy: the statement in the DECISIONS line "item 5", run as `erp_migrator` before the application is pointed at the copy.
  - Planned switch: no migration or online step may run during it. A refusal that names tables or migrations is mended with `pnpm standby:migrate`.
  - After any switch: give the watcher the swapped variables. An old one logs `standby.beat_failed`.
  - A switch that was given up: delete its state file (from TS7AS11a).
  - Migrations: a new column with `default now()`, `gen_random_uuid()` or an identity needs the form in the TS7AS04b review line.
