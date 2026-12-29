# Merge of main 3709b473e (ccb6f115d): RED, one real fault of the two sides together

25 December 2026, 06:25 UTC. Results on ccb6f115d:

- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each. `timps1-gate.mjs fences`: ok.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 4,128 cases, 142 of 142 tables, 331 of 331 procedures, 72 of 72 jobs; 238 s.
- Tests of `packages/server-admin/test/restore`, `procedures/audit`, `tenant-tables`, `intake/settle` and the feature-key contract test: exit 1, **5 failed, 249 passed**. All five fail on one thing, `intake_writes`:
  `other-tenants.test.ts` (2) and `swap.test.ts` (3: KR2, "over the transaction limit", "stopped after every step").
- NOT RUN: the whole `pnpm verify`, the browser suite. The last tree with a green whole verify is 7676213a1 (main 8bd90d915), `VERIFY_MERGE.md`.

## The fault (not flaky, not a wrong resolution of a conflict)

Main's new step of a restore, `records.versions.raise` (`packages/server-admin/src/restore/versions.ts`, DECISIONS KR3-1), takes every whole-number column `version` outside a primary key in a table of the kind `restore` for the lock of a save, and
gives all its rows one new number. Our ledger `tenant.intake_writes` (migration 4003) has such a column, but it says **which version of a record that write made**. So a restore would overwrite that history: every row of the ledger, the refused ones
with no version too, would name a version that no write made. The undo of an import (TIMPS2) is meant to read it. main alone and our branch alone are both right. Nothing of this has run on a hosted database: 4003 is not in main.

## Proposed repair (one small step before S12, Opus high, with an independent review: it touches the tenant restore)

1. Rename the column in migration 4003 itself, which no hosted database has: `version` to `written_version`; the field `version` of `LedgerRow` in `packages/server/src/intake/settle.ts` stays, by an alias in `COLUMNS` (line 81) and in the `update` of
   `afterWritten`. The other choice, an exception list in main's `versionedTables`, puts a hole into a rule that reads the catalog so that no list is needed (KR3-1).
2. Look for whoever else reads the column (tests, TIMPS2 and TIMPA on their branches; `docs/design/part-40-core.md` line 378 names it: a line in `CORRECTIONS.md`, the design is not edited). A database already migrated here must be made anew: the
   migration's checksum changes.
3. Do NOT add `intake_writes` to `VERSIONED` in `swap-support.ts`: it would turn the tests green and leave the fault.
4. A test: after a restore each ledger row has the `written_version` of the snapshot.

## To be looked at in the same step (read, not run)

`intake_links.record_version` keeps the restored number while the record itself gets a new, higher one. `afterWritten` and the store read "record's version above the link's" as "changed here by a person" (`settle.ts`, comment at line 264). So after a restore
every imported record may look changed by hand, and the next import of the same file may keep its fields or ask instead of updating. That loses nothing, but it may ask far too much. Find out by a test what `compare` does then; if it is so, `intake.stop` can
move the links whose number equalled the restored record's to the raised one.
