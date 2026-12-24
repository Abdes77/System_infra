# Review of TS7BS11 · `pnpm regions:set`

No changes needed.

## What was checked

- **The brief's question: can this command open a region whose next paid signup ends in `NO_DATABASE`?** No.
  - The gate has the four conditions of rule 3 of `platform.tenants_place` (3002): kind `shared`, state `active`, `accepts_new`, the same region. No later migration replaces that function, and it does not read `max_tenants` or `max_bytes`, as the new DECISIONS line says.
  - `provision_tenant` (3111) places by the signup's region, so a database of `ca` rightly does not count for `na`.
  - The row is read `for share`, held to the commit. That conflicts with the lock of the update in `pnpm db:databases set`; after a wait the conditions are read again, and the next database is tried.
- **Command line and output**: tried by hand: a trailing `--`, `--open=`, `--open=TRUE`, `--list=true`, `--id __proto__`, an empty and an unknown `--target`, a malformed escape in the password, a wrong password, an environment with a dispatch URL only. Each gave one line and exit 1, without a URL or password. An unknown `--target` is repeated in the error; that is the shared text of `commandEnv`, the same as in `pnpm db:databases`.
- **Reuse**: `commandEnv`, `connect`, `passwordsOf` and `scrubUrlText` are reused. `platformUrlFrom` is no needless copy: `loadDbEnv` and `platformUrlOf` both demand the URL of `main`, and the brief wants the platform URL to be enough.
- **Deviation 1** (`--open true` is refused on an open region without an accepting database): agrees with the brief's refusal and is recorded in DECISIONS.
- **Tests**: I broke `set.mjs` in three ways, one at a time, and restored it. Without `for share`, 2 cases failed (the second only because the timed-out case left its transaction open); without `accepts_new`, 3 failed; without the kind, 2 failed.
- **Scope**: only the owned files changed; `tools/db/databases.mjs` and `packages/db/src/hosts/**` are untouched. No frozen contract file changed, no file was copied, so `THIRD_PARTY.md` needs no row.

## Commands run

- `pnpm test tools/regions/test/set.test.ts`: 35 passed, seven runs of the unchanged code
- `pnpm test tools/db/databases.test.ts`: 18 passed, file unchanged
- `pnpm regions:set`: prints the usage, exit 1; `--list` and `--list --target dev`: exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- Not run, as the brief says: the full `pnpm verify`

## Left open (not this step's files)

- Low: `pnpm db:databases set --accepts-new false` or `--state draining` on the last accepting shared database of an open region is not refused and gives no warning; signups there then end in `NO_DATABASE`. This step may not touch `tools/db/databases.mjs`. The builder's report has the RUNBOOK sentence under `For docs:` (close the region first), which TS7BS19 collects; a refusal or warning in that command would be the lasting fix.
- Low: the command does not check that the database has a sealed `client` credential. Without one a signup there fails later, on the connection. The brief does not ask for this check.
- The printed text points to "Open the North American region" in docs/RUNBOOK.md, which does not exist until TS7BS19 writes it under that title.
