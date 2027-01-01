STATUS: DONE

Merge: 5b83f1db85, main 2efc83bb8f (bundle 20) into 95ed6328c5; common base ebb138158a. One commit after it holds the two repairs below and this report. Nothing is pushed.

The full `pnpm verify` was not run: GitHub runs it on the pushed head.

## Look at these first

1. **`packages/db/src/tenant-db.ts`, `withReportingConnection`: new code of main went round the limits of a process (S03b).** Main asks a reporting copy on a connection of its own, outside every pool. With `tenantConnections: 2`, three checks at once held 5 connections. In a process with that limit the connection is now one of the shared ones; without the limit it is as main has it. A new case in `packages/db/test/db-limits.test.ts` counts at the server: red with 5 without the repair, green with it. No website code reads a reporting copy today, so nothing was broken in use.
   In the merge itself: `reportingStatement` had a conflict; it takes main's own connection and our limit per statement.
2. **`packages/server/test/isolation/tenant-restore.test.ts` was red on the joined tree: the test was wrong, not the code.** One case swaps all tables the restore functions take, with rows of tenant B under A's id. `site_images` and `site_outcomes` point to `sites`, which the functions now refuse, so the swap ended as `foreign_key_blocked`. The case now gives A copies of those parents first. No assertion changed.
3. **Both are in the area of tenant isolation and no independent reviewer has seen them.** The next review of the track should.

## The rule of the restore (order 259)

- **The attack is refused now.** As `erp_admin`, `restore_stage_put` and `restore_swap` (replace and merge) answer `invalid_table` for `site_approvals`, `sites`, `site_versions` and `site_flags`. So they do for four other spellings of the name, and for a page that was staged before the rule came. No approval was written, and the site could not go live. Control: on a database without 3811 to 3815 the same script planted the yes and the site went live.
- **What the rule expects of our seven tables:** it refuses those four by name, whether or not they exist. `site_previews`, `site_outcomes` and `site_images` are taken; `erp_admin` may write them itself anyway, and no restore stages them.
- **Both migration orders end the same.** A new database took all 318 files; another took our 302 first and then main's 16 (3630 to 3639, 3734, 3811 to 3815). `pg_dump -s` of both: no difference in 46,749 lines. Text, owner, rights and settings of the 310 functions and the ledger of files: the same. All scratch databases are dropped.
- No function is defined by both sides. `rule_of_restore` ends with the body of 3815.
- `sites.core` waited for 3811 to 3814 in main together. They are there. The hand-over still says to wait; I did not change it.

## Conflicts (14 files)

- Main's entries, then ours: `FINDINGS.md`, `BUILD_REPORT.md`, `DECISIONS.md`, `RUNBOOK.md`, `feature-keys.ts`, `features.ts`, `contract.test.ts`, both `en.json`. In `BUILD_REPORT.md` one old row went out because main took it out.
- `tenant-tables.test.ts`: 68 restore, 87 keep in all (82 in the second case), ten transient.
- Made by their commands: `ar-XB.json`, `contract-frozen.json` (`docs/contracts/tenancy.md` holds both changes; its `merge of` line stands in `DECISIONS.md`). `docs/SETTINGS.md` and the catalogues of blocks and modules: no difference.
- `count-baseline.json`: joined test by test, 173,498 tests, 89 skipped, 3,848 files. Main did not add its own new files, so I did not either; titles that moved between files are not followed.

## By script

- The 622 files only main changed equal main's, the 319 only we changed equal ours, on the merge commit.
- In the 38 files both changed no added line is missing, except: the joined lines of `tenant-db.ts`, the counts and titles of `tenant-tables.test.ts` and `contract.test.ts`, a comma after `"map": "Fields"`, the hash in `contract-frozen.json`, and head, sums and titles of the baseline.
- `autobuild/ab.mjs` and `autobuild/archive` equal main's. No `TUI08S*.md`. Our run files are unchanged, except that `FABLE_OWED.md` has main's one new line beside ours.
- No file of TWS7 or TWS18 was changed by hand. `sites/door` and `images` are as main has them.

## Do the lists know each other

Feature keys, test plans without `sites.*` and `blocks.general`, export columns, kinds of tables, row factories, assistant names, the isolation world and `whole.ts`: all hold both sides, and their tests pass. `blocks-first` passes; we add no hand-coded screen, module-named block or settings table to it.

## What was run

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, `--frozen-lockfile` | 0, 0 | |
| drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate` | 0, 0, 0 | 16 files to the development database; the test databases were migrated by the test run |
| `verify.mjs --only typecheck`, before the merge commit and after repair 1 | 0, 0 | |
| `verify.mjs --only lint`, `--only check` | 0, 0 | on the final tree; self-test 357 fixtures of 51 checks |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | 54 frozen files; 0 exceptions |
| `packages/db`, `api-contract`, `config`, `module-registry` | 0 | 341 files, 8,052 passed |
| `packages/server/test/` `sites`, `isolation`, `images`, `procedures/{sites,site-domains}`; `packages/server-admin/test/` `restore`, `lifecycle`, `export-delete` | **1** | 198 files, 6,737 passed, 1 failed: point 2 |
| `tenant-restore.test.ts` after repair 2 | 0 | 11 passed |
| `tools/checks`, `tools/test`, `packages/i18n`, `apps/site`; `packages/server/test/` `assistant`, `billing-stage`, `automations`, `settings-module`, `procedures/inbox-leads` | 0 | 94 files, 2,984 passed; 62 of them for `blocks-first` |

The first two test runs ran side by side; nothing was red by time.

Not run: the browser suites, every `kpi:` command, `*.slow.test.ts`, `*.replica.test.ts`, and the test files not named above.

Deviations: none. Skipped: none.
