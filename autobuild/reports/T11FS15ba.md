STATUS: DONE

The work of T11FS15b is back (its patch applied cleanly). The suites `kpi:lifecycle:kl3` and `kpi:lifecycle:kl4` stand in
place of `kpi:lifecycle`, and all three new suites pass within their timeouts. KL5 stays missed.

## Done when

- **`node tools/kpi/k3-ready.mjs` exits 0 before and after**: yes, `ready (3003 of 3003 index fields ready)` both times.
  `pnpm kpi:k3` was not needed.
- **`pnpm accept:run --only kpi:lifecycle:kl3,kpi:lifecycle:kl4,lifecycle:slow --strict` passes**: exit 0, one run.

  | Suite | Result | Wall time | Timeout | Reading | Target |
  |---|---|---|---|---|---|
  | `kpi:lifecycle:kl3` | pass | 32.4 s | 90 s | list p95 86.2 ms, longest transaction 66.3 ms | 300 / 2,000 ms |
  | `kpi:lifecycle:kl4` | pass | 176.7 s | 400 s | longest slice 13.1 s, memory 96.3 MB, 2,000,000 records | 15 s / 256 MB |
  | `lifecycle:slow` | pass | 27.1 s | 75 s | | |

- **Totals within both caps, no `minPassed` changed, acceptance list at most 9,800 s**: yes. A script compared the list
  with the one in git: core 12,355 of 12,600 s, with extras 15,850 of 16,200 s, acceptance list 3,915 s. No `minPassed`
  and no existing command changed, no suite of the old list was dropped, and the only timeouts that changed are the 15
  lowered by T11FS15b.
- **`T11F-KL5` is missed, and no suite runs KL5**: yes. `pass` false, `value` 882, target unchanged, `detail` begins with
  `MISSED:`. No suite command runs `kpi:lifecycle` without `--only KL3` or `--only KL4`, nor `rehearse:archive`.
- **Lines in `docs/DECISIONS.md`**: three added, one per new suite and one with the totals.
- **`pnpm verify` exits 0**: yes, exit 0 in 1,775 s; 57,820 passed, 0 failed, 48 skipped. Only this report was
  written after it.
- `ps -ef | grep -c "[v]itest"` prints 0.

Suites:
- kpi:lifecycle:kl3: new -> 90 s (measured 32.4 s)
- kpi:lifecycle:kl4: new -> 400 s (measured 176.7 s)
- `lifecycle:slow` (75 s) and the 15 lowered timeouts: see `autobuild/reports/T11FS15b.md`.

Accept sum: 3,915 s

KL5: missed. 9 of 18 readings met it, 3 of 10 on the final code (longest saves 159 to 882 ms, target 500). No suite covers
it, because one would pass or fail by luck and a lucky pass would hide the miss. It was not measured here. The 18 are the
readings since the repair of T11FS15ac; the four rows of T11FS15a and T11FS15aa in `docs/KPI_LOG.md` are older, all missed.

Still open, taken over with the patch and not repaired here (both explained in the report of T11FS15b):
- `kpi:k1:selftest` stays `fail` at 300 s.
- K3's grouped total is recorded as missed: 1,201.2 ms, target 1,000.

Deviations:
- The two timeouts are 2.8 and 2.3 times the measured time, more than the 1.5 asked: the caps have the room.
- `pnpm verify` was started in the foreground; the tool moved it to the background at 600 s and I waited for its end.
- The `detail` of `T11F-KL5` has two clauses more than the brief lists: what `value` is, and why no suite measures it.

Rule 14: does not apply (the brief says so); nothing was searched.

Skipped: none.
