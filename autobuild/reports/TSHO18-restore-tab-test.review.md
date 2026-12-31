# TSHO18 restore tab test: independent reading

Verdict: the repair is right and proves no less. Nothing was changed. The same fault is live in other files (below).

## Cause (`tenant-restore.test.tsx` alone, both caches deleted before each run, 4 CPUs)

| Version | Busy loops | Result | First case |
| --- | --- | --- | --- |
| old | 0 | 54 of 60 red | 5.0 s, over its limit |
| old | 4 | 54 of 60 red | 5.0 s, over its limit |
| new | 0 | 60 green | 0.4 s |
| new | 4 (two runs) | 60 green | 0.9 and 0.8 s |
| new, without the tab's chunk in `pageAt` | 4 | 60 green | 1.0 s |

- Cause (a), the first case, is shown. Cause (b), the tab's chunk within one second, was not reproduced by
  itself: `loadStaff` alone was enough in one run. The line is a sensible margin, not a proven need.
- The old version was run once with and once without load, the new one once without.
- The slowest other cases take 3.4 to 3.6 s: they wait 3.2 s on purpose. They are the next near the 5 s.

## Does it prove less (by reading)

- No. `lazy()` and `Suspense` still run in every case. `tenant-health.test.tsx` still opens the health tab by a
  click from an address without `?tab=`, where nothing is loaded beforehand.
- The waiting text of the tab and a chunk that fails to load were asserted by neither file before; still open.
  A tab's chunk that cannot be imported now fails the case at once, in `pageAt`.
- State left by the top-level call: the address, `__APP_ENV__` and one unused copy of the modules.
  `renderStaff` sets the first two again and resets the modules; the cases that only `mount` read neither.

## `TAB_CHUNKS`

It can drift unnoticed: a new tab that is not listed falls back to the wait of one second. That can make a test
flaky, never wrongly green. A check is not worth it.

## The other 14 files (first case only, cold, 4 busy loops, up to 4 files at once)

- Over 5 s in the first case: `alerts-real-client`, `tenant-health`, `wave`, `waves`, `change-sets`.
- `waves-control`, whole file, cold, WITHOUT load, beside `alerts`: 58 cases red, the first page drawn took 5.05 s.
  `alerts` was green in that run; under load it was not measured.
- `care-confirm`, `billing-alert`, `tenant-restore-run`, `tenant-restore-start`, `catalogue`: the first case was
  quick, but in some it draws no page; their first case that does was not measured.
- `tenants-health`, `keep-focus`: not measured, the groups they were in did not end within 45 and 75 s.

One line each (`await loadStaff(<address>)` before the first case) is worth it now for the six over 5 s first, then
for the rest: it costs nothing and removes no assertion. Not done here, and not tried in those files.

Not run: `pnpm verify`.
