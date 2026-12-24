STATUS: DONE

Both readings are recorded by the tool (run once, `--record --step TSI0S08`, exit 0, 81.4 s in all, 0 problems beyond the recorded misses). No code changed.

KSI1: target met; 0 of 100000 histories (3997475 events) break one of the eight rules; 8 of 8 planted faults found; 28.2 s.

KSI2: target missed; 105 cells missed of 484 judged (one count 75, worst 5.7 %; all causes 21, worst 19.7 %; halved result 1, 84.4 %; breakdown 8, worst 96 min); the four figures miss nowhere; 36.7 s. Recorded as `"pass": false`; `misses.json` is unchanged and lists the same number of cells.

Missed cells: (each with target and reading, from `tools/kpi/automations-kernel/misses.json`)

- 2 % 0 busy: failures: target <= 3.5 %, reading 4.229 %
- 2 % 0 busy: most: target <= 3.5 %, reading 4.529 %
- 2 % 0 busy: quiet1: target <= 3.5 %, reading 4.979 %
- 2 % 0 busy: quiet2: target <= 3.5 %, reading 4.889 %
- 2 % 0 busy: all: target <= 15 %, reading 18.746 %
- 2 % +2 busy: failures: target <= 3.5 %, reading 3.689 %
- 2 % +2 busy: most: target <= 3.5 %, reading 5.219 %
- 2 % +2 busy: quiet1: target <= 3.5 %, reading 5.069 %
- 2 % +2 busy: quiet2: target <= 3.5 %, reading 5.009 %
- 2 % +2 busy: all: target <= 15 %, reading 18.566 %
- 2 % -2 busy: most: target <= 3.5 %, reading 4.619 %
- 2 % -2 busy: quiet1: target <= 3.5 %, reading 5.609 %
- 2 % -2 busy: quiet2: target <= 3.5 %, reading 4.829 %
- 2 % -2 busy: all: target <= 15 %, reading 17.996 %
- 5 % 0 busy: failures: target <= 3.5 %, reading 3.749 %
- 5 % 0 busy: most: target <= 3.5 %, reading 5.669 %
- 5 % 0 busy: quiet1: target <= 3.5 %, reading 5.129 %
- 5 % 0 busy: quiet2: target <= 3.5 %, reading 5.099 %
- 5 % 0 busy: all: target <= 15 %, reading 19.706 %
- 5 % +2 busy: most: target <= 3.5 %, reading 4.349 %
- 5 % +2 busy: quiet1: target <= 3.5 %, reading 4.859 %
- 5 % +2 busy: quiet2: target <= 3.5 %, reading 4.379 %
- 5 % +2 busy: all: target <= 15 %, reading 17.157 %
- 5 % -2 busy: failures: target <= 3.5 %, reading 4.019 %
- 5 % -2 busy: most: target <= 3.5 %, reading 5.039 %
- 5 % -2 busy: quiet1: target <= 3.5 %, reading 4.979 %
- 5 % -2 busy: quiet2: target <= 3.5 %, reading 4.949 %
- 5 % -2 busy: all: target <= 15 %, reading 19.106 %
- 10 % 0 busy: failures: target <= 3.5 %, reading 4.079 %
- 10 % 0 busy: most: target <= 3.5 %, reading 4.439 %
- 10 % 0 busy: quiet1: target <= 3.5 %, reading 4.409 %
- 10 % 0 busy: quiet2: target <= 3.5 %, reading 4.529 %
- 10 % 0 busy: all: target <= 15 %, reading 18.266 %
- 10 % +2 busy: failures: target <= 3.5 %, reading 4.079 %
- 10 % +2 busy: most: target <= 3.5 %, reading 4.619 %
- 10 % +2 busy: quiet1: target <= 3.5 %, reading 4.979 %
- 10 % +2 busy: quiet2: target <= 3.5 %, reading 5.189 %
- 10 % +2 busy: all: target <= 15 %, reading 19.196 %
- 10 % -2 busy: most: target <= 3.5 %, reading 5.129 %
- 10 % -2 busy: quiet1: target <= 3.5 %, reading 5.159 %
- 10 % -2 busy: quiet2: target <= 3.5 %, reading 4.739 %
- 10 % -2 busy: all: target <= 15 %, reading 18.716 %
- 20 % 0 busy: failures: target <= 3.5 %, reading 3.689 %
- 20 % 0 busy: most: target <= 3.5 %, reading 4.799 %
- 20 % 0 busy: quiet1: target <= 3.5 %, reading 5.339 %
- 20 % 0 busy: quiet2: target <= 3.5 %, reading 5.249 %
- 20 % 0 busy: all: target <= 15 %, reading 19.016 %
- 20 % +2 busy: failures: target <= 3.5 %, reading 3.569 %
- 20 % +2 busy: most: target <= 3.5 %, reading 4.259 %
- 20 % +2 busy: quiet1: target <= 3.5 %, reading 4.499 %
- 20 % +2 busy: quiet2: target <= 3.5 %, reading 4.799 %
- 20 % +2 busy: all: target <= 15 %, reading 17.157 %
- 20 % -2 busy: failures: target <= 3.5 %, reading 3.509 %
- 20 % -2 busy: most: target <= 3.5 %, reading 4.799 %
- 20 % -2 busy: quiet1: target <= 3.5 %, reading 4.889 %
- 20 % -2 busy: quiet2: target <= 3.5 %, reading 4.529 %
- 20 % -2 busy: all: target <= 15 %, reading 18.446 %
- 50 % 0 busy: most: target <= 3.5 %, reading 4.529 %
- 50 % 0 busy: quiet1: target <= 3.5 %, reading 4.379 %
- 50 % 0 busy: quiet2: target <= 3.5 %, reading 4.679 %
- 50 % 0 busy: all: target <= 15 %, reading 17.037 %
- 50 % +2 busy: most: target <= 3.5 %, reading 5.219 %
- 50 % +2 busy: quiet1: target <= 3.5 %, reading 5.369 %
- 50 % +2 busy: quiet2: target <= 3.5 %, reading 5.279 %
- 50 % +2 busy: all: target <= 15 %, reading 18.866 %
- 50 % -2 busy: most: target <= 3.5 %, reading 4.589 %
- 50 % -2 busy: quiet1: target <= 3.5 %, reading 4.769 %
- 50 % -2 busy: quiet2: target <= 3.5 %, reading 4.409 %
- 50 % -2 busy: all: target <= 15 %, reading 16.377 %
- 80 % 0 busy: failures: target <= 3.5 %, reading 3.929 %
- 80 % 0 busy: most: target <= 3.5 %, reading 4.229 %
- 80 % 0 busy: quiet1: target <= 3.5 %, reading 5.039 %
- 80 % 0 busy: quiet2: target <= 3.5 %, reading 4.499 %
- 80 % 0 busy: all: target <= 15 %, reading 17.127 %
- 80 % +2 busy: most: target <= 3.5 %, reading 4.889 %
- 80 % +2 busy: quiet1: target <= 3.5 %, reading 4.979 %
- 80 % +2 busy: quiet2: target <= 3.5 %, reading 4.799 %
- 80 % +2 busy: all: target <= 15 %, reading 17.127 %
- 80 % -2 busy: most: target <= 3.5 %, reading 4.979 %
- 80 % -2 busy: quiet1: target <= 3.5 %, reading 4.889 %
- 80 % -2 busy: quiet2: target <= 3.5 %, reading 4.799 %
- 80 % -2 busy: all: target <= 15 %, reading 17.576 %
- 95 % 0 busy: failures: target <= 3.5 %, reading 3.779 %
- 95 % 0 busy: most: target <= 3.5 %, reading 4.769 %
- 95 % 0 busy: quiet1: target <= 3.5 %, reading 4.799 %
- 95 % 0 busy: quiet2: target <= 3.5 %, reading 4.769 %
- 95 % 0 busy: all: target <= 15 %, reading 17.786 %
- 95 % +2 busy: most: target <= 3.5 %, reading 4.769 %
- 95 % +2 busy: quiet1: target <= 3.5 %, reading 4.619 %
- 95 % +2 busy: quiet2: target <= 3.5 %, reading 4.919 %
- 95 % +2 busy: all: target <= 15 %, reading 17.127 %
- 95 % -2 busy: failures: target <= 3.5 %, reading 3.749 %
- 95 % -2 busy: most: target <= 3.5 %, reading 4.589 %
- 95 % -2 busy: quiet1: target <= 3.5 %, reading 4.559 %
- 95 % -2 busy: quiet2: target <= 3.5 %, reading 4.499 %
- 95 % -2 busy: all: target <= 15 %, reading 17.367 %
- halved 5 % -2 quiet: target >= 95 %, reading 84.4 %
- breakdown, mean 1, 2 tenants, working: target <= 15 min, reading 30.5 min
- breakdown, mean 1, 1 tenant, peak: target <= 15 min, reading 54 min
- breakdown, mean 1, 2 tenants, peak: target <= 15 min, reading 96 min
- breakdown, mean 1, 5 tenants, peak: target <= 15 min, reading 73.5 min
- breakdown, mean 1, 20 tenants, peak: target <= 15 min, reading 58 min
- breakdown, mean 1, 200 tenants, peak: target <= 15 min, reading 64 min
- breakdown, mean 5, 2 tenants, peak: target <= 15 min, reading 40.5 min
- breakdown, mean 5, 5 tenants, peak: target <= 15 min, reading 21 min

