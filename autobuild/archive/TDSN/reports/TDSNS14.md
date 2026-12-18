STATUS: BLOCKED

Track TDSN's acceptance is measured and written down. It is blocked on two things in protected code or on this machine, which I cannot repair: (1) the three T13A warm-start browser tests fail, and (2) `pnpm verify` exits 0 but takes longer than the gate's 1,000 s limit on this 4-CPU container.

## Blocker 1: `e2e/device/warm-start.spec.ts` fails 3 of 3

As the track session asked, I ran the one spec before any long command (attempt 3):

Command: `pnpm test:e2e e2e/device/warm-start.spec.ts` (log `.tmp/tdsns14-warm-start.log`; server stopped by Playwright, no process left)

```
  1) [chromium] › e2e/device/warm-start.spec.ts:59:1 › T13A start: a reload shows the stored rows before me.get and config.resolved are asked
    Error: expect(locator).toContainText(expected) failed
    Locator: getByRole('main').locator('[data-slot="list-block"]').locator('tbody tr').first()
    Expected substring: "Company 1"
    Timeout: 5000ms
    Error: element(s) not found
      106 |     await page.reload();
    > 107 |     await expect(list(page).locator('tbody tr').first()).toContainText(name as string);
  2) [chromium] › e2e/device/warm-start.spec.ts:127:1 › T13A start: a row changed on the server shows its new value; a deleted row is absent
    Locator: getByRole('main').locator('[data-slot="list-block"]')
    Expected substring: "Kept-38e5f7a118"
    Error: element(s) not found
      170 |       await page.reload();
    > 171 |       await expect(list(page)).toContainText(names.kept);
  3) [chromium] › e2e/device/warm-start.spec.ts:189:1 › T13A start: after a role change the rows stored under the old role are not shown
    Error: expect(locator).toBeVisible() failed
    Locator: getByRole('main').locator('[data-slot="list-block"]')
    Error: element(s) not found
      241 |       await page.goto(`http://${ACME}${path}`);
    > 242 |       await expect(list(page)).toBeVisible();
  3 failed
 ELIFECYCLE  Command failed with exit code 1.
real	5m6.495s
exit=1
```

This matches the gate's first full run (`.tmp/tdsn-e2e-gate.log`, attempt 1: 184 tests, 181 passed and 3 failed, all in this spec, at lines 274/277/280) and the earlier run of the spec alone (`.tmp/tdsn-warm-start-alone.log`, 3 of 3 failed). `minPassed` for `test:e2e` is 184, so the gate's browser-suite check cannot pass.

Likely cause (from reading the code; nothing changed): each test holds back the list RPC (`holdLists` / `hold` → `page.route`), then reloads `/p/<page>` and expects the rows stored on the device to show before the server answers. QDSN.8's route loader of `/p/` (`loader: ({ location }) => loadRuntimePage(registry, location.href)` in `apps/client/src/router.tsx`, from TDSNS15; `apps/client/src/page-data.ts:73`) waits for the page's declared data before the route renders. So while that request is held, the whole page stays away and `[data-slot="list-block"]` is never in the DOM. The repair belongs in TDSNS15's loader or the warm-start path: let a stored device copy satisfy the loader, or don't wait on a cold load. That is protected code, so the track session decides.

## Blocker 2: `pnpm verify` takes longer than the gate's limit on this machine

Attempt 2's gate stopped `pnpm verify` at 1,000 s (`autobuild/logs/TDSNS14.build.2.log`; the tail shows tests still passing, with no failure before the cut). Attempt 1's own run: `.tmp/tdsns14-verify.log` ends `verify: pnpm test ok in 1040.5 s` / `verify: ok in 1040.8 s` / `exit=0` (`real 17m21s`, 4 CPUs). I did not run verify again in this attempt. It takes about 17 minutes, it cannot fit the 1,000 s limit here, and with Blocker 1 the status is BLOCKED either way. `autobuild/state.json` already holds the chain's reason ("pnpm verify ~1,040 s on this container exceeds the 1,000 s gate limit").

## Done when

- `pnpm verify` exits 0: it does (attempt 1, `.tmp/tdsns14-verify.log`, exit=0, 1,040.8 s, 909 files and 32,621 tests passed), but not within the gate's 1,000 s. Not rerun in attempt 3 (see above).
- The commands I run pass, or BLOCKED with their output. Run in attempt 3 with the plan's commands for TDSNS14 (`autobuild/plan.json`, extracted to `.tmp/tdsns14-checks-now.json`; output in `.tmp/tdsns14-cheap-checks.log`):
  - report text (check 0): exit 0 after the section was updated.
  - `node tools/checks/frozen.mjs --reviewed && node tools/checks/e2e-gate.mjs --reviewed`: exit 0. Output: `frozen ok: 52 frozen files match the manifest and are reviewed`, `e2e-gate ok: 0 recorded exceptions are reviewed`.
  - browser suite unchanged since the last merge of main (`ea14a45f`, 17 December 2026): exit 0.
  - documents of TDSNS13 (ARCHITECTURE, HOWTO, UI_DEFERRED, FABLE_OWED, DECISIONS): exit 0 (checks 3 and 4).
  - design tests and `apps/client/test/page-data-pages.test.tsx` (KDSN1, KDSN2, KDSN4): exit 0, `Test Files 17 passed (17)`, `Tests 148 passed (148)`.
  - `pnpm test:e2e e2e/device/warm-start.spec.ts`: **fails 3 of 3** (output above).
  - `pnpm kpi:k1 --gate`, `kpi:k2 --gate` and `kpi:k6 --gate` were not rerun in attempt 3, because the status is already BLOCKED. The readings from the earlier attempts are in `autobuild/kpi.json`:
    - K1: 0 leaks, 1,514 cases; tables 66/66, procedures 133/133, jobs 32/32; pass.
    - K2: 100%, 12,134 of 12,134; pass.
    - K6: p95 69.7 ms against main's 57 ms (limit 72 ms); shell 302.75 kB against main's 297.79 kB (+4.96 kB, limit +5 kB); pass.
    - K4, from the gate's run in attempt 1: 0 failed of 5,108; pass.
- `docs/BUILD_REPORT.md` ends with `## Final build, track TDSN`, holding the KPI table, `Not verified:` and `Left to the chain session:`: yes (check 0 exit 0). The section now records the warm-start failure, the verify time against the gate's limit, and TDSNS14 as blocked.

Deviations:
- I did not rerun `pnpm verify`, K1, K2 or K6 in attempt 3. Once the warm-start spec failed, BLOCKED was certain, and verify cannot fit the 1,000 s gate on this machine. The report quotes the earlier attempts' readings and their logs.
- The track session asked for a single-spec `pnpm test:e2e e2e/device/warm-start.spec.ts` run, which the brief otherwise excludes. I ran only that one spec.
- I added a `- TDSNS14:` line on the warm-start failure to `docs/DECISIONS.md`, and corrected this step's own earlier uncommitted line on verify from "recorded as pass" to "exit 0 but over the gate's 1,000 s limit".

Skipped: no live check. K4, `pnpm test:pwa` and the full `pnpm test:e2e` are left to the gate, as the brief says.
