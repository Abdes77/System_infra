# TLFCS13 · The command: import, only when new, and clean

## Outcome

One command that a person or the monthly workflow runs: it imports a release, does nothing when there is nothing new, removes the files of releases nobody can go back to, and says clearly what was left out.

## Read

- tools/finder/{import,lock,store}.mjs, tools/finder/test/database.ts, `latestRelease` in tools/finder/release.mjs; packages/db/migrations/platform/3900_finder_catalogues.sql, the function `finder_catalogue_clean`
- tools/fx/load.ts (arguments, `commandEnv`, `loadDbEnv('migrator')`, exit codes) and packages/db/src/env.ts lines 45 to 75 (**it throws when no tenant database address is set**, also for a program that needs only the platform's)

## Contract

`package.json`: `"finder:import": "node --max-old-space-size=3072 --import tsx tools/finder/places-import.mjs"` (the heap TLFCS10 and TLFCS12 count on; Node's own default depends on the machine). Usage, word for word (TLFCS16 writes the workflow and the owner's lines from it):

```
pnpm finder:import --release <r | latest> [--countries SE,FI,...] [--if-new] [--source <folder>] [--report <file>] [--dry-run] [--target <local set>]
pnpm finder:import --clean [--dry-run] [--target <local set>]
```

- `--if-new`: when the release is already `ready`, `active` or `old`, one line that says so, exit 0, nothing written, no lock taken. `importing` or unknown: the import runs. Without it, `ready` is imported again and `active` or `old` with files is refused (exit 1).
- `--countries` for some countries is allowed: the run ends with exit 0 and the line `importing: <cc>, … missing; not ready` (TLFCS12 decides that).
- `--clean` holds the same lock as the import for its whole run, so that no import can find files that are being removed. For each release that `finder_catalogue_clean` answers true for: mark first, then remove the files. A crash between the two is finished by the next run, because a marked release is answered true again. It prints release and number of files.
- The lock is taken by somebody: the line `another import or clean is running`, exit 1, nothing written.
- The report, printed and with `--report` written as Markdown: per country rows, kept, dropped by reason, unknown datasets by name, categories not mapped, files uploaded and skipped. An unknown dataset or a country that did not finish is a line that begins `ATTENTION:`.
- `--dry-run` reads and counts, or says what it would remove; it writes nothing anywhere, takes no lock and opens no store for writing.
- Exit 0 done, 1 refused or failed, 2 usage. Nothing asks a question. No address, key or bucket name is printed. The database: `loadDbEnv('migrator', commandEnv(target, env))`, `connect` (direct address).

## Owns

- tools/finder/{places-import,clean}.mjs, tools/finder/test/{command,clean}.test.ts; package.json, the one script line

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that commits a row in `platform.finder_catalogues` or
  `platform.finder_changes` there holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) for that one case,
  at most 1 second; better is a transaction that is rolled back. Tests of the import use a database of their own.
- Test limits are vitest's own: 5 s a case, 10 s a hook. Everything runs two to three times slower in a full verify, so plan for
  at most 2 s; only the creation of a database may set its hook's timeout (180 s, as `tools/perf/test/resplit.test.ts` does).
- Decisions: lines `- <step id>: ...` at the end of the section `## Final build, track TLFC` of docs/DECISIONS.md. The section is
  there and holds what was settled while planning: read it, do not repeat it. No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- Consumes TLFCS05 (`clean`), TLFCS10, TLFCS11, TLFCS12. TLFCS16 calls the command in the workflow, TLFCS17 uses `runImport`.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test tools/finder`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS13 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS13.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS13.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- `--if-new` has a case for each state (unknown, `importing`, `ready`, `active`, `old`, cleaned), each comparing the row and the files before and after
- clean beside import, both orders: one of them ends with exit 1 and has done nothing; after a crash between mark and removal, at each file removed, the next `--clean` finishes
- `--clean` keeps the active release and the one before it, removes older ones, and `ready` and `importing` ones older than the active; a marked release cannot be activated
- the command runs with **exactly the variables of the workflow** (`MIGRATOR_PLATFORM_DATABASE_URL`, `MIGRATOR_TENANT_DATABASE_URL` with the same value, `FINDER_S3_*`, `APP_ENV=production`; the client is a recording one), and without the tenant one it ends 1 with a line that names it
- usage errors exit 2; `--dry-run` writes nothing; the report's sums are those of `runImport`; `latest` takes the newest of a stored list
- the tests call the command's function in process; at most one case starts a real process
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for a way `--clean` or `--if-new` harms the release in use or the one before it, for a run that ends 0 without having done what it says, and for an address or key in the output.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- The workflow and the owner's lines (TLFCS16), activating (TLFCS15).
