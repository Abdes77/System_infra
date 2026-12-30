VERDICT: APPROVED
Independent review: Opus, high; the reviewer did not see the work

Change: 89a3eb3e1, read and run in the trial merge a70496ee6 (89a3eb3e1 + main 3ba862cac). Nothing was changed.

## Findings

No MUST.

- SHOULD 1, `tools/backup/databases.mjs:153` (inside the `try` of `readRegistry`, caught at :162-165): a failure to load tsx or the module is thrown as `RegistryUnreadable` (code `PLATFORM_UNREADABLE`), text "the platform database could not be read: Cannot find package 'tsx/esm/api' imported from <url>". The cause is in the text, but the lead is wrong: the platform was never asked.
  `restore.mjs:465` acts on that code: it treats the platform as lost and goes on without the source list. Reproduced with a healthy platform, tsx blocked, and `--to` the empty database that BACKUP_DATABASE_URL_MAIN names: "sources could not be checked", restored, exit 0. With tsx the same command is refused (TARGET_IS_SOURCE, exit 1). Before this change the platform was still read without tsx, and addresses from variables were known.
  Not a MUST: a target that holds tables is still refused (shown), the platform address is still compared, the restore says what it skipped, and the documented image has tsx. Going on is also right when a restore is urgent. Fix: load the module in its own `try` and say "the registry reader could not be loaded (is tsx installed?): ..."; decide deliberately whether restore goes on for it; add a test.
- SHOULD 2, `docs/DECISIONS.md:11324` (TS6CS12: "the daily look opens no credential and loads no TypeScript") is now false: `backup:verify --registry` loads tsx and the module and fails without them (shown). The new line 11350 says "always needs tsx" but does not name the line it replaces. Add "replaces the last half of the TS6CS12 line on `addresses: false`".
- NOTE 1: commit 89a3eb3e1 does not work alone: `packages/db/src/json-types.ts` is on main only, so the registry form fails until main is merged in. Push it only together with that merge.
- NOTE 2: the correction line's figures hold for every reading reachable from this commit. The branch `claude/final-build-ts7e` (6823a26a7, 24 December, 23:36-23:47) has slower ones: `logs:slow` 19.1 s (21 s is 1.10 times, the line says 1.31) and `rehearse:recovery` 39.8 s (1.26 times, the line says 1.34). `logs:slow` therefore belongs with the too tight ones when the keeper's table is made.
- NOTE 3: the commit also edits two older lines of DECISIONS.md (added words only, no figure); the rule is new lines at the end. They are this track's own unmerged lines, and the added words make them more accurate.

## The five checks

1. Behaviour. The old databases.mjs and the new one were run side by side with plain node.
   - Same answer or error text, character for character, in 13 cases: all well, names only, wrong password, closed port, unknown database, missing table, password with an unencoded `/`, unknown host, bad port, bad percent escape, no key ring, list form, malformed list. They differ only when tsx or the module is blocked (SHOULD 1).
   - Options are the same plus `types`; the query has no JSON column or parameter. Seen in pg_stat_activity: `erp-backup` while reading, 0 sessions after the read with the process still alive, both versions; the process exits by itself.
   - No password, sealed value, key or address in the error texts, nor in the output of run, verify --registry and restore, also with tsx or the module blocked (file paths become `<url>`). `verify` without `--registry` was covered by the test folder only.
2. tsx is a devDependency, as `postgres` itself is (package.json:165,168). The Dockerfile installs with `pnpm install --frozen-lockfile`, without `--prod`, and copies the whole repository; backup.yml runs that image for all three tasks. RUNBOOK and HUMAN_TODO TS6C-1 use the same job; no workflow runs the copy tools. No documented setup breaks. The daily look is the one task that newly needs tsx; it uses the same image.
3. The test bites. Pattern that matches nothing: red at registry.test.ts:297. Hook not registered: red at :297. List form calling `loadTypeScript`: red at :294. Static `.ts` import in databases.mjs, which Node 22.24 would load by itself: red at :294. Each undone, `git status` clean. Reading stderr is right: the error now rejects `backupSources` instead of standing in an entry printed on stdout.
4. `pnpm test tools/backup`: 12 files, 114 tests passed. `node tools/checks/json-types.mjs`: ok, 43 files of 2385 read. `git diff HEAD^2 HEAD -- tools/checks` is empty: no exemption added.
5. DECISIONS.md. The limits equal tools/accept/suites.json (50, 35, 503, 75, 436, 21, 50). The slowest passing times in the git history of docs/acceptance/suites.json are those named (46.9, 31.9, 470.1, 68.1, 396.3, 16, 37.2) and the ratios are right. Three limits are above main's (490, 70, 430), as said. 17 limits differ from main; the three own suites need 35 + 30 + 20 = 85 s. The registry line agrees with the code (but see SHOULD 2).

## Also run

- `node tools/checks/run.mjs`: check ok, all checks and the selftest. `biome check tools/backup`: clean. `tsc` on registry-connection.ts: no error.
- Real commands against two scratch databases: run, verify --registry, restore. The databases and the copies are deleted.

## Not checked

- `pnpm verify` as a whole, `accept:run`, building the Docker image, AWS, an S3 store.
- The content of orders 463 and 545 of the board.
- The older figures in the two edited DECISIONS lines (core 12,599 s); only the total of 15,754 s was added up.
- The other files of the trial merge.

## Second look

VERDICT: APPROVED (repair of SHOULD 1 and 2, commit 940b04131; its tools/backup is identical to the tree that was run)

No MUST, no SHOULD.

1. My reproduction (healthy platform, tsx blocked, `--to` the empty database of BACKUP_DATABASE_URL_MAIN): exit 1, "the registry form needs tsx, which could not load registry-connection.ts: ...", target still 0 tables. The same with only the JSON types module blocked.
2. Platform really unreachable (closed port), tsx there: "sources could not be checked", copy restored, 95 tables, exit 0.
   With the platform down and tsx blocked as well it now stops, exit 1. The way out named in the text works: with BACKUP_DATABASES as a list the restore needs no tsx and checks its sources (shown: a source as target is refused).
3. run, verify, verify --registry and restore with tsx or the module blocked: exit 1 each; no password, key, sealed value or address in the whole output.
4. The changed DECISIONS sentences are true: the daily look opens no credential but loads TypeScript, and the line it points to is the track's last; run, look and restore stop with the reason; the TS7E readings are 19.1 and 39.8 s (1.10 and 1.26 times).
5. The new test case bites: with `RegistryUnreadable` thrown in place of `BackupError` it is red (registry.test.ts:313, exit 0 instead of 1). Undone; the diff has the same checksum as before.

- NOTE 4, `tools/backup/databases.mjs:155`: the hint "or give BACKUP_DATABASES as a list" does not help `backup:verify --registry`, which always takes the registry form (verify.mjs, `verifyRegistry`). Only "install the packages" helps there.
- NOTE 5: the copy of this report in 940b04131 (autobuild/archive/TS6C/reports/) has no "Second look" yet.

Ran: `pnpm test tools/backup` 12 files, 114 tests passed; json-types ok; biome clean. Not run: `pnpm verify`, `accept:run`. The scratch databases are dropped.