Planted faults: 8 of 8 found. returned-picked (rule 1: 100, rule 4: 2118 of 5000 histories), first-limit-only (rule 2: 3958), unread-content (rule 3: 768), silent-watcher (rule 5: 1527), tick-twice (rule 6: 1793), burst-swings (rule 7: 56), old-side-counted (rule 8: 3912; 2 of 2 cells missed), burst-against-mean (100 %, 5 of 8 cells missed).

Verify: exit 0 in 1185 s (1,599 files passed, 26 skipped; 63,233 tests passed, 48 skipped)
The orchestrator measured this, not me (full `pnpm verify` on the code of commit 16a74302f, alone on the machine). I confirmed only that `autobuild/logs/TSI0S08.full.log` ends with `verify: ok in 1185.4 s` and that `git diff --stat 16a74302f -- packages apps tools templates` prints nothing.

Deploy: nothing (no migration, no variable, no start-up check, no feature key).

Not verified: nothing uses the package `@erp/automations` yet; the database side is KSI 3 in TSI3. `pnpm check:licences` was not run by me (the brief forbids it; the gate runs it), and `pnpm test:e2e` is out of scope.

## Done when

1. `node autobuild/steps/tsi0-checks.mjs readings` -> `tsi0 readings ok`, exit 0. `git status` then showed only `autobuild/kpi.json`, `docs/KPI_LOG.md` and the orchestrator's `autobuild/state.json` (not mine).
2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0 each (`verify: ok` in 0.5 s, 3.7 s, 66.0 s). `pnpm check:licences`: left to the gate. The `Verify:` line is above.
3. The required report lines are above.

Deviations: none.

Skipped: none (no live check belongs to this step).
