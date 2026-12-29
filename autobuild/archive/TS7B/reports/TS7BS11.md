STATUS: DONE

# TS7BS11 · `pnpm regions:set`: open and close a region for new tenants

- `tools/regions/set.mjs` (new): `pnpm regions:set --id <id> --open true|false [--target <t>]` and `--list [--target <t>]`. Exports `main(argv, io, env)`, `parseRegionsArgs`, `setRegionOpen`, `listRegions`, `formatRegionList`, `formatChange`, `RegionsError`.
- `tools/regions/test/set.test.ts` (new, 35 tests); `package.json` (script `regions:set`); `docs/DECISIONS.md` (4 lines `- TS7BS11: `).
- No region was opened anywhere but in the test's own scratch database. Nothing was run against a hosted database.

Verify: exit 0 in 1408 s

## Done when

1. `pnpm verify`: one full run in the background on the final code: "Test Files 1627 passed | 26 skipped", "Tests 66401 passed | 48 skipped", `verify: ok in 1407.9 s`.
2. `pnpm test tools/regions/test/set.test.ts`: exit 0, 35 passed, three runs in a row. Covered:
   - Refusals to open: no database, one closed to new tenants, draining, preparing, `dedicated`, `restore`, a database of `ca` only, and a database being closed in another open transaction (the command waits for it, then refuses).
   - Other refusals: unknown id, `ca`, closing `eu`, and every unknown, repeated or missing option.
   - Open, open again, close, close again, and the list; `platform_api.regions_open()` as the client's role follows each change.
   - The last case searches everything the in-process runs printed: no `://`, no password.
3. `pnpm regions:set` without options: prints `regions:set: usage: pnpm regions:set --id <id> --open true|false [--target <t>] | --list [--target <t>]`, exit 1 (also a child-process test).
4. `pnpm test tools/db/databases.test.ts`: exit 0, 18 passed, file unchanged.

Also run: `pnpm regions:set --list --target dev`, exit 0: `eu` open with `main`, `ca` and `na` closed without a database.

Flaky: none

Deviations:
1. `--open true` on a region that is open already but has no accepting database left is refused (exit 1) with "(it is open already, so every signup there fails)", not answered "already open". The region stays open.
2. The platform URL is read by its two names, not through `loadDbEnv`, which also demands the URL of tenant database `main`. The tests run with the platform URL alone.
3. An argument that holds `://` is refused before it is read.

For the reviewer ("a way to open a region in which the next paid signup would end in NO_DATABASE?"):
- Not through this command: it checks the condition of rule 3 of `platform.tenants_place` under a `for share` lock held until the commit.
- Still possible afterwards: `pnpm db:databases set --id <last one> --accepts-new false` (or `--state draining`) does not look at open regions, so it can leave an open region without a database. `tools/db/databases.mjs` is closed to this step. `pnpm regions:set --list` shows it as `open=yes ... accepting_databases=-`.
- Not checked: whether the client's sealed credential of that database exists. A signup there would then fail on the connection, not with `NO_DATABASE`.

Rule 14: no search, as the brief says; it reuses `commandEnv`, `connect`, `passwordsOf`, `scrubUrlText` and `node:util` `parseArgs`.

Skipped: none

For docs: RUNBOOK, a section with the exact title "Open the North American region" (the command's output points to it; it does not exist yet): create the database, open it with `pnpm db:databases set`, make the points `regions:set` prints true, then `pnpm regions:set --id na --open true`; check with `pnpm regions:set --list`. RUNBOOK and HOWTO ("Placement"): close the region with `pnpm regions:set --id <id> --open false` before its last accepting shared database is closed or drained, else signups there fail with `NO_DATABASE`. ARCHITECTURE: `pnpm regions:set` is the operator's way to change `platform.regions.open`, as the migrator, with the platform URL only.
For HUMAN_TODO: none (the row "The North American hosting project" of design part 31 section 8 already names the command)
For THREAT_MODEL: none
