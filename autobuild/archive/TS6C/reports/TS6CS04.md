STATUS: DONE

The three copy tools take their databases and secrets from `tools/backup/databases.mjs`; `tools/backup/fresh.mjs` has `staleCopies`.

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS04`: `the step's new test files take 0.3 s (limit 10 s)`, `ts6c-checks cases TS6CS04: ok` (all of tools/backup, every tag).
- `git diff --stat -- tools/backup/test tools/backup/cli.test.ts`: empty (no existing test changed; the two new test files are untracked).
- The full `pnpm verify` ended with exit 0: `Test Files 1505 passed | 26 skipped (1531)`, `Tests 57633 passed | 48 skipped (57681)`, `TS6C-EXIT 0`.

Verify: exit 0
Rule 14: nothing generic in this step
Decided: the four `TS6CS04` lines at the end of `docs/DECISIONS.md`: one `secretsOf` and `BackupError` in `databases.mjs`; an entry with no address after `=` is named by number; restore with an unresolved source restores and exits 1; a `sources` option for tests and how `staleCopies` treats an unreadable time or store.

Deviations:

- "No command behaves differently": two differences, both only for a malformed list or output that the list form never produces. A `has no postgres:// URL` message names the entry by number when what follows `=` holds no `://` (it could otherwise echo a piece of a password with an unencoded comma). The lines of `restoreCopy` in `backup:restore` now also pass the command's cleaner, as they already did in `backup:verify`.
- `secretsOf` was in both `run.mjs` and `restore.mjs`; it is now in `databases.mjs` once, and `restore.mjs` still exports it.

Skipped: none.
