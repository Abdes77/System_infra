# TS6AS08 review

## Problems found

1. **The scrubbing rule was copied (MUST under the brief's review clause; low practical risk).**
   `tools/db/databases.mjs` had its own `rememberPasswords`, a copy of `passwordsOf` in
   `packages/db/src/url-scrub.ts` (the module TS6AS04a shared, which the brief says must not be
   copied a third time). The copy also had a bug: it built `[password, decodeURIComponent(password)]`
   inside one `try`. So for a password with a malformed escape (for example `%zz…`), the
   `URIError` dropped the written password as well, and that password was never scrubbed.
   - Change: `passwordsOf` is now exported from `packages/db/src/url-scrub.ts` (only the keyword
     and its comment changed). `rememberPasswords` in `databases.mjs` now calls it, so no copy is
     left.
   - Test: `packages/db/test/registry/no-leak.test.ts` has a new case, "keeps the written password
     of a URL whose password holds a malformed escape". It checks that the password is collected
     and scrubbed out of the text.

## Checked, no change needed

- **Every `console` and `throw` in the diff.**
  - Each `DatabasesError` is fixed text. It names only ids, roles, key ids, a postgres error
    code, or the id a database reports for itself.
  - All other errors go through `scrubUrlText` with the passwords and keys of the run. Only the
    message's first line is printed, never the stack.
  - Argument parser errors show `e.code`, never what was typed.
- **The URL comes from standard input only.** An argument that holds `postgres(ql)://` or
  `://user:pass@` is refused before `parseArgs` runs. A terminal as standard input is refused.
- **The URL's user must match the role.** `checkCredentialUrl` compares the decoded user name
  with `erp_<role>`. The URL must use `postgres:` or `postgresql:` and have a host and a database
  name.
- **`reseal` is all-or-nothing.** It runs inside one `sql.begin` with `for update`, and a value
  that does not open throws, which rolls back the transaction. The test compares every row before
  and after.
- **The gate on `--state active` and `--accepts-new true`.** It uses `readDatabaseIdentity` on
  the environment URL, otherwise on the sealed `migrator` credential. The connection is closed in
  `finally`, and closing a database is not gated.
- **`DATABASE_IN_USE`** is reported as a plain sentence.
- **SQL.** All SQL takes parameters; the `set` column list comes from fixed names.
- **Tests stay off the shared registry.** Both files use a scratch platform database copied from
  the template, and the child processes are pointed at it through `envFor`.
- **Sealing and command shape are reused, not copied.** Sealing comes from `seal.ts`. The command
  follows `storage.mjs`: `parseArgs`, relative imports, `--target`, exported functions.
- **`environmentUrlOf` is kept on purpose.** `registry.environmentUrl` is not the same: it falls
  back to the `dev` target when no URL is set, but `environmentUrlOf` refuses.
- **Leak plant (the brief's review item).** I changed the "migrator credential does not open"
  error so it also printed the sealed value. `no-leak.test.ts` then failed: test
  "hosting: 8. …", afterEach detector, `[ 'a sealed value' ]`. I put the file back from a backup,
  and `git diff` showed only the fix above.
- **Licences.** Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen
  contract file changed.

## Commands run (after the fix)

- `pnpm test tools/db/databases.test.ts packages/db/test/registry`: 8 files, 97 tests passed
  (4.3 s).
- `pnpm db:databases list --target test`: exit 0. It prints the `main` line and no URL.
- `node autobuild/steps/ts6a-checks.mjs nosecret`: `ts6a-checks nosecret: ok`.
- `pnpm verify`: exit 0 ("verify: ok in 670.1 s").

## Files changed by the review

- `packages/db/src/url-scrub.ts`: `passwordsOf` is exported.
- `tools/db/databases.mjs`: `rememberPasswords` uses `passwordsOf`.
- `packages/db/test/registry/no-leak.test.ts`: one new test.
