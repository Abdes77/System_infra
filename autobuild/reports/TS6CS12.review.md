# Review of TS6CS12

One problem found and repaired.

1. **Medium, security: part of a password could be printed.** When a password in an address holds an unencoded `/` or `?` (or `@` followed by one), the postgres driver takes `user:<first piece of the password>` for the host, and its error names it (`getaddrinfo ENOTFOUND u:sec`). The cleaner knew only the whole address there, because such an address is no valid URL. Seen with `BACKUP_PLATFORM_URL` and with an entry of the list form of `BACKUP_DATABASES`; `BACKUP_DATABASE_URL_<ID>`, a sealed credential and `--to` of the restore go through the same `secretsOf`.
   Changed: `secretsOf` in `tools/backup/databases.mjs` also gives the pieces of such a user part, as written and decoded. Pieces of one or two characters are left out, since removing them would make every line unreadable. An address without such a character gives the same texts as before.
   Test: new cases in `registry-no-leak:` of `tools/backup/test/registry.test.ts` (platform address, a database's variable, list form, restore target). They fail without the repair. The sealed credential has no case of its own.

## Checked, nothing to change

- Left out silently: `platform.databases` has no row-level security, the credential is a left join, and an id without a usable name, a missing credential, a missing or wrong key and a value that is no address are each a named failure with exit 1 and no heartbeat.
- `--registry` judges one name at a time, opens no credential, and requests the heartbeat only when nothing is named.
- Restore: an unreadable platform needs `--name` and compares with the platform address only; a readable one still refuses a source as the target.
- `seal.ts` is loaded only when a sealed credential is opened; the list form loads no TypeScript.
- `backup.yml`, read as text and not validated by AWS: the two secrets, the two rights and the new schedule stand under conditions that are false for an empty parameter.
- Not changed: error texts can still name a host or a user name (never a password), as they did before this step.

Frozen contract files changed by the step: none. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands after the repair

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS12`: ok, new test files 4.5 s (limit 15 s).
- `node tools/backup/verify.mjs --nonsense`: exit 2, `usage: pnpm backup:verify [--log] [--registry]`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as section 4 of `autobuild/steps/TS6C-common.md` says for reviewers.
