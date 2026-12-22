STATUS: DONE

# TDSNS14a: a start from the device copy shows the stored rows again under QDSN.8's `/p/` loader

Attempt 2. The repair from attempt 1 is already in the tree (taken over in commit `1870b87`). Attempt 1 failed only because the gate stopped `pnpm verify` at its 1,000 s limit on a loaded machine; no test had failed. On this fresh machine I kept the code as it was and ran every check again. Nothing in the code changed in this attempt. The only new changes are the K6 run's own output in `autobuild/kpi.json` and `docs/KPI_LOG.md`.

## The cause and the repair

- **Cause.** `pageRoute`'s loader (`apps/client/src/router.tsx` line 150) awaited `loadPage` into `runtimeClient(me)` (`apps/client/src/page-data.ts`, formerly line 78). No shell had hydrated that client from the device boot yet, so `prefetchNeed` found no cached answer and waited for the held `records.list`. The route never resolved, and the list block never appeared.
- **Repair** (`apps/client/src/page-data.ts`). `loadRuntimePage` now returns at once when no shell holds the runtime's client yet and `deviceBootFor(me)` gives a boot for the cached `me`:

  ```ts
  if (!me || me.locked || !config || (!runtime && deviceBootFor(me))) return;
  ```

  - `runtime` is unset only on the first page load of the document.
  - The loader neither hydrates nor prefetches. `RuntimeDataProvider` hydrates the confirmed rows in its first render, as it did before TDSNS15.
  - A cold start without a boot still waits, and so does every later navigation, also while a boot exists.
  - The `/` loader is unchanged. A warm start on `/` with a home page redirects to `/p/<home>` and falls under the same rule (test w1b).
- **Recorded** as a `- TDSNS14a:` line in `docs/DECISIONS.md` (cause with file and line, the rule chosen, shell sizes), plus one sentence in the QDSN.8 paragraph of `docs/ARCHITECTURE.md`. The comment on `pageRoute`'s loader in `router.tsx` changed, but no line naming a guard did.

## Done when

1. **`pnpm verify` exits 0.**
   - Command: `pnpm verify`, run in the background after all changes (log `.tmp/tdsns14a-verify.log`).
   - Output: `Test Files 910 passed | 17 skipped (927)`, `Tests 32626 passed | 30 skipped (32656)`, `verify: pnpm test ok in 826.8 s`, `verify: ok in 827.0 s`, `real 13m47.326s`, `exit=0`.
   - That is under the gate's 1,000 s limit on this machine.

2. **`pnpm test:e2e e2e/device/warm-start.spec.ts` passes 3 of 3, spec unchanged.**
   - Run on its own (log `.tmp/tdsns14a-warm-start.log`). Output:
     - `✓ 1 … T13A start: a reload shows the stored rows before me.get and config.resolved are asked (39.4s)`
     - `✓ 2 … a row changed on the server shows its new value; a deleted row is absent (38.2s)`
     - `✓ 3 … after a role change the rows stored under the old role are not shown (1.1m)`
     - `3 passed (3.0m)`, `exit=0`.

3. **`pnpm test apps/client/test packages/runtime/test` passes, TDSNS15's tests unchanged, with the new component test.**
   - Output: `Test Files 52 passed (52)`, `Tests 562 passed (562)`, exit 0 (log `.tmp/tdsns14a-unit.log`).
   - New file `apps/client/test/page-data-warm-start.test.tsx`. It uses the real router and shell, and starts the way `main.tsx` does, from a profile in fake IndexedDB. Run verbose:
     - (w1) the stored rows are drawn at the first paint of `/p/<page>` while the list read is held. Neither `me.get` nor `config.resolved` was asked before them. ✓
     - (w1) from `/` with a home page, the start reaches `/p/<home>` with its stored rows under the same rule. ✓
     - (w2) a boot without stored rows for the page draws the page and its list block at once while the read is held. ✓
     - (w2) after a role change, the rows stored under the old role are not shown, and the page and its block draw at once. ✓
     - (w3) after the first page, a navigation to another `/p/` page keeps the previous page until its read answers. ✓
   - The plan's additions-only check (`git diff --numstat` on `page-data-pages.test.tsx` and `load-page.test.tsx`, plus the `- TDSNS14a` grep) exits 0.

4. **Guard check.**
   - Ran the step's second check command exactly as it appears in `autobuild/plan.json`.
   - Output: `sign-in guards unchanged: 3 blocks`, exit 0. No changed line in `router.tsx`, `views/shell.tsx` or `views/home.tsx` names a guard or its redirect.

5. **Other browser specs and the PWA suite.**
   - `pnpm test:e2e e2e/home.spec.ts e2e/signin.spec.ts e2e/crm.spec.ts e2e/blocks-list.spec.ts`: `11 passed (44.6s)`, exit 0.
   - `pnpm test:pwa`: `9 passed (22.5s)`, exit 0.

6. **K6.**
   - Ran the step's K6 command exactly. Output: `K6 main {"navP95Ms":57,"shellKb":297.79} now {"navP95Ms":51.5,"shellKb":302.45}`, exit 0.
   - Navigation p95 is 51.5 ms (limit 72 ms). The shell is 302.45 kB (limit 302.79 kB).
   - `pnpm bundle:report` shell size: **302.75 kB before, 302.44 to 302.45 kB after** (attempt 1's measurement; this run built 302.45 kB). The shell shrank because the device module now shares page-data's chunk.

7. **`docs/DECISIONS.md` has a `- TDSNS14a:` line** naming the cause (`router.tsx` line 150, `page-data.ts` line 78) and the rule chosen: yes.

## Deviations

- `apps/client/test/email-page.test.tsx` is outside "Owns". `page-data.ts` now imports `device.ts`, and that module reads `configQuery`, `brandingQuery` and `onAppEvent` from `../src/api` when it loads. So the test's partial mock of `../src/api` gained those three exports. No assertion changed. This is recorded in the `- TDSNS14a:` line.
- I chose the variant that simply returns. It costs the fewest shell bytes: importing `deviceBootFor` in `page-data.ts` measured 302.44 kB, while passing it from the route measured 302.77 kB. Hydrating or prefetching in the loader was not needed for the spec.
- `docs/KPI_LOG.md` holds rows from attempt 1's K6 runs, several of which read above 72 ms on the loaded machine, plus this attempt's row. They are left as measurement history.

## Skipped

- No live check. No account or key was needed.
- KI1 (`pnpm kpi:device`) was not run. It is optional and outside the checks.

## Rule 14 and rule 16

- Rule 14: nothing generic. The repair is one condition in our own loader, using the installed TanStack Router. No package was added and nothing was copied.
- Rule 16: no screen, text or block changed. Nothing goes to `autobuild/UI_DEFERRED.md`.
