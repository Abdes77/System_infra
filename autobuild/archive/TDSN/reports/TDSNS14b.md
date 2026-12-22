STATUS: BLOCKED

One check of the step fails here for a reason outside the step: `node tools/checks/frozen.mjs --reviewed` (check 2). Everything else I ran passes.

Output of `node tools/checks/frozen.mjs --reviewed`:
```
frozen check failed:
  docs/DECISIONS.md line 1281: no merge commit holds docs/contracts/tenancy.md at cfde13c4... and accef570...
  docs/DECISIONS.md line 1442: no merge commit holds docs/contracts/tenancy.md at f947b8f7... and 86d42bb6...
  docs/DECISIONS.md line 1646: no merge commit holds docs/contracts/permissions.md at 27df9f57... and 67bbd584...
```
Cause: the checkout is shallow (`git rev-parse --is-shallow-repository` prints `true`, `git cat-file -t 27df9f57...` fails: object missing), so the merge commits named by old CONTRACT lines of `docs/DECISIONS.md` (not written by this step) cannot be found. `node tools/checks/frozen.mjs` without `--reviewed` prints `frozen ok: 52 frozen files match the manifest`; `node tools/checks/e2e-gate.mjs --reviewed` prints `e2e-gate ok: 0 recorded exceptions are reviewed`. I cannot repair history or the protected check. It should pass on a full clone; the track session decides.

## Done when
- `pnpm verify`: first run FAILED after 841.0 s on one file, `packages/server/test/record-jobs/fields-reconcile.test.ts` (`PostgresError: deadlock detected` in `purgeTenant` of its cleanup; 1 failed, 909 passed files, 32,626 tests passed). Second run: `verify: ok in 778.0 s`, exit 0. Nothing repaired (flaky under load; see `- TDSNS14b:` line).
- Report-text check (check 1): exit 0. Documents of TDSNS13 (checks 4 and 5): exit 0. Browser suite unchanged since the last merge of main (check 3): exit 0. Design tests and `page-data-pages.test.tsx` (check 7): 17 files, 148 tests passed.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (1514 cases, 0 failed; tables 66 of 66; procedures 133 of 133; jobs 32 of 32)`.
- `pnpm kpi:k2 --gate`: `K2: 100% (12134 of 12134 matrix cases pass)`.
- `pnpm kpi:k6 --gate`: `navigation p95 65.8 ms; shell 302.45 kB gzip; target met`; against main (57 ms, 297.79 kB): +8.8 ms (limit +15), +4.66 kB (limit +5); comparison script exit 0.
- `docs/BUILD_REPORT.md` ends with the one `## Final build, track TDSN` section (KPI table, TDSNS14a, `Not verified:`, `Left to the chain session:`).
- K4, `pnpm test:pwa` and `pnpm test:e2e` not run by this step, as the brief says; the gate measures them (`pnpm kpi:k4 --gate`, key `K4` of `autobuild/kpi.json`; `.tmp/tdsn-e2e-gate.log`).

Deviations: none. DECISIONS lines `- TDSNS14b:` added (two).
Skipped: none.
