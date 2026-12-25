STATUS: DONE

`panels of modules on a record page` (e2e/a11y/client.spec.ts) now removes the company it makes, in an `afterEach` with `records.remove` (id and `expectedVersion`), on the same page and so as the same signed-in person. The answer is checked (status 200). No assertion, scan or time limit of a test changed.

Browser: exit 0 in 133 s, 18 passed

## Done when

1. **The three files pass in one run, in the order of the suite.** `pnpm test:e2e e2e/a11y/client.spec.ts e2e/skeleton.spec.ts e2e/smoke.spec.ts`, run alone in the background: `18 passed (2.0m)`, line above. Among them `skeleton.spec.ts:81` and `smoke.spec.ts:68`, the two that were red. After the run the company was in `tenant.records_v2` of `erp_e2e` with version 2 and `deleted_at` set (the soft delete of `records.remove`). Log: `.tmp/tip14s05a-e2e.log`.
2. **A forced failure after the record is made still removes the company.** Tried with temporary lines in the test, all taken out again (`git diff -- e2e` shows only the clean-up). The first two runs had the panel test and the two counting tests, by `-g`; each time the panel test was red and the two after it, which expect exactly ten companies, were green:
   - `expect('forced').toBe('failure')` right after the company is made: 1 failed, 2 passed (`.tmp/tip14s05a-forced.log`).
   - the test runs out of time at its end, at phone width: "Test timeout of 1ms exceeded", 1 failed, 2 passed (`.tmp/tip14s05a-forced2.log`).
   - a forced failure and a clean-up that fails too (wrong version), panel test alone: Playwright prints both, first the failure of the test, then the 409 of the clean-up, so nothing is hidden (`.tmp/tip14s05a-forced3.log`).
3. **Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. No process of the stack, Vite, Playwright or Chromium is left (`pgrep`).

## What else stays behind on a seeded workspace

Nothing found. `git diff 0f415bde3 HEAD -- e2e` touches client.spec.ts only. By reading the rest of the file:

- `device.copy` of acme is switched on by the device test and off in `afterAll`, also after a failure. The new `afterEach` asks nothing of acme unless the panel test made a company, so the quiet time that switch relies on stays as it was.
- The two signup tests make a new account, and one makes a new workspace; they do not touch a seeded one.
- The other tests only open pages and dialogs and save nothing.

Rule 14: nothing to search for, as the brief says.

Deviations: none. One line in `docs/DECISIONS.md` under TIP14S04: why `afterEach` and not `finally`. `autobuild/handoff/TIP14.md` and `autobuild/state.json` were already changed in the tree before this step; it did not edit them.

Skipped: none. The full suites and `pnpm verify` were not run; the brief leaves them to TIP14S05b.
