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

## On the merged tree (22 December 2026)

The track passed to chain B, the keeper of main, and `origin/main` (6befe96f) is merged. The suite
grew from 1,007 files and 34,822 tests to about 1,520 files and 57,600 tests; GitHub's `pnpm test`
took 1,210 to 2,220 s in the last two days and main's `verify` is red there on time limits only.
Goal, targets, limits and rules above stay as they are: at most 850 s, never over 1,000 s. If the
size of the suite makes 850 s unreachable, the readings say `missed` with what is left, by cause;
no limit is raised and no test removed, loosened, merged away or skipped to hide it.

Added to the track (`autobuild/plan.json`, QVSP2.9 and QVSP2.10):
- the tests that make main red on time limits are repaired first, by cause, the frozen
  `packages/db/test/contract/sql-isolation.test.ts` among them (record line, independent review);
- `pnpm test:split` passes: its failing cases, idle database pools and its time against 960 s;
- old rows no longer pile up in the local test databases;
- `apps/client/server/index.ts` is main's version again: main repaired the test TVSP2S03 changed it for,
  and joined with main's code the change kept the hosted client function from starting.

Added on 23 December 2026, when chain A took the track over (steps TVSP2S06b and TVSP2S06c):

- QVSP2.11: What slows or fails the other tracks: pnpm kpi:k1 (2,510 isolation cases) within the unchanged 240 s of its suite, naming a planted leak by no fewer cases than before; the flaky tests with a known cause (TSCH attack 10, config-conversion 0400/0401, the lock on the feed tables, billing-policies, isolation-probe) repaired by cause; imports nobody uses (the JSON Schemas in middleware/rpc.ts, react-email) taken out where measured to gain, with identical behaviour and an independent review.
  This includes the flaky isolation cases it names, which the next paragraph had left out.

Not this track's: `tools/autobuild/coord.test.ts` (pull request 115) and the isolation case that
fails now and then by an assertion (chain A names it).

**What the checks compare with.** The last merged main (`autobuild/checks/base.mjs`), so only the
track's own changes are judged. **The count baseline** is written once, by TVSP2S05b. After a later
merge of main it is refreshed, never by a build step: run every test file, `node
tools/test/count.mjs --write tools/test/count-baseline.json <reports>`, then `node
autobuild/checks/baseline-refresh.mjs --old HEAD`, which refuses the new baseline when it lacks a
test main did not itself remove or rename, then commit as `TVSP2: count baseline refreshed after
merge of main <sha>`. A merge that changes `sql-isolation.test.ts` after TVSP2S05d makes `guards.mjs`
fail: the file then owes its independent review once more.
