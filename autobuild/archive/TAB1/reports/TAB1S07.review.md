No changes needed.

The step changed no frozen contract file and copied no file, so `THIRD_PARTY.md` needs no row.

What was checked:

One unit, two versions
- Three operating system processes at once, one of them with a copy of the test from before stage 2, for 300 visitors: each process noted the visitor and, at the same moment, the person this visitor becomes. A fourth run came later, as a retry. No unit got two answers (0 of 600), and there were 600 rows. This closes the deviation in the step's report, which tested connections and not processes. The program was a scratch file and is not in the repository.
- By reading: a retry after a lost answer finds the row; a second person with the same visitor is drawn anew; `noteTenantUnits` reads the units it did not insert in a second statement, so it sees the row of a change it waited for, and it inserts in one fixed order.
- Seen, not a fault of this step: when a person is noted before the visitor has any row, the person is drawn on their own and the visitor's later row counts too (69 of the 300 pairs above, which were sent at the same moment on purpose). `experiment_unit_note` cannot lock a row that does not exist. TAB3 avoids it by noting the visitor before it shows a version, and by not noting the visitor again after the takeover.

The caches
- `readAt` is taken before the read begins; an older read never replaces a newer one; a failed read leaves the old list with its old time; `fresh` never joins a read that is running.
- The tenant's list is kept by `db.tenantId` and read through the same `db`, with `tenant_id = $1::uuid`. The three tenant statements of `tenant-units.ts` name `tx.tenantId`. A test of another tenant is `not_found`.
- Reports hold a code, and for a tenant its id; never the message of the error or the name of a unit.

The import rule
- Files planted in `packages/server/src/experiments` (a dynamic import and a type-only export) and in `packages/server-admin/src/experiments` (a type-only import) made `pnpm check:imports` fail with `experiment-units-only-guard`. Both were removed.

The rights of `erp_client`
- `EXPERIMENT_TABLE_RIGHTS` is as strict as the case before it: the catalog is still read, all seven table rights and the column rights are asked, and select and delete are still refused on all five tables. With the line of `experiment_switches` taken out the case failed (1 failed, 35 passed); the file was put back unchanged.

Tests
- They assert stored rows and answers. The seam replaces only the clock and the reads, and two tests read the real database. No test was loosened; the only change to an existing list is the four new export names in `kinds.test.ts`.

Commands run on the unchanged code of the step
- `tab1-checks.mjs told platform life,units …`: 28 stories passed. `told tenant life,index,units …`: 28 stories passed.
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/db/test/experiments-functions.test.ts`: 11 files, 293 tests passed.
- `pnpm test:split packages/server/test/experiments`: 123 tests passed.
- `pnpm check:imports`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.
- The full `pnpm verify` was not run again, as `TAB1-common.md` says for reviewers; no code changed since the run of the step.
