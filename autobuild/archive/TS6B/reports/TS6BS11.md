STATUS: DONE

The command `pnpm db:create` is built: `tools/db/create.mjs` (new), `tools/db/create.test.ts` (11 tests), `tools/db/create.slow.test.ts` (12 tests), the script in `package.json`, three lines in `docs/DECISIONS.md`.

Done when:

1. `pnpm verify` exits 0 (run to its end in the background, output in `.tmp/ts6bs11-verify.log`, `NEON_API_KEY` unset).

Verify: exit 0 in 1940 s

2. `node autobuild/steps/ts6b-checks.mjs tests tools/db/create.test.ts:9 tools/db/create.slow.test.ts:12`
   -> `ts6b tests: ok, 23 test(s) of 2 file(s) passed, none skipped`

3. `pnpm db:create` without options exits 1:
   `db:create: usage: pnpm db:create --id <id> --kind dedicated|shared --region <region> --host neon|postgres|local [--owner-url-stdin] [--note <text>] [--target <t>] | --remove <id> --confirm <id> [--target <t>]`
   KDB4 times, from `ERP_SLOW_TESTS=1 pnpm test tools/db/create.slow.test.ts --disableConsoleIntercept` (the default reporter here does not show the log of a passing test):
   `KDB4 local 1.9`
   `KDB4 neon 3.0`

Existing code used: `createDatabase` and `removeDatabase` (packages/db/src/create.ts), `readStdin` (tools/db/databases.mjs), `registryEnv`, `URL_CREDENTIALS` and `scrubUrlText`, `node:util` `parseArgs`; test helpers `openScene`, `holdMulti`, `newRing`. Nothing generic to search for; no dependency added.

Deviations:
- "run the same command again to continue" is added to the one line of exit 1 only after the stage `registered` was reached, and not for a removal (docs/DECISIONS.md).
- `STANDBY_URLS`, `APP_ENV` and `VERCEL_ENV` of the caller are handed to `createDatabase` beside the variables of `registryEnv`; without it `--target` would hide a configured standby (docs/DECISIONS.md).
- The reason in the line of a skipped `erp_backup` is derived in the command, because `createDatabase` answers role names only: it wraps `hostFor` to see whether the owner's server is loopback, and a resumed `postgres` run reads the stored host from the registry (docs/DECISIONS.md).
- A missing owner URL gets "; give --owner-url-stdin and pipe the URL in" after the sentence of the host adapter; an empty standard input is refused by the command.
- No change to the stages or the removal; no defect in them showed.

Skipped: none. Nothing was run against a hosted database; Neon is the stand-in.

UI deferred: none (a command-line tool).
