STATUS: DONE

Done when:
- `pnpm verify`: exit 0 ("verify: ok in 673.1 s"; 913 test files passed, 32683 tests).
- `pnpm test tools/db/databases.test.ts packages/db/test/registry`: 8 files, 96 tests passed (4.2 s). The two new files: tools/db/databases.test.ts 18 tests, packages/db/test/registry/no-leak.test.ts 12 tests.
- `pnpm db:databases list --target test`: exit 0, prints the `main` line (`main kind=shared host=postgres region=eu state=active accepting=yes max_tenants=2000 max_bytes=1099511627776 credentials=-`), no URL.
- `node autobuild/steps/ts6a-checks.mjs nosecret`: `ts6a-checks nosecret: ok`.

Wall time of the new files (single run, including scratch database copy): databases.test.ts about 3.2 s (child process: 3 spawns, one each for add, list, set-credential), no-leak.test.ts about 2.9 s (one child process); in the `pnpm verify` run their test time was 0.9 s and 0.5 s.

What was built:
- tools/db/databases.mjs (+ package.json script `db:databases`): list, add (state preparing, accepts_new false), set (gate for `--state active` and `--accepts-new true` through `readDatabaseIdentity`, environment URL else sealed migrator credential; DATABASE_IN_USE as a plain sentence), set-credential (URL from standard input only, `postgres(ql)://` with user `erp_<role>`, sealed with `sealSecret`/`credentialAad`), reseal (one transaction, all or nothing, counts per old key id). Exported functions for TS6B/TS6AS09. Uses `node:util` `parseArgs`, `connect`, `loadDbEnv`/`commandEnv`/`targetFromArgs`, `scrubUrlText` (no new scrubbing copy), `seal.ts`.
- Tests as in the brief; each file uses its own scratch platform database (copy of the scratch template), never the shared one.
- docs/DECISIONS.md: five TS6AS08 lines.

Review check done: I planted a leak (the refused-user sentence of `checkCredentialUrl` also printed the URL text); no-leak.test.ts failed on it (2 tests, "forbidden text", "a database URL with a user"), and I reverted it (file diff restored from a backup copy before the final format run).

Deviations:
- The functions are in tools/db/databases.mjs itself (as storage.mjs), not a separate module; recorded in DECISIONS.
- `main(argv, io, env)` takes `io = { stdin, stdout, stderr }` with `write(text)` objects, as the brief's no-leak description says; `env` is a third optional argument. Keys always come from the process environment, also with `--target`.
- No search for packages (rule 14: brief says parseArgs only); nothing copied, so no THIRD_PARTY.md row.
- UI: none built (no screen in this step), so nothing for autobuild/UI_DEFERRED.md.

Skipped: none (no live check needed; all against the local database).
