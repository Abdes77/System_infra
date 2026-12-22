# TVSP2: pnpm verify back under its limit, second pass

Why: after TVSP (merged 17 December 2026) every merge added tests; local `pnpm verify` on a
4-CPU container is now about 998 s against the 1,000 s limit (TEVL close, 18 December 2026), and
GitHub's runner has taken up to 1,279 s on a slow runner. Tracks will start timing out at their
gates again.

Goal: `pnpm verify` well under 1,000 s on a 4-CPU container (target at most 850 s, so tracks
have room to add tests), measured three times on a clean test database, and on GitHub's runner.

Rules (owner): by cause only; never drop, skip, merge away or loosen a test or assertion; never
raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s); the
test count baseline (`tools/test/count.mjs`) shows no test lost; reuse TVSP's tools
(count.mjs, under-load.mjs, verify-run.mjs) rather than writing new ones.

Steps (the plan may refine):
1. Measure per phase and per file, three runs, clean database; rank causes by seconds; compare
   with TVSP's readings in docs/KPI_LOG.md to see what grew since.
2. Repair the slowest files by cause (shared setup within a file, real-time waits replaced by
   waiting on the condition, redundant database round trips), keeping every assertion and name.
3. Test-run scheduling and setup if measurements show idle CPU (as TVSP found 22–33 % idle).
4. Acceptance: three local runs and GitHub's runs, KPI_LOG rows, DECISIONS lines.

KPIs: KVSP1 again (verify wall time, target ≤ 850 s local), KVSP2 (no test lost).
