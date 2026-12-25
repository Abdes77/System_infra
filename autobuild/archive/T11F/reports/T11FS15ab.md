STATUS: DONE

The three gate runs peaked at 95.2, 131.7 and 85.3 MB (target 256 MB; before: 445 to 462 MB). The format, the bytes
and the page and entry sizes are unchanged.

## What held the peak (profile)

Garbage in V8's old space, as T11FS15a suspected. I ran one to seven real slices per trial on the K3 tenant through the
harness's own `kl4-slice` mode, with `--trace-gc` and allocation sampling of objects that only a full collection freed.

- V8 runs its short collections between event-loop tasks. Rows still referred to while the next read or the commit is
  awaited survive them and move to the old space. In the traces that was about 3.6 MB per short collection, so the heap
  grew from 120 to over 500 MB before a full collection came.
- What was sampled there was the driver's rows (`row` in `postgres`), their copy in `tenant-db.ts` and, in `export.ts`,
  the slow objects that `delete row[KEY]` turned each row into.

| Trial, pages of 1,000 rows | First-slice peak | Records in that slice |
| --- | --- | --- |
| Old code | 452 MB | 300,000 |
| Lines written as bytes per page, entry in pieces | 370 MB | 410,000 |
| Also no `delete` on rows | 364 MB | 460,000 |
| Also: rows become bytes inside the read's transaction | 27 MB | 490,000 |

Smaller pages alone (100 to 500 rows) also helped, but exported fewer records per slice, so the page stays 1,000 rows.

## Built

- `jsonl.ts`: `LineBuffer` writes each row's line into chunks of 1 MiB that every entry of the slice uses again. A line
  longer than a chunk is a piece of its own.
- `tar.ts`: `tarEntryPieces` gives header, pieces and padding without a second copy. `tarEntry` and `jsonLines` behave
  as before for their other callers.
- `export.ts`: `addPage` reads a page and turns it into bytes inside `db.read`. The query, the tenant scope, the checks
  before the read, the checkpoints and the cursor are unchanged. `db.read` never runs its callback twice, and a failed
  read ends the slice, so no line can be added twice.
- No worker thread, heap limit or forced collection. `tools/**` is untouched.

## Done when

- **`pnpm kpi:lifecycle --only KL4 --gate` exits 0 three times in a row**: yes. These were the only gate runs.

  | Run | Exit | Peak memory of a slice | Longest slice | Slices | All slices | Counts |
  | --- | --- | --- | --- | --- | --- | --- |
  | 1 | 0 | 95.2 MB | 12.9 s | 10 | 116 s | 100 tables, 0 differ |
  | 2 | 0 | 131.7 MB | 12.9 s | 8 | 99.7 s | 100 tables, 0 differ |
  | 3 | 0 | 85.3 MB | 13.2 s | 9 | 107.4 s | 100 tables, 0 differ |

  Most slices peak at 18 to 29 MB. In each run one or two were higher (46 to 132 MB). I did not trace those; the likely
  cause is short collections that fall while a page is still arriving. Expect the reading to vary.
- **`pnpm verify` exits 0**: yes, first run, `verify: ok in 1725.5 s`: 57,814 passed, 48 skipped, 0 failed. No code
  changed afterwards.
- **`ERP_SLOW_TESTS=1 pnpm test packages/server-admin/test/lifecycle` passes**: yes on the second run, 16 files, 145
  tests. The first run failed one test outside the export; see Deviations.
- **`node tools/kpi/k3-ready.mjs` exits 0 afterwards**: yes, `ready (3003 of 3003 index fields ready)`.
- **A test in `pnpm verify` that pins the new way**: `test/lifecycle/export-pieces.test.ts`, 6 tests:
  - Lines and entries equal the old code's bytes for big integers, binary, null, dates, long text, a lone surrogate and
    characters outside ASCII.
  - No row leaves its page's read, an entry reaches the writer in pieces, and chunks are used again.
  - The tenant tables' part of a whole export equals the old code's file byte for byte, also compressed.
  - A slice that dies before a header, or between pieces, and resumes gives the same file.

  With the old `export.ts` put back, 2 of the 6 fail (`reads that handed rows out of their transaction: expected 5 to be
  +0`, and the cuts between pieces). The byte comparison passes there too, so its reference is the old behaviour.
- `ps -ef | grep -c "[v]itest"` prints 0.

Deviations:
- `test/lifecycle/procedures.test.ts` was itself wrong and is corrected. It plants archive runs in the year 2990 and
  expects them first in a shared list, while `alert-rules.test.ts` plants runs of 2998 to 3697 at the same time. It now
  uses 4990; no assertion is looser. There is a line in `docs/DECISIONS.md`.
- The machine rebooted during the work, after the trials and before the gate runs. PostgreSQL was started again, and
  `k3-ready` was 0 straight after. The first run of the two export test files after it had two 5 s timeouts in
  `export.test.ts`; with a warm database the same tests take about 1 s, with the old code too.
- `pnpm verify` was started in the foreground, moved to the background by the tool at 600 s, and waited for.
- The scratchpad is shared with earlier steps. I wrote `edit.py` over a file of that name from before, and possibly
  others (`q.mjs`, `gc.txt`). Nothing in the repository was affected.

Skipped: none.
