# TS6ES10 · The command `pnpm db:restored-copy`

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

An operator makes, runs, lists and expires restored copies and copies records back from a terminal (Q30.82, Q30.84, Q30.85;
design 4.5). The work is done by the functions of TS6ES04 and TS6ES07 to TS6ES09, which **this step does not change**.

```
pnpm db:restored-copy create --tenant <id> --at <ISO time> --reason <text> --staff <email> [--urls-stdin]
pnpm db:restored-copy run [--id <copy id>] [--urls-stdin]
pnpm db:restored-copy copy-back --copy <id> --type <typeId> (--ids <a,b,…> | --deleted | --changed) --staff <email>
pnpm db:restored-copy expire [--tenant <id>]
pnpm db:restored-copy list [--tenant <id>]                         all: [--target <t>]
```

- `create` writes the request (`requestCopy`) and runs it to the end; `copy-back` writes the request and runs it. `run` without
  `--id` takes every copy that is requested or stopped, oldest first, then every open copy-back request; one that fails
  does not stop the others; exit 1 when one did. So `run` is also what an operator starts for the requests staff made.
- `--staff`: the member exists, is active and holds `databases.restored_copies` (`findStaffByEmail`, `tableRolePermissions`, as
  tools/tenant-restore/cli.ts does); the staff audit row is written as the procedure writes it, with `via: 'command'`.
- `--urls-stdin`, only for a tenant whose database is on host `postgres` (else refused): two lines on standard input, the URL
  of the instance the operator restored to the moment (role `erp_migrator`), and the owner's URL of an empty database for
  the copy on another server. The same host and port for both is refused unless loopback: making the copy sets new role
  passwords on its server. A URL among the arguments is refused with a fixed sentence that does not repeat it. A run that
  was stopped needs both again.
- The environment is `registryEnv` (track TS6B) of `--target` with `TENANT_TX_LIMIT_MS=0` for this process, like `rebuildEnv`.
- Output: one line per state with ids and counts; `create` ends with the report's counts per type (type id, changed, deleted,
  created, "more ids than the report lists" when truncated) and the day it expires; `copy-back` with the counts per outcome
  and a line per refused id with its codes; `list` one line per copy. Errors: one line `db:restored-copy: <code>`, and what
  to do for `source_unavailable`, `needs_source_url`, `no_secret_keys`, `no_host_key`, `copy_open`, `at_too_old`. Interrupting (SIGINT, SIGTERM) stops
  between batches, closes the past and says "run it again to go on".
- An unknown, repeated or missing option prints the usage and exits 1.

## Read

- tools/tenant-restore/cli.ts (the pattern, staff check and audit) and tools/tenant-restore/test/cli.test.ts lines 1 to 90
- tools/db/create.mjs (reading a URL from standard input, refusing one in the arguments), tools/db/move.mjs (its `--watch`
  loop and signals), packages/db/src/migrate-targets.ts (`registryEnv`)
- tools/db/restored-copy/{run,copy-back,expire,rows}.ts (exports), tools/db/test/restored-copy/kit.ts

## Owns

- tools/db/restored-copy/cli.ts; package.json: `"db:restored-copy": "tsx tools/db/restored-copy/cli.ts"`;
  tools/db/test/restored-copy/{cli.test.ts,cli.slow.test.ts} (new)

## Do not change

- tools/db/restored-copy/{run,copy-back,expire,rows}.ts, packages/** (the gate puts them back for the builder; the
  reviewer may repair them, with a case each)

## Done when

- `node autobuild/steps/ts6e-checks.mjs tests tools/db/test/restored-copy/cli.test.ts:12
  tools/db/test/restored-copy/cli.slow.test.ts:8` prints ok, in process with a captured output. Ordinary file: every parsing
  rule and refusal without a database. Slow file: `create`, `list`, `copy-back` and `expire` in one life on host `local`; two
  requests made by the procedures and one `run`; a staff member without the permission; host `postgres` with two loopback
  databases on standard input; a signal during the copying, then `run`; every captured line searched for the URLs,
  passwords, the reason and marker values used
- `node autobuild/steps/ts6e-checks.mjs leftovers` prints ok; `pnpm db:restored-copy` alone prints the usage and exits 1
- the report has `Plan changes needed:` with what TS6ES11a to TS6ES13 must know, or "none"
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Any repair below the command line. A defect there that a case shows goes under `Findings:` with that case as code, not
  into the test file: the reviewer adds and repairs it. If a case this brief demands cannot pass because of it, report
  `STATUS: BLOCKED` with the function and the case: the step is then replanned on a stronger model. Documents (TS6ES13).
  Nothing asks on the terminal. Rule 14: `node:util` `parseArgs`, no package.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A new test file that creates or migrates a database, or copies one, is named `*.slow.test.ts`, so `pnpm verify` stays
  under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>` (without the variable vitest leaves it out without a
  word). The gate runs every named file and fails when one did not run. A case there may take up to 60 s; share one copy
  or database per file where no case changes it. The report has one line `Slow files: <file> <seconds> s` per slow file.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.

## For the reviewer

Repair what the builder listed under `Findings:` as well, in the file where the defect is, with its case; the gate then also
runs the slow tests of the run, the copy-back and the expiry.
