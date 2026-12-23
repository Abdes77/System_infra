# Review: T11FS15ab, an export slice stays within 256 MB (KL4)

No changes needed. No code or test was changed. My measurements added three rows to `docs/KPI_LOG.md` and rewrote the
`T11F-KL4` entry of `autobuild/kpi.json`. No frozen contract file and nothing under `tools/` changed in the step.

## What I checked

By reading the code, unless a command is named.

- **Bytes, names, order and counts.** `LineBuffer` gives the bytes of `jsonLines`: the replacer is the same, and the key
  column set to `undefined` is left out of the line as the deleted one was. The page limits, the end of a table and the
  counts follow the old rules, also for an empty table and for a table that ends exactly at a full entry.
- **Memory used again.** A chunk is overwritten only after `reset`, which comes after the unit's checkpoint. The writer
  waits until gzip has taken each piece, so no bytes still in use are overwritten.
- **No line twice.** Rows are now added inside the read's transaction. Neither `getTenantDb().read` nor
  `snapshotTenantDb().read` (exports from a branch) runs its callback again, and a failed read ends the slice. The next
  slice starts with a new buffer from the kept cursor.
- **Tenant scope.** The rows still come only through `source.tenantDb(tenantId, ...)`; the query and every check before
  the read are unchanged. The buffer belongs to one run of one operation, so it is never shared between tenants. No row
  value is logged.
- **Time limit.** Making the lines now counts towards the transaction's limit (5 s by default). It is at most 1,000 rows
  per page, and no slice failed in the runs below.
- **Stop and resume.** The new test cuts before a header and between pieces; `export.test.ts` cuts after an entry and
  before its checkpoint. Not every possible point is tested. The rest follows from the code: the cursor moves only at a
  checkpoint, after the whole entry.
- **The new test fails on the old code.** With the old `export.ts` put back, 2 of the 6 tests fail: rows leaving their
  read (5 instead of 0), and the cuts between pieces. The comparison with the old bytes passes there, as it should.
- **`procedures.test.ts`** (year 2990 to 4990). The reason given is right: `alert-rules.test.ts` plants years 2998 to
  3697 in the same table. No assertion is looser, and the rows are still removed by their prefix.

## Commands run

- `pnpm kpi:lifecycle --only KL4 --gate`, three times in a row, exit 0 each time, 100 tables with 0 differences:

  | Run | Peak memory of a slice | Longest slice | Slices |
  | --- | --- | --- | --- |
  | 1 | 92.9 MB | 13.1 s | 9 |
  | 2 | 92.6 MB | 13.1 s | 9 |
  | 3 | 95.3 MB | 13.0 s | 8 |

- `ERP_SLOW_TESTS=1 pnpm test packages/server-admin/test/lifecycle`: 16 files, 145 tests passed.
- `pnpm verify`: exit 0 in 1,265.9 s; 57,814 passed, 48 skipped, 0 failed. It was started in the foreground, moved to
  the background by the tool at 600 s, and waited for. An earlier run was killed when the machine restarted; it gave no
  result, so I ran it again from the start.
- `node tools/kpi/k3-ready.mjs`: exit 0, after the measurements and again after verify.
- `ps -ef | grep -c "[v]itest"`: 0.

## Notes

- `docs/KPI_LOG.md` had five KL4 rows for this step before my three, while the builder's report names three gate runs.
  The other two (88.2 and 130 MB) also met the target. I did not find out who ran them; the orchestrator's gate is likely.
- The highest reading so far is 131.7 MB, about half the target.
