STATUS: DONE

# TS6BS06: the registry's writes in `@erp/db`, joined to roles and hosts

Built: `packages/db/src/registry-write.ts` (the writes and the gate, moved out of `tools/db/databases.mjs`, plus `openCredential`
and `requireSafeRoles`), the types and the `neon` case in `packages/db/src/hosts/index.ts`, the flag of target `multi` in
`tools/db/global-setup.mjs`, two new test files, and one added case in `tools/db/global-setup.test.ts`.

## Done when

- `pnpm verify`, one full run to its end, in the background, `NEON_API_KEY` unset (log `.tmp/ts6bs06-verify.log`):
  `Test Files 1524 passed | 26 skipped (1550)`, `Tests 57850 passed | 48 skipped (57898)`, `verify: ok in 1625.9 s`.
  The slow test files are not part of it; the skipped files were not looked into. No code or test changed after this run.

Verify: exit 0 in 1626 s

- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/index.test.ts:2 packages/db/test/hosts/registry-write.slow.test.ts:6 …`
  (the whole command of the brief, run again after verify): `ts6b tests: ok, 156 test(s) of 14 file(s) passed, none skipped`
- `git grep -n --untracked "insert into platform.database_credentials" packages/db/src tools` names only
  `packages/db/src/registry-write.ts:272`. `--untracked` is needed until the new file is committed.
- `docs/DECISIONS.md` ends with the two `- TS6BS06:` lines: the flag of target `multi`, and the answer to TS6A-F1 with what the
  start-up check, the hourly isolation check and `pnpm isolation:probe` look at.
- Also run: `node autobuild/steps/ts6b-checks.mjs static`: `ok, typecheck, lint and check passed`

## The flag of target `multi`

No merge had brought the repair: both databases said `v2` in this container. I set both back to `v2` just before the full
verify, so that run started from the failing state; `retry.test.ts`, `attempts.test.ts` and `sealed-path.test.ts` passed in it, and
both databases said `legacy` afterwards. I did not run the five tests without the repair to see them fail.

## For the later steps and the reviewer

- `requireSafeRoles` passes on the sentence of `openCredential` when a credential does not open
  (`the <role> credential of <id> does not open with the keys`); `could not be checked` is for a login that fails.
- A database whose `client` or `admin` credential is stored now needs `DATABASE_SECRET_KEYS` to be opened, also when the environment
  names its migrator URL.
- `openCredential` names id and role when no key is set. `migratorUrl` turns that back into its old sentence,
  `DATABASE_SECRET_KEYS is not set`.
- What the gate does not see, left as the brief has it:
  - It does not compare the login's name with `erp_<role>`. By the text of the check, a `client` credential that logs in as
    `erp_admin` would pass on a database without the schemas `platform` and `staff` (not tried). `set-credential` refuses such
    a URL, but `setCredential` called directly does not.
  - It does not check that the `client` or `admin` URL reaches the same database as the migrator's.
  - `set-credential` on a database that is already open stores the new URL without a login.

Deviations:
- Nothing in `hosts/**` replaced URLs or passwords in a text (its errors are fixed sentences), so nothing there became
  `scrubUrlError` or `scrubUrlText`.
- `resealCredentials` takes a connection only, not a transaction: it opens its own.
- The slow file also covers an unsafe `admin` credential, closing a database with a bad credential, and a caller's transaction.

Rule 14: no search, as the brief says. Rule 16: no screen left out.

Skipped: none. No live check belongs to this step; nothing was created at a real host.
