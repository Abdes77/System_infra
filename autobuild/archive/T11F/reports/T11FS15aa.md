STATUS: DONE

`pnpm kpi:lifecycle` is in the tree, records under `T11F-KL3`, `T11F-KL4` and `T11F-KL5`, and has `--only`.
**Two of the three targets are missed: KL4 (memory) and KL5 (longest save).** They are recorded as missed;
targets, measurement and product code are unchanged.

## Readings (`pnpm kpi:lifecycle`, 23 December 2026)

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| T11F-KL3 | K3 list p95 at most 300 ms during the deletion | 88.3 ms | met |
| T11F-KL3 | no deletion transaction over 2 s | longest 74.2 ms of 926 | met |
| T11F-KL4 | no slice over 15 s | 13.1 s (11 slices) | met |
| T11F-KL4 | manifest counts equal the database's | 100 tables, 0 differ | met |
| T11F-KL4 | peak memory of a slice at most 256 MB | **453.4 MB** | **missed** |
| T11F-KL5 | 0 failed of at least 5,000 requests | 0 of 5,113 | met |
| T11F-KL5 | longest save during the drop at most 500 ms | **3,368 ms** (78 saves) | **missed** |

As KPIs: KL3 met, KL4 missed, KL5 missed.

Wall times: KL3 32 s, KL4 179 s, KL5 229 s, whole command 441 s.

For T11FS15ac: 3,368 ms is the worst KL5 reading so far (T11FS15a had 1,950 and 565 ms), and it is longer than the
drop itself (1,361 ms). I did not look for the cause.

## Done when

- **`pnpm verify` exits 0**: yes, first run: `verify: ok in 1870.4 s`, exit 0; 57,808 passed, 0 failed, 48 skipped.
  Only `docs/` text and this report could follow it; no code changed after it.
- **`pnpm test tools/kpi/test tools/perf tools/rehearse` passes**: 44 files, 501 tests. One assertion was
  re-wrapped by the formatter afterwards; the verify run above covers it.
- **`pnpm kpi:lifecycle` exits 0 and records the three readings**: `exit 0`; `autobuild/kpi.json` holds `T11F-KL5` 3368
  (pass false), `T11F-KL3` 88.3 (pass true), `T11F-KL4` 13.1 (pass false; its value is the slice time, the miss is the
  memory), and no `KL3`, `KL4` or `KL5`. Each has a row in `docs/KPI_LOG.md`.
- **`node tools/kpi/k3-ready.mjs` exits 0 before and after**: yes, `k3-ready: ready (3003 of 3003 index fields ready)`.
- **`Wall times:` line, each reading with its target**: above.
- **`--only`**: `pnpm kpi:lifecycle --only KL3 --gate` ran KL3 alone in 30 s, exit 0, 69 ms, one log row (the full run
  then replaced its `kpi.json` entry). `--only KL4` and `--only KL5` were not run on their own: their option parsing
  is unit-tested, and they use the same loop.
- `ps -ef | grep -c "[v]itest"` prints 0.

## Built

- The patch of T11FS15a, applied without conflict. Its six log rows and three `kpi.json` entries were renamed; the
  plain `KL3` to `KL5` rows of T06C in the log are untouched.
- `kl5Row` in `tools/rehearse/lib.mjs` writes `T11F-KL5`. `pnpm rehearse:archive` itself writes no log row, only
  `pnpm kpi:lifecycle` does.
- Tests: `--only` with good and bad values, the recorded ids against those of `pnpm kpi:limits`, the renamed rows.
- `docs/HOWTO.md`: one row. `docs/DECISIONS.md`: one line.

Deviations:
- `--only` takes one id, not a list, and `--only KL5` also needs the K3 data set, since the command always checks and
  cleans `erp_perf` first.
- The patch also changes the `K3` entry of `autobuild/kpi.json` and adds a KS2 and a K3 log row: T11FS15a's own K3 run.
- `pnpm verify` was started in the foreground; the tool moved it to the background at 600 s, where I waited for it.

Rule 14: does not apply (the brief says so); nothing was searched.

Skipped: none.
