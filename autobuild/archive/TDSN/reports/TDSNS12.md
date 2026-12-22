STATUS: DONE

# TDSNS12: both apps apply the chosen pack live

## What was built

- Client: `apps/client/package.json` now depends on `@erp/config` (`pnpm install`; `pnpm-lock.yaml` +3 lines).
  `apps/client/src/api.ts`: `Branding.design: string`. `loadBranding` reads `design` from `/api/branding/colors`
  and keeps it only when `isDesignPackKey` (otherwise `default`). There is a new `designDefaultQuery`
  (`['branding', 'design-default']`, `GET /api/design/default`, 3 s limit; a failure or an unknown key gives
  `default`).
  `apps/client/src/views/root.tsx`: `Root` passes `design` to `ThemeProvider`, memoised on the key, on the sign-in
  page and in the workspace alike. The design comes from `appliedDesign(designPack(key) ?? designPack('default'))`
  through the exported helper `designOfKey`. On a workspace the key comes from the branding; on the app host it
  comes from `designDefaultQuery`. Nothing is drawn until the first answer (no flash).
  `apps/client/src/views/shell.tsx`: `TenantShell` passes `layout` and `sidebarVariant` from `useDesign()` to
  `RuntimeShell`.
- Admin: the new file `apps/admin/src/design.ts` has `loadPlatformDesign()` (`GET /api/design/default`, no
  session, never throws, `default` on any failure). `apps/admin/src/views/root.tsx` reads it once at start and
  passes the memoised `appliedDesign` to `ThemeProvider`. `apps/admin/src/views/shell.tsx`: `StaffShell` passes
  `layout` and `sidebarVariant` from `useDesign()` to `AppShell` and keeps `onNavigate`.
- Imports come only from `@erp/config/design`.
- Tests:
  - `apps/client/test/design-switch.test.tsx` (7 tests): the real client router, `Root` and `TenantShell`, a fake
    oRPC client, the host flag and a stubbed `fetch`, as `navigation.test.tsx` sets them up.
  - `apps/admin/test/design-switch.test.tsx` (6 tests): the real `Root` and `StaffShell` under a real router over
    a memory history, with the api module and `fetch` faked.
  - Sanity check: I removed `design={design}` from the client `Root`, and the switch test and the app-host test
    failed (2 of 7). I then restored the line.

## Done when

1. `pnpm verify` exits 0.
   Ran it in full, with output to a log file. The end of the log:
   `Test Files  907 passed | 17 skipped (924)`, `Tests  32603 passed | 30 skipped (32633)`, `EXIT 0`.

2. `pnpm test apps/client/test apps/admin/test apps/admin/src/views/shell.test.tsx` passes.
   Output: `Test Files  29 passed (29)`, `Tests  277 passed (277)`.
   The two new files prove these points:
   - With `design: 'default'`: `data-design="default"`, no `--` inline variables, no `dark`, `data-layout="sidebar"`.
   - A branding answer that switches to `compact-dark-topbar` (`['branding']` invalidated, as the future picker
     will do) sets:
     - `data-design="compact-dark-topbar"`, the class `dark`, `color-scheme: dark` and `--spacing: 0.2rem`
     - `data-layout="topbar"`, with `[data-slot="top-nav"]` present
   - After the switch:
     - the counter page inside the outlet keeps its count and its DOM node
     - the shell node and the React root's first element are the same
     - `window.location.href` is unchanged
     - switching back restores `default`
   - An unknown key gives `default`. `loadBranding` maps `undefined`, `null`, `42`, `'no-such-pack'` and an
     object to `default`.
   - The client's app host fetches `/api/design/default` and shows its pack, and never fetches
     `/api/branding/colors` or `branding.get`. A 503 or an unknown key gives `default`.
   - Admin:
     - The sign-in page (no session) shows the platform default.
     - The shell is drawn with `default` while the answer is held. It then switches to `compact-dark-topbar` in
       place: same counter state and node, same shell node, same href, one fetch.
     - `no-such-pack`, a 503 and a network failure each keep `default` with no `console.error`.

3. The browser checks pass unchanged, and so does `pnpm test:pwa`.
   - `pnpm test:e2e e2e/signin.spec.ts e2e/builder-theme.spec.ts e2e/rtl.spec.ts e2e/admin/signin.spec.ts e2e/a11y/client.spec.ts e2e/a11y/admin.spec.ts`
     gave `32 passed (3.7m)`, `EXIT 0`.
     The first try failed with "Process from config.webServer was not able to start". At the same time a run with
     other specs (calendar and modal) wrote to the same scratch log name, so another process on this machine
     seems to have held the ports. The second run, with its own log, passed. No e2e file was changed.
   - `pnpm test:pwa` gave `9 passed (28.9s)`, `EXIT 0`.

4. The K6 check passes.
   I ran the step's K6 command exactly as written. Output:
   `K6 main {"navP95Ms":57,"shellKb":297.79} now {"navP95Ms":62.6,"shellKb":302.15}`, `EXIT 0`.
   - `pnpm kpi:k6 --gate` printed: `K6: navigation p95 62.6 ms ...; shell 302.15 kB gzip (production build); target met`.
   - The shell grew by 4.36 kB against the 5 kB limit. Most of the growth is the two built-in pack JSON files
     (about 1.7 kB gzip) plus the apply and registry code.
   - Navigation p95 rose by 5.6 ms against the 15 ms limit.
   - The measurement updated `autobuild/kpi.json` and added one line to `docs/KPI_LOG.md`.

## Deviations

- The admin app draws at once with `default` and applies the platform pack when the answer arrives (in place, no
  remount). It does not hold the page blank until the read answers, because a staff sign-in page that waits on a
  settings read would be a new way for it to fail. This is recorded in `docs/DECISIONS.md` (TDSNS12).
- The client's app host now waits for its first `/api/design/default` answer (at most 3 s) before it draws, the
  same way a workspace already waits for its branding. Before this step the app host drew at once. This is
  recorded in `docs/DECISIONS.md`.
- The platform-default query is keyed under `['branding', ...]`. A sign-out therefore keeps it (`forgetSession`),
  and invalidating `['branding']` reads it again.
- A branding copy stored on a device before this step has no `design`. `Root` treats it as `default`.
- I found no seam fault in `packages/ui`, `packages/config` or `packages/runtime`, so nothing in those packages
  changed. `RuntimeShell` already passes `layout` and `sidebarVariant` through to `AppShell`.
- No existing test needed a change: their `fetch` stubs answer without `design`, which gives `default`.

## Skipped

None. Every check ran locally; no account or key is needed.

## UI deferred

None. This step builds no new screen; the picker is TDSNS13.

## Rule 14

Not applicable (the brief says so: this step only wires our own packages). No search was made and nothing was
copied.

## Plan changes needed

None. TDSNS14 measures the apps as built here. The K6 margin left for later steps in this track is small: 0.64 kB
of shell size against main's reading.
