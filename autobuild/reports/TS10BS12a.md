STATUS: DONE

Migration 3814 makes the restore functions refuse `tenant.sites`, `site_versions`, `site_approvals` and `site_flags` by
name. `rule.test.ts` now reports every table of kind `keep` or `transient` that has a trigger and is not refused.

Verify: exit 0

(`pnpm verify`, 1,642 s, first run: 1,807 files and 72,576 tests passed, 27 files and 50 tests skipped by the suite
itself. Nothing was changed after it; only this report was written.)

## Done when

**1. Failed first:** on the rule of 3813, with only the tests written,
`ERP_CONTRACT=1 pnpm test packages/db/test/restore packages/server/test/isolation/tenant-restore.test.ts` gave 1 failed,
52 passed. The failure was "tenant restore: restore_stage_put and restore_swap write no website, version, approval or
flag", the same for each of the four names (`main` shown; the case stops at the first database):

    "site_approvals": {
    -  "added": 0,
    +  "added": 1,
       "codes": [
    -    "invalid_table", "invalid_table", "invalid_table",
    +    "accepted", "accepted", "stage_missing",

The third call says `stage_missing` on 3813 because the swap before it had used up the page. The case "a kept table that
a trigger guards must be refused" passed at once: it tests a function of the test file, not the migration.

**2. Migrations.** `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm db:migrate --target moved --no-generated`:
each exit 0, "applied tenant/3814_restore_rule_sites.sql". `pnpm check:migrations`: exit 0, "migrations ok: 174 migration
files". `diff` of 3813 and 3814: the comment at the head, and the list of names in point 1; nothing else.

**3. Suites.** `ERP_CONTRACT=1 pnpm test packages/db/test/restore packages/db/test/contract
packages/server-admin/test/restore packages/server/test/isolation/tenant-restore.test.ts`: exit 0, 25 files, 1,699 tests
passed, none skipped. Both new titles were also run by name with the verbose reporter: 2 passed.

**4. Record line.** The last line of `docs/DECISIONS.md` is the CONTRACT line of `docs/contracts/tenancy.md` (clause
§2.5) and names `autobuild/reports/TS10BS12a.review.md`. That review does not exist yet: it is the reviewer's.

**5. No table left behind.** After the full run, a query of `pg_class` for `site%` and `%k1%` in schema `tenant` found
nothing in any local `erp*` database. One was not looked at: the template `erp_tpl_e87f555c6a383c39` takes no connections.

**6. Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

## For the reviewer

- Changed frozen file: `docs/contracts/tenancy.md` (§2.5).
- The number in decision 2 was counted again in `erp_test`: the rule answers `replace` for 26 `keep` tables; none has a
  trigger, more than the one isolation policy, or a missing INSERT, UPDATE or DELETE right of `erp_admin`.
- Not proven here: TWS1's tables are not on this branch, so the new case made plain tables with `tenant_id` and `id`. I
  did not read migrations 4502 to 4508 or look for another way for `erp_admin` to plant a yes there; the description of
  their trigger in 3814 is the brief's.

## Deviations

- The control table also gets the third call, which answers `stage_missing` (its page is used up). The brief names only
  its first two answers.
- The finding text of the manifest case also says whether the table has a trigger.
- The decisions line stands after the last `TS10BS12` line, in the section of track TS10B; the CONTRACT line is at the
  end of the file.

Skipped: nothing. Package search: none, as the brief says. No screen was left out, and no process of mine is running.
